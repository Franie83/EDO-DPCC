import "dotenv/config";
import crypto from "node:crypto";
import path from "node:path";
import express from "express";
import cookieParser from "cookie-parser";
import multer from "multer";
import mammoth from "mammoth";
import { createServer as createViteServer } from "vite";
import { db, initDatabase } from "./server/db.ts";
import {
  AuthedRequest,
  assertSecurityConfig,
  decryptSensitive,
  encryptSensitive,
  hashPassword,
  logAudit,
  rateLimit,
  requireAdmin,
  requireAuth,
  sanitizeHtml,
  signAccessToken,
  signRefreshToken,
  validateMagicBytes,
  validatePasswordStrength,
  verifyPassword,
  verifyToken,
} from "./server/security.ts";
function buildOrganisationProfileResponse(org: Record<string, unknown>) {
  const profile = JSON.parse(
    String(org.profile_json || "{}")
  ) as Record<string, unknown>;

  const encryptedEmail = String(org.dpo_contact_encrypted || "");

  if (encryptedEmail) {
    profile.dpo_email = decryptSensitive(encryptedEmail);
  } else {
    delete profile.dpo_email;
  }

  const safeOrg = { ...org };
  delete safeOrg.dpo_contact_encrypted;
  delete safeOrg.profile_json;

  return {
    ...safeOrg,
    profile,
  };
}

function prepareOrganisationProfileForStorage(
  profileInput: unknown,
  existingEncryptedEmail?: string | null
) {
  const profile =
    profileInput &&
    typeof profileInput === "object" &&
    !Array.isArray(profileInput)
      ? { ...(profileInput as Record<string, unknown>) }
      : {};

  let encryptedEmail = String(existingEncryptedEmail || "");

  if (Object.prototype.hasOwnProperty.call(profile, "dpo_email")) {
    const email = String(profile.dpo_email ?? "").trim();

    encryptedEmail = email ? encryptSensitive(email) : "";
    delete profile.dpo_email;
  }

  return {
    profileForStorage: profile,
    dpoEncrypted: encryptedEmail,
  };
}

function migrateDpoEmailStorage(): void {
  db.exec("BEGIN IMMEDIATE");

  try {
    const organisations = db.prepare(
      "SELECT id, profile_json, dpo_contact_encrypted FROM organisations"
    ).all() as Array<{
      id: number;
      profile_json: string;
      dpo_contact_encrypted: string | null;
    }>;

    const update = db.prepare(
      "UPDATE organisations SET profile_json = ?, dpo_contact_encrypted = ?, updated_at = datetime('now') WHERE id = ?"
    );

    for (const org of organisations) {
      const profile = JSON.parse(
        String(org.profile_json || "{}")
      ) as Record<string, unknown>;

      if (!Object.prototype.hasOwnProperty.call(profile, "dpo_email")) {
        continue;
      }

      const email = String(profile.dpo_email ?? "").trim();
      let encryptedEmail = String(org.dpo_contact_encrypted || "");

      if (email) {
        encryptedEmail = encryptSensitive(email);
      }

      delete profile.dpo_email;

      update.run(
        JSON.stringify(profile),
        encryptedEmail,
        org.id
      );
    }

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
import {
  applyAssessmentFixesWithRag,
  assessPolicyWithRag,
  extractTextWithGeminiPdf,
  generatePolicyWithRag,
} from "./server/gemini.ts";
import {
  buildAssessmentReportPdfBuffer,
  buildPolicyDocxBuffer,
  buildPolicyPdfBuffer,
  buildReceiptPdfBuffer,
  extractTextFromPdfBuffer,
} from "./server/pdf.ts";

assertSecurityConfig();
initDatabase();
migrateDpoEmailStorage();

const app = express();
const PORT = 3000;

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(cookieParser());
app.use(
  express.json({
    limit: "4mb",
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

// Security Headers
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.removeHeader("Server");
  next();
});

app.use("/api", rateLimit(120));

const uploadDocs = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const uploadImages = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// --- HELPER: Staff-Based Pricing Calculator ---
function getPrimaryActiveFeeItemId(): number | null {
  const row = db
    .prepare("SELECT id FROM fee_items WHERE is_active = 1 ORDER BY CASE WHEN pricing_type = 'staff_based' THEN 0 ELSE 1 END, id ASC LIMIT 1")
    .get() as { id: number } | undefined;
  return row ? row.id : null;
}

function calculateFee(staffCount: number, feeItemId: number, overrideAmount: number | null, overrideReason: string | null) {
  const item = db.prepare("SELECT * FROM fee_items WHERE id = ? AND is_active = 1").get(feeItemId) as
    | { id: number; name: string; description: string; base_price: number; pricing_type: string; applies_to: string }
    | undefined;
  if (!item) return null;

  const staff = Math.max(1, Math.floor(staffCount || 1));
  let amount = item.base_price;
  let tierMatched = "Fixed Rate";

  if (overrideAmount !== null && overrideAmount !== undefined) {
    amount = Number(overrideAmount);
    tierMatched = `Admin Override (${overrideReason || "Approved"})`;
  } else if (item.pricing_type === "staff_based") {
    const tiers = db
      .prepare("SELECT * FROM fee_tiers WHERE fee_item_id = ? ORDER BY min_staff ASC")
      .all(feeItemId) as Array<{ id: number; min_staff: number; max_staff: number | null; price: number; label: string }>;
    if (tiers.length > 0) {
      const match = tiers.find((t) => staff >= t.min_staff && (t.max_staff === null || staff <= t.max_staff)) || tiers[tiers.length - 1];
      if (match) {
        amount = match.price;
        tierMatched = match.label;
      }
    } else {
      tierMatched = "No tier configured";
    }
  }

  const vatSetting = db.prepare("SELECT value FROM app_settings WHERE key = 'enable_vat'").get() as { value: string } | undefined;
  const vatEnabled = vatSetting ? vatSetting.value === "true" : true;
  const vat = vatEnabled ? Math.round(amount * 0.075) : 0;
  const total_amount = amount + vat;

  return {
    fee_item_id: item.id,
    fee_item: item.name,
    applies_to: item.applies_to,
    pricing_type: item.pricing_type,
    staff_count: staff,
    tier_matched: tierMatched,
    amount,
    vat,
    total_amount,
    currency: "NGN",
    breakdown: `Base: Ã¢â€šÂ¦${amount.toLocaleString("en-NG")} (${tierMatched}) + VAT (7.5%): Ã¢â€šÂ¦${vat.toLocaleString("en-NG")}`,
  };
}

function getPaymentMode(): "mock" | "paystack" {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'enable_mock_payment'").get() as { value: string } | undefined;
  if (row) return row.value === "true" ? "mock" : "paystack";
  return process.env.PAYMENT_MODE === "paystack" ? "paystack" : "mock";
}

function orgHasPaidAccess(orgId: number | null): boolean {
  if (!orgId) return false;
  const revoked = db.prepare("SELECT org_id FROM org_payment_access_revocations WHERE org_id = ?").get(orgId);
  if (revoked) return false;
  const row = db.prepare("SELECT id FROM payments WHERE org_id = ? AND status = 'success' LIMIT 1").get(orgId);
  return Boolean(row);
}

// --- HEALTH ---
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "Edo State Data Protection Compliance Co-Pilot" });
});

// --- AUTH ROUTES ---
app.post("/api/auth/register", rateLimit(15), (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const orgName = String(req.body?.org_name || "").trim();
  const staffCount = Math.max(1, Number(req.body?.number_of_staff || 1));

  if (!email || !orgName) {
    res.status(400).json({ error: "Email and organisation name are required." });
    return;
  }
  const strength = validatePasswordStrength(password);
  if (!strength.ok) {
    res.status(400).json({ error: strength.error });
    return;
  }
  if (db.prepare("SELECT id FROM users WHERE email = ?").get(email)) {
    res.status(409).json({ error: "An account with this email already exists." });
    return;
  }

  const orgRes = db
    .prepare("INSERT INTO organisations (name, number_of_staff, profile_json) VALUES (?, ?, ?)")
    .run(orgName, staffCount, JSON.stringify({ contact_email: email }));
  const orgId = Number(orgRes.lastInsertRowid);
  const pwHash = hashPassword(password);
  const userRes = db
    .prepare("INSERT INTO users (email, password_hash, role, org_id) VALUES (?, ?, 'org_user', ?)")
    .run(email, pwHash, orgId);
  const userId = Number(userRes.lastInsertRowid);

  logAudit(userId, "auth.register", req, { org_id: orgId });
  const accessToken = signAccessToken({ sub: userId, role: "org_user", org_id: orgId });
  const refreshToken = signRefreshToken({ sub: userId, role: "org_user", org_id: orgId });

  res.cookie("edo_refresh", refreshToken, {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    partitioned: true,
    maxAge: 7 * 24 * 3600 * 1000,
  });
  res.status(201).json({
    access_token: accessToken,
    user: { id: userId, email, role: "org_user", org_id: orgId },
  });
});

app.post("/api/auth/login", rateLimit(10), (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");

  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email) as
    | {
        id: number;
        email: string;
        password_hash: string;
        role: string;
        org_id: number | null;
        is_active: number;
        failed_login_attempts: number;
        locked_until: string | null;
      }
    | undefined;

  if (user?.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    res.status(429).json({ error: "Account locked for 15 minutes due to multiple failed sign-in attempts." });
    return;
  }

  if (!user || !verifyPassword(password, user.password_hash)) {
    if (user) {
      const attempts = user.failed_login_attempts + 1;
      const lockedUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      db.prepare("UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?").run(attempts, lockedUntil, user.id);
    }
    logAudit(user?.id ?? null, "auth.login_failed", req, { email });
    res.status(401).json({ error: "Invalid email or password." });
    return;
  }

  if (!user.is_active) {
    logAudit(user.id, "auth.login_blocked_inactive_user", req);
    res.status(403).json({ error: "This account has been deactivated. Contact the Super Admin." });
    return;
  }

  if (user.role === "org_user" && (!user.org_id ||
      !(db.prepare("SELECT is_active FROM organisations WHERE id = ?").get(user.org_id) as { is_active: number } | undefined)?.is_active)) {
    logAudit(user.id, "auth.login_blocked_inactive_org", req, { org_id: user.org_id });
    res.status(403).json({ error: "This organisation account is inactive. Contact the Super Admin." });
    return;
  }

  db.prepare("UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login = datetime('now') WHERE id = ?").run(user.id);
  logAudit(user.id, "auth.login_success", req);

  const accessToken = signAccessToken({ sub: user.id, role: user.role, org_id: user.org_id });
  const refreshToken = signRefreshToken({ sub: user.id, role: user.role, org_id: user.org_id });
  res.cookie("edo_refresh", refreshToken, {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    partitioned: true,
    maxAge: 7 * 24 * 3600 * 1000,
  });
  res.json({
    access_token: accessToken,
    user: { id: user.id, email: user.email, role: user.role, org_id: user.org_id },
  });
});

app.post("/api/auth/refresh", (req, res) => {
  const token = req.cookies?.edo_refresh;
  if (!token) {
    res.status(401).json({ error: "No refresh session." });
    return;
  }
  try {
    const decoded = verifyToken(token);
    if (decoded.type !== "refresh") throw new Error("Invalid type");
    const user = db.prepare(
      `SELECT u.id, u.email, u.role, u.org_id, u.is_active,
              o.is_active AS org_is_active
       FROM users u
       LEFT JOIN organisations o ON o.id = u.org_id
       WHERE u.id = ?`
    ).get(decoded.sub) as
      | { id: number; email: string; role: string; org_id: number | null; is_active: number; org_is_active: number | null }
      | undefined;
    if (!user || !user.is_active || (user.role === "org_user" && (!user.org_id || !user.org_is_active))) {
      throw new Error("User or organisation inactive");
    }
    const accessToken = signAccessToken({ sub: user.id, role: user.role, org_id: user.org_id });
    const nextRefresh = signRefreshToken({ sub: user.id, role: user.role, org_id: user.org_id });
    res.cookie("edo_refresh", nextRefresh, {
      httpOnly: true,
      secure: true,
      sameSite: "none",
      partitioned: true,
      maxAge: 7 * 24 * 3600 * 1000,
    });
    res.json({ access_token: accessToken, user: { id: user.id, email: user.email, role: user.role, org_id: user.org_id } });
  } catch {
    res.status(401).json({ error: "Refresh session invalid." });
  }
});

app.post("/api/auth/logout", (_req, res) => {
  res.clearCookie("edo_refresh");
  res.json({ ok: true });
});

app.get("/api/auth/me", requireAuth, (req: AuthedRequest, res) => {
  res.json(req.user);
});

// --- ORGANISATION ONBOARDING & RIGHT TO ERASURE ---
app.get("/api/org/me", requireAuth, (req: AuthedRequest, res) => {
  if (req.user?.role === "super_admin") {
    res.json({
      org: null,
      current_fee: null,
      has_paid_access: true,
    });
    return;
  }

  const orgId = req.user?.org_id;

  if (!orgId) {
    res.status(403).json({
      error: "No organisation is attached to this account.",
    });
    return;
  }
  const org = db.prepare("SELECT * FROM organisations WHERE id = ?").get(orgId) as Record<string, unknown> | undefined;
  if (!org) {
    res.json({ org: null, has_paid_access: req.user?.role === "super_admin" });
    return;
  }
  const primaryFeeId = getPrimaryActiveFeeItemId();
  const currentFee = primaryFeeId
    ? calculateFee(Number(org.number_of_staff), primaryFeeId, org.fee_override_amount as number | null, org.fee_override_reason as string | null)
    : null;

  res.json({
    org: {
      ...buildOrganisationProfileResponse(org),
    },
    current_fee: currentFee,
    has_paid_access: req.user?.role === "super_admin" || orgHasPaidAccess(Number(org.id)),
  });
});


// --- SUPER ADMIN ORGANISATION PROFILE EDITOR ---
app.get("/api/admin/orgs/:id/profile", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid organisation ID." });
    return;
  }

  const org = db.prepare("SELECT * FROM organisations WHERE id = ?").get(id) as Record<string, any> | undefined;

  if (!org) {
    res.status(404).json({ error: "Organisation not found." });
    return;
  }

  const primaryFeeId = getPrimaryActiveFeeItemId();
  const currentFee = primaryFeeId
    ? calculateFee(
        Number(org.number_of_staff),
        primaryFeeId,
        org.fee_override_amount,
        org.fee_override_reason
      )
    : null;

  res.json({
    org: {
      ...buildOrganisationProfileResponse(org),
    },
    current_fee: currentFee,
    has_paid_access: orgHasPaidAccess(id),
  });
});

app.put("/api/admin/orgs/:id/profile", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid organisation ID." });
    return;
  }

  const existing = db.prepare("SELECT * FROM organisations WHERE id = ?").get(id) as Record<string, any> | undefined;

  if (!existing) {
    res.status(404).json({ error: "Organisation not found." });
    return;
  }

  const name = String(req.body?.name ?? existing.name).trim();
  const rcNumber = String(req.body?.rc_number ?? existing.rc_number ?? "").trim();
  const sector = String(req.body?.sector ?? existing.sector ?? "").trim();
  const website = String(req.body?.website ?? existing.website ?? "").trim();
  const staff = Number(req.body?.number_of_staff ?? existing.number_of_staff);
  const subjects = Number(req.body?.number_of_data_subjects ?? existing.number_of_data_subjects);
  const profileObj = req.body?.profile && typeof req.body.profile === "object" && !Array.isArray(req.body.profile)
    ? req.body.profile
    : JSON.parse(String(existing.profile_json || "{}"));

  if (
    !name ||
    name.length > 200 ||
    rcNumber.length > 100 ||
    sector.length > 150 ||
    website.length > 500 ||
    !Number.isSafeInteger(staff) ||
    staff < 1 ||
    !Number.isSafeInteger(subjects) ||
    subjects < 0
  ) {
    res.status(400).json({ error: "Please provide valid organisation details." });
    return;
  }

  const prevStaff = Number(existing.number_of_staff);
  const { profileForStorage, dpoEncrypted } = prepareOrganisationProfileForStorage(profileObj, existing.dpo_contact_encrypted);

  db.prepare(
    `UPDATE organisations
     SET name = ?, rc_number = ?, sector = ?, website = ?,
         profile_json = ?, number_of_staff = ?, number_of_data_subjects = ?,
         dpo_contact_encrypted = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    name,
    rcNumber,
    sector,
    website,
    JSON.stringify(profileForStorage),
    staff,
    subjects,
    dpoEncrypted,
    id
  );

  const primaryFeeId = getPrimaryActiveFeeItemId();
  const prevFee = primaryFeeId
    ? calculateFee(prevStaff, primaryFeeId, existing.fee_override_amount, existing.fee_override_reason)
    : null;
  const newFee = primaryFeeId
    ? calculateFee(staff, primaryFeeId, existing.fee_override_amount, existing.fee_override_reason)
    : null;

  const staffFeeChanged = Boolean(prevFee && newFee && prevFee.amount !== newFee.amount);

  logAudit(req.user!.id, "admin.update_organisation_profile", req, {
    org_id: id,
    previous_name: existing.name,
    new_name: name,
    previous_staff: prevStaff,
    new_staff: staff,
  });

  res.json({
    updated: true,
    org_id: id,
    current_fee: newFee,
    staff_changed_message: staffFeeChanged
      ? `Staff count changed from ${prevStaff} to ${staff}. The organisation's fee tier has been recalculated.`
      : null,
  });
});
app.put("/api/org/me", requireAuth, (req: AuthedRequest, res) => {
  const orgId = req.user?.org_id;
  if (!orgId) {
    res.status(400).json({ error: "No organisation attached to this account." });
    return;
  }
  const existing = db.prepare("SELECT * FROM organisations WHERE id = ?").get(orgId) as
    | {
        id: number;
        number_of_staff: number;
        fee_override_amount: number | null;
        fee_override_reason: string | null;
        profile_json: string;
        dpo_contact_encrypted?: string | null;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: "Organisation not found." });
    return;
  }

  const prevStaff = existing.number_of_staff;
  const newStaff = Math.max(1, Number(req.body?.number_of_staff || prevStaff));
  const dataSubjects = Math.max(0, Number(req.body?.number_of_data_subjects || 0));
  const profileObj = req.body?.profile && typeof req.body.profile === "object" && !Array.isArray(req.body.profile)
    ? req.body.profile
    : JSON.parse(String(existing.profile_json || "{}"));
  const { profileForStorage, dpoEncrypted } = prepareOrganisationProfileForStorage(profileObj, existing.dpo_contact_encrypted);

  db.prepare(
    `UPDATE organisations
     SET name = ?, rc_number = ?, sector = ?, website = ?, profile_json = ?, number_of_staff = ?, number_of_data_subjects = ?, dpo_contact_encrypted = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    String(req.body?.name || "").trim() || "Unnamed Organisation",
    String(req.body?.rc_number || "").trim(),
    String(req.body?.sector || "").trim(),
    String(req.body?.website || "").trim(),
    JSON.stringify(profileForStorage),
    newStaff,
    dataSubjects,
    dpoEncrypted,
    orgId
  );

  const primaryFeeId = getPrimaryActiveFeeItemId();
  const prevFee = primaryFeeId ? calculateFee(prevStaff, primaryFeeId, existing.fee_override_amount, existing.fee_override_reason) : null;
  const newFee = primaryFeeId ? calculateFee(newStaff, primaryFeeId, existing.fee_override_amount, existing.fee_override_reason) : null;
  const staffFeeChanged = prevFee && newFee && prevFee.amount !== newFee.amount;

  logAudit(req.user!.id, "org.update_profile", req, { org_id: orgId, prev_staff: prevStaff, new_staff: newStaff });
  res.json({
    updated: true,
    staff_changed_message: staffFeeChanged
      ? `Your staff count changed (${prevStaff} Ã¢â€ â€™ ${newStaff}), your fee updated from Ã¢â€šÂ¦${prevFee.amount.toLocaleString("en-NG")} to Ã¢â€šÂ¦${newFee.amount.toLocaleString("en-NG")} for your next checkout.`
      : null,
    current_fee: newFee,
  });
});

app.delete("/api/org/me", requireAuth, (req: AuthedRequest, res) => {
  const orgId = req.user?.org_id;
  if (!orgId) {
    res.status(400).json({ error: "No organisation attached." });
    return;
  }
  logAudit(req.user!.id, "org.right_to_erasure", req, { org_id: orgId });
  db.prepare("DELETE FROM organisations WHERE id = ?").run(orgId);
  db.prepare("DELETE FROM users WHERE id = ?").run(req.user!.id);
  res.clearCookie("edo_refresh");
  res.json({ erased: true, message: "All organisation records and documents have been permanently deleted per NDPA Section 34." });
});

// --- POLICIES (RAG GENERATION, EDIT, EXPORT) ---
app.get("/api/policies", requireAuth, (req: AuthedRequest, res) => {
  const rows =
    req.user?.role === "super_admin"
      ? db.prepare("SELECT p.*, o.name as org_name FROM policies p JOIN organisations o ON p.org_id = o.id ORDER BY p.created_at DESC").all()
      : db.prepare("SELECT p.*, o.name as org_name FROM policies p JOIN organisations o ON p.org_id = o.id WHERE p.org_id = ? ORDER BY p.created_at DESC").all(req.user!.org_id);
  res.json(
    (rows as Array<Record<string, unknown>>).map((r) => ({
      ...r,
      citations: JSON.parse(String(r.citations_json || "[]")),
    }))
  );
});

async function handlePolicyGeneration(req: AuthedRequest, res: express.Response, policyType: "external" | "internal") {
  const orgId = req.user?.org_id || Number(req.body?.org_id || 0);
  if (!orgId) {
    res.status(400).json({ error: "Your account is not associated with an organisation. Please sign out and sign in again, or contact MCDE admin." });
    return;
  }
  if (req.user?.role !== "super_admin" && !orgHasPaidAccess(orgId)) {
    res.status(402).json({ error: "Payment required to unlock policy generation." });
    return;
  }
  const org = db.prepare("SELECT * FROM organisations WHERE id = ?").get(orgId) as Record<string, unknown> | undefined;
  if (!org) {
    res.status(404).json({ error: "Organisation not found." });
    return;
  }

  try {
    const orgProfile = {
      name: org.name,
      rc_number: org.rc_number,
      sector: org.sector,
      website: org.website,
      number_of_staff: org.number_of_staff,
      number_of_data_subjects: org.number_of_data_subjects,
      ...JSON.parse(String(org.profile_json || "{}")),
    };

    const generated = await generatePolicyWithRag(orgProfile, policyType);
    const latest = db
      .prepare("SELECT MAX(version) as v FROM policies WHERE org_id = ? AND policy_type = ?")
      .get(orgId, policyType) as { v: number | null };
    const version = (latest?.v || 0) + 1;
    const title =
      policyType === "external"
        ? `External Privacy Policy Ã¢â‚¬â€ ${org.name}`
        : `Internal Data Protection Policy Ã¢â‚¬â€ ${org.name}`;

    const cloudPdf = `https://res.cloudinary.com/edo-mcde/raw/authenticated/copilot/policies/${orgId}/${policyType}_v${version}.pdf`;
    const cloudDocx = `https://res.cloudinary.com/edo-mcde/raw/authenticated/copilot/policies/${orgId}/${policyType}_v${version}.docx`;

    const ins = db
      .prepare(
        `INSERT INTO policies (org_id, policy_type, title, content_html, citations_json, version, cloudinary_pdf_url, cloudinary_docx_url, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'final')`
      )
      .run(orgId, policyType, title, generated.content_html, JSON.stringify(generated.citations), version, cloudPdf, cloudDocx);

    const policyId = Number(ins.lastInsertRowid);
    logAudit(req.user!.id, `policy.generate_${policyType}`, req, { policy_id: policyId, version });
    res.status(201).json({
      id: policyId,
      org_id: orgId,
      policy_type: policyType,
      title,
      content_html: generated.content_html,
      citations: generated.citations,
      version,
      cloudinary_pdf_url: cloudPdf,
      cloudinary_docx_url: cloudDocx,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to generate policy." });
  }
}

app.post("/api/policies/generate-external", requireAuth, (req: AuthedRequest, res) => {
  void handlePolicyGeneration(req, res, "external");
});

app.post("/api/policies/generate-internal", requireAuth, (req: AuthedRequest, res) => {
  void handlePolicyGeneration(req, res, "internal");
});

app.put("/api/policies/:id", requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const policy = db.prepare("SELECT * FROM policies WHERE id = ?").get(id) as { id: number; org_id: number; version: number } | undefined;
  if (!policy || (req.user?.role !== "super_admin" && policy.org_id !== req.user?.org_id)) {
    res.status(404).json({ error: "Policy not found." });
    return;
  }
  const cleanHtml = sanitizeHtml(String(req.body?.content_html || ""));
  const nextVer = policy.version + 1;
  db.prepare("UPDATE policies SET content_html = ?, version = ? WHERE id = ?").run(cleanHtml, nextVer, id);
  logAudit(req.user!.id, "policy.update", req, { policy_id: id, version: nextVer });
  res.json({ id, version: nextVer, content_html: cleanHtml });
});

app.delete("/api/policies/:id", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid policy ID." });
    return;
  }

  const policy = db.prepare(
    "SELECT id, org_id, title, version FROM policies WHERE id = ?"
  ).get(id) as
    | { id: number; org_id: number; title: string; version: number }
    | undefined;

  if (!policy) {
    res.status(404).json({ error: "Policy not found." });
    return;
  }

  try {
    db.exec("BEGIN IMMEDIATE");

    try {
      // Preserve the original assessment and remove only its policy link.
      db.prepare(
        "UPDATE assessments SET fixed_policy_id = NULL WHERE fixed_policy_id = ?"
      ).run(id);

      // Remove reassessment results belonging to this generated policy.
      db.prepare(
        "DELETE FROM policy_reassessments WHERE remediated_policy_id = ?"
      ).run(id);

      // Delete the selected generated policy.
      db.prepare(
        "DELETE FROM policies WHERE id = ?"
      ).run(id);

      db.exec("COMMIT");
    } catch (transactionError) {
      try {
        db.exec("ROLLBACK");
      } catch (rollbackError) {
        console.error("Policy deletion rollback failed:", rollbackError);
      }

      throw transactionError;
    }

    // Record the operation after the database transaction succeeds.
    logAudit(req.user!.id, "policy.delete", req, {
      policy_id: id,
      org_id: policy.org_id,
      title: policy.title,
      version: policy.version,
    });

    res.json({
      deleted: true,
      policy_id: id,
      message: "Policy deleted successfully.",
    });
  } catch (err) {
    console.error("Policy deletion failed:", err);

    res.status(500).json({
      error: "Policy deletion failed. No successful deletion was confirmed.",
    });
  }
});
app.get("/api/policies/:id/export/:fmt", requireAuth, async (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const fmt = req.params.fmt;
  const row = db
    .prepare("SELECT p.*, o.name as org_name FROM policies p JOIN organisations o ON p.org_id = o.id WHERE p.id = ?")
    .get(id) as { id: number; org_id: number; title: string; org_name: string; content_html: string; version: number } | undefined;

  if (!row || (req.user?.role !== "super_admin" && row.org_id !== req.user?.org_id)) {
    res.status(404).json({ error: "Policy not found." });
    return;
  }

  if (req.user?.role !== "super_admin" && !orgHasPaidAccess(row.org_id)) {
    res.status(402).json({ error: "Payment required to download policy exports." });
    return;
  }
  if (fmt !== "pdf" && fmt !== "docx") {
    res.status(400).json({ error: "Unsupported export format. Use pdf or docx." });
    return;
  }

  if (fmt === "docx") {
    const buf = await buildPolicyDocxBuffer(row.title, row.org_name, row.content_html, row.version);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    res.setHeader("Content-Disposition", `attachment; filename="policy_v${row.version}.docx"`);
    res.send(buf);
    return;
  }
  const pdfBuf = await buildPolicyPdfBuffer(row.title, row.org_name, row.content_html, row.version);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="policy_v${row.version}.pdf"`);
  res.send(pdfBuf);
});

// --- ASSESSMENTS (UPLOAD, CLAUSE-BY-CLAUSE AUDIT, ONE-CLICK FIX, REPORT PDF) ---
function parseAdminAssessmentJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || !value.trim()) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
// --- SUPER ADMIN: ASSESSMENT MANAGEMENT ---
app.get("/api/admin/assessments", requireAdmin, (_req: AuthedRequest, res) => {
  const rows = db.prepare(
    `SELECT a.*, o.name AS org_name
     FROM assessments a
     JOIN organisations o ON a.org_id = o.id
     ORDER BY a.created_at DESC`
  ).all() as Array<Record<string, unknown>>;

  res.json(rows.map((r) => ({
    ...r,
    domain_scores: parseAdminAssessmentJson(r.domain_scores_json, {} as Record<string, unknown>),
    gaps: parseAdminAssessmentJson(r.gaps_json, [] as unknown[]),
    clause_comparisons: parseAdminAssessmentJson(r.clause_comparisons_json, [] as unknown[]),
    remediation: parseAdminAssessmentJson(r.remediation_json, {} as Record<string, unknown>),
  })));
});

app.delete("/api/admin/assessments/:id", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid assessment ID." });
    return;
  }

  const assessment = db.prepare(
    "SELECT id, org_id, deleted_at FROM assessments WHERE id = ?"
  ).get(id) as { id: number; org_id: number; deleted_at: string | null } | undefined;

  if (!assessment) {
    res.status(404).json({ error: "Assessment not found." });
    return;
  }
  if (assessment.deleted_at) {
    res.status(409).json({ error: "Assessment is already archived." });
    return;
  }

  db.prepare(
    "UPDATE assessments SET deleted_at = datetime('now') WHERE id = ? AND deleted_at IS NULL"
  ).run(id);

  logAudit(req.user!.id, "admin.archive_assessment", req, {
    assessment_id: id,
    org_id: assessment.org_id,
  });

  res.json({ archived: true });
});

app.post("/api/admin/assessments/:id/restore", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid assessment ID." });
    return;
  }

  const assessment = db.prepare(
    "SELECT id, org_id, deleted_at FROM assessments WHERE id = ?"
  ).get(id) as { id: number; org_id: number; deleted_at: string | null } | undefined;

  if (!assessment) {
    res.status(404).json({ error: "Assessment not found." });
    return;
  }
  if (!assessment.deleted_at) {
    res.status(409).json({ error: "Assessment is not archived." });
    return;
  }

  db.prepare("UPDATE assessments SET deleted_at = NULL WHERE id = ?").run(id);

  logAudit(req.user!.id, "admin.restore_assessment", req, {
    assessment_id: id,
    org_id: assessment.org_id,
  });

  res.json({ restored: true });
});
app.get("/api/assessments", requireAuth, (req: AuthedRequest, res) => {
  const rows =
    req.user?.role === "super_admin"
      ? db.prepare("SELECT a.*, o.name as org_name FROM assessments a JOIN organisations o ON a.org_id = o.id WHERE a.deleted_at IS NULL ORDER BY a.created_at DESC").all()
      : db.prepare("SELECT a.*, o.name as org_name FROM assessments a JOIN organisations o ON a.org_id = o.id WHERE a.org_id = ? AND a.deleted_at IS NULL ORDER BY a.created_at DESC").all(req.user!.org_id);
  res.json(
    (rows as Array<Record<string, unknown>>).map((r) => ({
      ...r,
      domain_scores: parseAdminAssessmentJson(r.domain_scores_json, {} as Record<string, unknown>),
      gaps: parseAdminAssessmentJson(r.gaps_json, [] as unknown[]),
      clause_comparisons: parseAdminAssessmentJson(r.clause_comparisons_json, [] as unknown[]),
      remediation: parseAdminAssessmentJson(r.remediation_json, {} as Record<string, unknown>),
    }))
  );
});

app.post("/api/assessments/upload", requireAuth, uploadDocs.single("file"), async (req: AuthedRequest, res) => {
  const orgId = req.user?.org_id || Number(req.body?.org_id || 0);
  if (!orgId) {
    res.status(400).json({ error: "Organisation profile required." });
    return;
  }
  if (req.user?.role !== "super_admin" && !orgHasPaidAccess(orgId)) {
    res.status(402).json({ error: "Payment required to run compliance assessment." });
    return;
  }

  const file = req.file;
  if (!file) {
    res.status(400).json({ error: "Upload a PDF or DOCX policy document." });
    return;
  }
  const cleanName = path.basename(file.originalname || "policy.pdf");
  const ext = cleanName.split(".").pop()?.toLowerCase() || "";
  if (ext !== "pdf" && ext !== "docx") {
    res.status(400).json({ error: "Only PDF and DOCX files are permitted." });
    return;
  }
  const magic = validateMagicBytes(file.buffer, ext);
  if (!magic.ok) {
    res.status(400).json({ error: magic.error });
    return;
  }

  const org = db.prepare("SELECT * FROM organisations WHERE id = ?").get(orgId) as Record<string, unknown>;
  const policyType = String(req.body?.policy_type || "external");

  try {
    let extractedText = "";
    if (ext === "docx") {
      const result = await mammoth.extractRawText({ buffer: file.buffer });
      extractedText = result.value;
    } else {
      extractedText = await extractTextWithGeminiPdf(file.buffer);
    }

    const orgProfile = {
      name: org.name,
      sector: org.sector,
      number_of_staff: org.number_of_staff,
      ...JSON.parse(String(org.profile_json || "{}")),
    };
    const assessment = await assessPolicyWithRag(orgProfile, extractedText, policyType);

    // Defensive: ensure all required fields exist (AI sometimes returns partial data)
    const safeAssessment = {
      overall_score: Math.max(0, Math.min(100, Number(assessment?.overall_score ?? 0))),
      grade: assessment?.grade ?? "Critically Non-Compliant",
      domain_scores: assessment?.domain_scores ?? {},
      gaps: Array.isArray(assessment?.gaps) ? assessment.gaps : [],
      clause_comparisons: Array.isArray(assessment?.clause_comparisons) ? assessment.clause_comparisons : [],
      remediation: assessment?.remediation ?? { fix_now_0_7_days: [], fix_soon_7_30_days: [], improve_30_90_days: [] },
    };

    const cloudUrl = `https://res.cloudinary.com/edo-mcde/raw/authenticated/copilot/assessments/${orgId}/${crypto.randomUUID()}.${ext}`;
    const ins = db
      .prepare(
        `INSERT INTO assessments (org_id, document_name, policy_type, source_file_url, extracted_text, overall_score, grade, domain_scores_json, gaps_json, clause_comparisons_json, remediation_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        orgId,
        cleanName,
        policyType,
        cloudUrl || null,
        extractedText || "",
        safeAssessment.overall_score,
        safeAssessment.grade,
        JSON.stringify(safeAssessment.domain_scores),
        JSON.stringify(safeAssessment.gaps),
        JSON.stringify(safeAssessment.clause_comparisons),
        JSON.stringify(safeAssessment.remediation)
      );

    const assessmentId = Number(ins.lastInsertRowid);
    logAudit(req.user!.id, "assessment.run", req, { assessment_id: assessmentId, score: assessment.overall_score });
    res.status(201).json({
      id: assessmentId,
      document_name: cleanName,
      policy_type: policyType,
      ...assessment,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Assessment failed." });
  }
});

function detectMissingOrgInfo(policyHtml: string, orgProfile: Record<string, unknown>): Array<{type: string; claim: string; reason: string}> {
  const issues: Array<{type: string; claim: string; reason: string}> = [];
  const lowerHtml = policyHtml.toLowerCase();
  const profileStr = JSON.stringify(orgProfile).toLowerCase();

  // Named third-party providers
  const providers = ["paystack", "nibss", "aws", "google cloud", "azure", "flutterwave", "monnify", "remita"];
  for (const p of providers) {
    if (lowerHtml.includes(p) && !profileStr.includes(p)) {
      issues.push({
        type: "named_provider",
        claim: p.toUpperCase(),
        reason: `Policy mentions "${p}" but organisation profile does not list it as a processor.`,
      });
    }
  }

  // Retention periods
  const retentionMatches = policyHtml.match(/\b(\d+)\s*(years?|months?)\b/gi);
  if (retentionMatches && !profileStr.includes("retention")) {
    const unique = Array.from(new Set(retentionMatches.map(m => m.toLowerCase())));
    for (const m of unique.slice(0, 3)) {
      issues.push({
        type: "retention_period",
        claim: m,
        reason: `Policy states specific retention period "${m}" but organisation profile has no documented retention policy.`,
      });
    }
  }

  // Certifications
  const certMatches = policyHtml.match(/\b(ISO\s*\d+|SOC\s*\d+|PCI\s*DSS)\b/gi);
  if (certMatches) {
    for (const c of Array.from(new Set(certMatches))) {
      if (!profileStr.includes(c.toLowerCase())) {
        issues.push({
          type: "certification",
          claim: c,
          reason: `Policy claims "${c}" certification but organisation profile has no supporting evidence.`,
        });
      }
    }
  }

  // Cloud locations
  const cloudMatches = policyHtml.match(/\b(AWS|Azure|Google Cloud)\s+\(([^)]+)\)/gi);
  if (cloudMatches) {
    for (const c of Array.from(new Set(cloudMatches))) {
      const locationMatch = c.match(/\(([^)]+)\)/);
      const location = locationMatch ? locationMatch[1].toLowerCase() : "";
      if (location && !profileStr.includes(location)) {
        issues.push({
          type: "cloud_location",
          claim: c,
          reason: `Policy specifies cloud location "${c}" but organisation profile may not confirm this location.`,
        });
      }
    }
  }

  return issues;
}

function stripHtmlToText(html: string): string {
  return (html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|h1|h2|h3|h4|li|tr|div)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

app.post("/api/assessments/:id/apply-fix", requireAuth, async (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const assessment = db.prepare("SELECT * FROM assessments WHERE id = ?").get(id) as
    | {
        id: number;
        org_id: number;
        policy_type: string;
        extracted_text: string;
        gaps_json: string;
        overall_score: number;
        grade: string;
        domain_scores_json: string;
        clause_comparisons_json: string;
        remediation_json: string;
        deleted_at?: string | null;
      }
    | undefined;
  if (!assessment || assessment.deleted_at || (req.user?.role !== "super_admin" && assessment.org_id !== req.user?.org_id)) {
    res.status(404).json({ error: "Assessment not found." });
    return;
  }

  if (req.user?.role !== "super_admin" && !orgHasPaidAccess(assessment.org_id)) {
    res.status(402).json({ error: "Payment required to unlock policy remediation." });
    return;
  }
  const org = db.prepare("SELECT * FROM organisations WHERE id = ?").get(assessment.org_id) as Record<string, unknown>;
  try {
    const fixedHtml = await applyAssessmentFixesWithRag(
      { name: org.name, sector: org.sector, ...JSON.parse(String(org.profile_json || "{}")) },
      assessment.extracted_text || "",
      JSON.parse(assessment.gaps_json || "[]"),
      assessment.policy_type
    );
    const title = `Remediated ${assessment.policy_type === "external" ? "External Privacy" : "Internal Data Protection"} Policy \u2014 ${org.name}`;
    const latest = db
      .prepare("SELECT MAX(version) as v FROM policies WHERE org_id = ? AND policy_type = ?")
      .get(assessment.org_id, assessment.policy_type) as { v: number | null };
    const version = (latest?.v || 0) + 1;
    const ins = db
      .prepare("INSERT INTO policies (org_id, policy_type, title, content_html, citations_json, version, status) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(assessment.org_id, assessment.policy_type, title, fixedHtml, JSON.stringify(["NDPA 2023", "NDPC GAID"]), version, "draft");
    const policyId = Number(ins.lastInsertRowid);
    db.prepare("UPDATE assessments SET fixed_policy_id = ? WHERE id = ?").run(policyId, id);
    logAudit(req.user!.id, "assessment.apply_fix", req, { assessment_id: id, policy_id: policyId });

    // -- MILESTONE 2: AUTO-REASSESS THE REMEDIATED POLICY --
    let reassessmentData: any = null;
    try {
      const { assessPolicyWithRag } = await import("./server/gemini.ts");
      const plainText = stripHtmlToText(fixedHtml);
      const fullOrgProfile = {
        name: org.name,
        sector: org.sector,
        ...JSON.parse(String(org.profile_json || "{}")),
      };
      // Retry-wrapped reassessment to survive 503 spikes
      const { callAIWithRetry } = await import("./server/gemini.ts").then(m => ({ callAIWithRetry: (m as any).callAIWithRetry })).catch(() => ({ callAIWithRetry: null }));
      // Fallback: if callAIWithRetry not exported, use direct call
      const reassessment = await (async () => {
        const geminiModule = await import("./server/gemini.ts");
        if (typeof (geminiModule as any).callAIWithRetry === "function") {
          return (geminiModule as any).callAIWithRetry(
            () => geminiModule.assessPolicyWithRag(fullOrgProfile, plainText, assessment.policy_type),
            { maxAttempts: 4, baseDelayMs: 3000, label: "reassessment" }
          );
        }
        return geminiModule.assessPolicyWithRag(fullOrgProfile, plainText, assessment.policy_type);
      })();

      const originalGaps = JSON.parse(assessment.gaps_json || "[]") as Array<{ control: string; [key: string]: unknown }>;
      const newGaps = reassessment.gaps || [];
      const originalGapKeys = new Set(originalGaps.map((g: { control?: string }) => String(g.control || "").toLowerCase()));
      const newGapKeys = new Set(newGaps.map((g: { control?: string }) => String(g.control || "").toLowerCase()));

      const resolvedGaps = originalGaps.filter((g: { control?: string }) => !newGapKeys.has(String(g.control || "").toLowerCase()));
      const outstandingGaps = newGaps.filter((g: { control?: string }) => originalGapKeys.has(String(g.control || "").toLowerCase()));
      const missingOrgInfo = detectMissingOrgInfo(fixedHtml, fullOrgProfile);

      const scoreImprovement = Number(reassessment.overall_score || 0) - Number(assessment.overall_score || 0);

      const reIns = db.prepare(
        `INSERT INTO policy_reassessments
          (original_assessment_id, remediated_policy_id, original_score, new_score, score_improvement,
           resolved_gaps_json, outstanding_gaps_json, missing_org_info_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      ).run(
        id,
        policyId,
        Number(assessment.overall_score || 0),
        Number(reassessment.overall_score || 0),
        scoreImprovement,
        JSON.stringify(resolvedGaps),
        JSON.stringify(outstandingGaps),
        JSON.stringify(missingOrgInfo)
      );

      // Auto-publish if quality is high enough
      const qualityAchieved = 
        Number(reassessment?.overall_score ?? 0) >= 95 &&
        outstandingGaps.length === 0 &&
        missingOrgInfo.length === 0;
      
      if (qualityAchieved) {
        db.prepare("UPDATE policies SET status = 'final' WHERE id = ?").run(policyId);
        console.log(`[Milestone2] Policy #${policyId} auto-published (score ${reassessment.overall_score}%, 0 gaps, 0 missing info)`);
      }

      reassessmentData = {
        id: Number(reIns.lastInsertRowid),
        original_score: Number(assessment.overall_score || 0),
        new_score: Number(reassessment.overall_score || 0),
        new_grade: reassessment.grade,
        score_improvement: scoreImprovement,
        resolved_gaps: resolvedGaps,
        outstanding_gaps: outstandingGaps,
        missing_org_info: missingOrgInfo,
        disclaimer: "Automated reassessment - not a legal certification. Verify all claims before publication.",
      };
      logAudit(req.user!.id, "assessment.reassess", req, { assessment_id: id, policy_id: policyId, new_score: reassessment.overall_score });
    } catch (reassessErr) {
      console.error("[Milestone2] Reassessment failed:", reassessErr);
      // Don't fail the whole request - policy was still created
    }

    res.json({ policy_id: policyId, title, version, content_html: fixedHtml, reassessment: reassessmentData });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to apply automated fix." });
  }
});

app.get("/api/policies/:id/reassessment", requireAuth, (req: AuthedRequest, res) => {
  const policyId = Number(req.params.id);
  if (!policyId || Number.isNaN(policyId)) {
    return res.status(400).json({ error: "Invalid policy ID." });
  }
  const policy = db.prepare("SELECT org_id FROM policies WHERE id = ?").get(policyId) as { org_id: number } | undefined;
  if (!policy || (req.user?.role !== "super_admin" && policy.org_id !== req.user?.org_id)) {
    return res.status(404).json({ error: "Policy not found or not authorised." });
  }
  const reassessment = db.prepare(
    "SELECT * FROM policy_reassessments WHERE remediated_policy_id = ? ORDER BY id DESC LIMIT 1"
  ).get(policyId) as any;
  if (!reassessment) {
    return res.status(404).json({ error: "No reassessment found for this policy." });
  }
  res.json({
    id: reassessment.id,
    original_score: reassessment.original_score,
    new_score: reassessment.new_score,
    score_improvement: reassessment.score_improvement,
    resolved_gaps: JSON.parse(reassessment.resolved_gaps_json || "[]"),
    outstanding_gaps: JSON.parse(reassessment.outstanding_gaps_json || "[]"),
    missing_org_info: JSON.parse(reassessment.missing_org_info_json || "[]"),
    created_at: reassessment.created_at,
    disclaimer: "Automated reassessment — not a legal certification. Verify all claims before publication.",
  });
});

app.get("/api/assessments/:id/report", requireAuth, async (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const row = db
    .prepare("SELECT a.*, o.name as org_name FROM assessments a JOIN organisations o ON a.org_id = o.id WHERE a.id = ?")
    .get(id) as Record<string, unknown> | undefined;
  if (!row || row.deleted_at || (req.user?.role !== "super_admin" && Number(row.org_id) !== req.user?.org_id)) {
    res.status(404).json({ error: "Assessment not found." });
    return;
  }
  if (req.user?.role !== "super_admin" && !orgHasPaidAccess(Number(row.org_id))) {
    res.status(402).json({ error: "Payment required to download assessment reports." });
    return;
  }
  const pdf = await buildAssessmentReportPdfBuffer(String(row.org_name), {
    document_name: String(row.document_name),
    overall_score: Number(row.overall_score),
    grade: String(row.grade),
    domain_scores: JSON.parse(String(row.domain_scores_json || "{}")),
    gaps: JSON.parse(String(row.gaps_json || "[]")),
  });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="ndpa_assessment_report_${id}.pdf"`);
  res.send(pdf);
});

// --- PRICING & STAFF-BASED AUTO CALCULATOR ---
const defaultPricingPageContent = {
  eyebrow: "MCDE Approved Fee Schedule",
  heading: "Transparent Staff-Based Compliance Pricing",
  introduction: "Fees automatically scale to your organisation's staff headcount. Enter your staff count below to preview your exact service fee before onboarding.",
};

function getPricingPageContent() {
  const row = db.prepare(
    "SELECT value FROM app_settings WHERE key = ?"
  ).get("system_page_pricing_content") as { value: string } | undefined;

  if (!row) return defaultPricingPageContent;

  try {
    const parsed = JSON.parse(row.value);
    return {
      eyebrow: String(parsed.eyebrow || defaultPricingPageContent.eyebrow),
      heading: String(parsed.heading || defaultPricingPageContent.heading),
      introduction: String(parsed.introduction || defaultPricingPageContent.introduction),
    };
  } catch {
    return defaultPricingPageContent;
  }
}

// Public read-only content. Fee data remains on the existing fee-items API.
app.get("/api/system-pages/pricing", (_req, res) => {
  res.json(getPricingPageContent());
});

// Super Admin read access to the Pricing system page.
app.get("/api/admin/system-pages/pricing", requireAdmin, (_req, res) => {
  res.json(getPricingPageContent());
});

// Super Admin content editing. Fee schedules and calculator settings are separate.
app.put("/api/admin/system-pages/pricing", requireAdmin, (req: AuthedRequest, res) => {
  const eyebrow = String(req.body?.eyebrow ?? "").trim();
  const heading = String(req.body?.heading ?? "").trim();
  const introduction = String(req.body?.introduction ?? "").trim();

  if (!eyebrow || !heading || !introduction) {
    res.status(400).json({ error: "All Pricing page content fields are required." });
    return;
  }

  if (eyebrow.length > 120 || heading.length > 180 || introduction.length > 1000) {
    res.status(400).json({ error: "Pricing page content exceeds the permitted character limits." });
    return;
  }

  const content = { eyebrow, heading, introduction };

  db.prepare(
    "INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)"
  ).run("system_page_pricing_content", JSON.stringify(content));

  logAudit(req.user!.id, "admin.update_system_pricing_page", req, {
    page: "pricing",
    fields: ["eyebrow", "heading", "introduction"],
  });

  res.json({ updated: true, content });
});
app.get("/api/pricing/fee-items", (_req, res) => {
  const items = db.prepare("SELECT * FROM fee_items ORDER BY id ASC").all() as Array<Record<string, unknown>>;
  const tiersStmt = db.prepare("SELECT * FROM fee_tiers WHERE fee_item_id = ? ORDER BY min_staff ASC");
  res.json(
    items.map((item) => ({
      ...item,
      is_active: Boolean(item.is_active),
      tiers: tiersStmt.all(Number(item.id)),
    }))
  );
});

app.post("/api/pricing/fee-items", requireAdmin, (req: AuthedRequest, res) => {
  const name = String(req.body?.name || "").trim();
  const pricingType = req.body?.pricing_type === "fixed" ? "fixed" : "staff_based";
  const basePrice = Math.max(0, Number(req.body?.base_price ?? 0));
  const tiers = Array.isArray(req.body?.tiers) ? [...req.body.tiers] : [];
  tiers.sort((a, b) => Number(a.min_staff) - Number(b.min_staff));

  for (let i = 0; i < tiers.length - 1; i++) {
    const currMax = tiers[i].max_staff;
    if (currMax === null || currMax === undefined || Number(currMax) >= Number(tiers[i + 1].min_staff)) {
      res.status(400).json({ error: "Staff pricing tiers must not overlap." });
      return;
    }
  }

  const ins = db
    .prepare("INSERT INTO fee_items (name, description, base_price, pricing_type, is_active, applies_to, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(
      name,
      String(req.body?.description || ""),
      basePrice,
      pricingType,
      req.body?.is_active === false ? 0 : 1,
      String(req.body?.applies_to || "Both"),
      req.user!.id
    );
  const feeItemId = Number(ins.lastInsertRowid);
  const insertTier = db.prepare("INSERT INTO fee_tiers (fee_item_id, min_staff, max_staff, price, label) VALUES (?, ?, ?, ?, ?)");
  for (const t of tiers) {
    insertTier.run(
      feeItemId,
      Number(t.min_staff),
      t.max_staff !== null && t.max_staff !== "" && t.max_staff !== undefined ? Number(t.max_staff) : null,
      Number(t.price),
      String(t.label || `${t.min_staff}-${t.max_staff ?? "+"} staff`)
    );
  }
  logAudit(req.user!.id, "pricing.create_fee_item", req, { fee_item_id: feeItemId, name });
  res.status(201).json({ id: feeItemId, name });
});

app.put("/api/pricing/fee-items/:id", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare("SELECT id FROM fee_items WHERE id = ?").get(id);
  if (!existing) {
    res.status(404).json({ error: "Fee item not found." });
    return;
  }
  const tiers = Array.isArray(req.body?.tiers) ? [...req.body.tiers] : [];
  tiers.sort((a, b) => Number(a.min_staff) - Number(b.min_staff));
  for (let i = 0; i < tiers.length - 1; i++) {
    const currMax = tiers[i].max_staff;
    if (currMax === null || currMax === undefined || Number(currMax) >= Number(tiers[i + 1].min_staff)) {
      res.status(400).json({ error: "Staff pricing tiers must not overlap." });
      return;
    }
  }

  db.prepare("UPDATE fee_items SET name = ?, description = ?, base_price = ?, pricing_type = ?, is_active = ?, applies_to = ? WHERE id = ?").run(
    String(req.body?.name || ""),
    String(req.body?.description || ""),
    Math.max(0, Number(req.body?.base_price ?? 0)),
    req.body?.pricing_type === "fixed" ? "fixed" : "staff_based",
    req.body?.is_active === false ? 0 : 1,
    String(req.body?.applies_to || "Both"),
    id
  );
  if (req.body?.tiers) {
    db.prepare("DELETE FROM fee_tiers WHERE fee_item_id = ?").run(id);
    const insertTier = db.prepare("INSERT INTO fee_tiers (fee_item_id, min_staff, max_staff, price, label) VALUES (?, ?, ?, ?, ?)");
    for (const t of tiers) {
      insertTier.run(
        id,
        Number(t.min_staff),
        t.max_staff !== null && t.max_staff !== "" && t.max_staff !== undefined ? Number(t.max_staff) : null,
        Number(t.price),
        String(t.label)
      );
    }
  }
  logAudit(req.user!.id, "pricing.update_fee_item", req, { fee_item_id: id });
  res.json({ updated: true });
});

app.delete("/api/pricing/fee-items/:id", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  db.prepare("UPDATE payments SET fee_item_id = NULL WHERE fee_item_id = ?").run(id);
  db.prepare("DELETE FROM fee_tiers WHERE fee_item_id = ?").run(id);
  db.prepare("DELETE FROM fee_items WHERE id = ?").run(id);
  logAudit(req.user!.id, "pricing.delete_fee_item", req, { fee_item_id: id });
  res.json({ deleted: true });
});

app.post("/api/pricing/calculate", (req, res) => {
  const feeItemId = req.body?.fee_item_id ? Number(req.body.fee_item_id) : getPrimaryActiveFeeItemId();
  if (!feeItemId) {
    res.status(404).json({ error: "No active fee items configured in Fee Items & Tiers." });
    return;
  }
  let staffCount = Number(req.body?.staff_count || 1);
  let overrideAmount: number | null = null;
  let overrideReason: string | null = null;

  if (req.body?.org_id) {
    const org = db
      .prepare("SELECT number_of_staff, fee_override_amount, fee_override_reason FROM organisations WHERE id = ?")
      .get(Number(req.body.org_id)) as
      | { number_of_staff: number; fee_override_amount: number | null; fee_override_reason: string | null }
      | undefined;
    if (org) {
      staffCount = org.number_of_staff;
      overrideAmount = org.fee_override_amount;
      overrideReason = org.fee_override_reason;
    }
  }

  const calc = calculateFee(staffCount, feeItemId, overrideAmount, overrideReason);
  if (!calc) {
    res.status(404).json({ error: "Fee item not found or inactive." });
    return;
  }
  res.json({ ...calc, payment_mode: getPaymentMode() });
});

// --- PAYMENTS (MOCK DEV + PAYSTACK PROD) ---
app.get("/api/payments", requireAuth, (req: AuthedRequest, res) => {
  const rows =
    req.user?.role === "super_admin"
      ? db
          .prepare(
            `SELECT p.*, o.name as org_name, COALESCE(f.name, 'Archived Fee Item') as fee_item_name
             FROM payments p
             JOIN organisations o ON p.org_id = o.id
             LEFT JOIN fee_items f ON p.fee_item_id = f.id
             ORDER BY p.created_at DESC`
          )
          .all()
      : db
          .prepare(
            `SELECT p.*, o.name as org_name, COALESCE(f.name, 'Archived Fee Item') as fee_item_name
             FROM payments p
             JOIN organisations o ON p.org_id = o.id
             LEFT JOIN fee_items f ON p.fee_item_id = f.id
             WHERE p.org_id = ?
             ORDER BY p.created_at DESC`
          )
          .all(req.user!.org_id);
  res.json(rows);
});

app.post("/api/payments/initialize", requireAuth, async (req: AuthedRequest, res) => {
  const orgId = req.user?.org_id;
  const feeItemId = req.body?.fee_item_id ? Number(req.body.fee_item_id) : getPrimaryActiveFeeItemId();
  const simulateFail = Boolean(req.body?.simulate_fail);
  if (!orgId || !feeItemId) {
    res.status(400).json({ error: "Organisation profile and active Fee Item required." });
    return;
  }
  const org = db.prepare("SELECT * FROM organisations WHERE id = ?").get(orgId) as
    | { id: number; name: string; number_of_staff: number; fee_override_amount: number | null; fee_override_reason: string | null }
    | undefined;
  if (!org) {
    res.status(404).json({ error: "Organisation not found." });
    return;
  }

  // Always recalculate server-side Ã¢â‚¬â€ never trust frontend totals
  const calc = calculateFee(org.number_of_staff, feeItemId, org.fee_override_amount, org.fee_override_reason);
  if (!calc) {
    res.status(404).json({ error: "Fee item not found." });
    return;
  }

  const mode = getPaymentMode();
  if (mode === "mock") {
    const ref = `MOCK-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const status = simulateFail ? "failed" : "success";
    db.prepare(
      `INSERT INTO payments (org_id, fee_item_id, staff_count_snapshot, tier_snapshot, amount, vat, total_amount, currency, payment_provider, reference, status, paid_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'NGN', 'mock', ?, ?, ?)`
    ).run(
      orgId,
      feeItemId,
      calc.staff_count,
      calc.tier_matched,
      calc.amount,
      calc.vat,
      calc.total_amount,
      ref,
      status,
      status === "success" ? new Date().toISOString() : null
    );
    if (status === "success") {
      db.prepare("DELETE FROM org_payment_access_revocations WHERE org_id = ?").run(orgId);
    }
    logAudit(req.user!.id, "payments.mock_checkout", req, { reference: ref, status, total_amount: calc.total_amount });
    res.json({ mode: "mock", status, reference: ref, breakdown: calc });
    return;
  }

  // Paystack production flow
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    res.status(503).json({ error: "PAYSTACK_SECRET_KEY is not configured. Enable Mock Payment in Admin or configure Paystack secrets." });
    return;
  }
  const ref = `EDO-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
  const psRes = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: req.user!.email,
      amount: calc.total_amount * 100,
      currency: "NGN",
      reference: ref,
      metadata: { org_id: orgId, fee_item_id: feeItemId, staff_count: calc.staff_count },
    }),
  });
  const psJson = (await psRes.json()) as { status: boolean; message?: string; data?: { authorization_url: string; access_code: string } };
  if (!psRes.ok || !psJson.status || !psJson.data) {
    res.status(502).json({ error: psJson.message || "Paystack initialization failed." });
    return;
  }
  db.prepare(
    `INSERT INTO payments (org_id, fee_item_id, staff_count_snapshot, tier_snapshot, amount, vat, total_amount, currency, payment_provider, reference, status, paystack_access_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'NGN', 'paystack', ?, 'pending', ?)`
  ).run(orgId, feeItemId, calc.staff_count, calc.tier_matched, calc.amount, calc.vat, calc.total_amount, ref, psJson.data.access_code);
  logAudit(req.user!.id, "payments.paystack_init", req, { reference: ref });
  res.json({
    mode: "paystack",
    reference: ref,
    authorization_url: psJson.data.authorization_url,
    access_code: psJson.data.access_code,
    breakdown: calc,
  });
});

app.get("/api/payments/verify/:reference", requireAuth, async (req: AuthedRequest, res) => {
  const ref = String(req.params.reference);

  const payment = db.prepare(
    "SELECT id, org_id, status, payment_provider, total_amount, currency FROM payments WHERE reference = ?"
  ).get(ref) as
    | {
        id: number;
        org_id: number;
        status: string;
        payment_provider: string;
        total_amount: number;
        currency: string;
      }
    | undefined;

  if (!payment || (req.user?.role !== "super_admin" && payment.org_id !== req.user?.org_id)) {
    res.status(404).json({ error: "Payment not found." });
    return;
  }

  if (payment.payment_provider === "mock" || payment.status !== "pending") {
    res.json({ reference: ref, status: payment.status });
    return;
  }

  if (payment.payment_provider !== "paystack") {
    res.status(409).json({ error: "Unsupported payment provider." });
    return;
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY;

  if (!secretKey) {
    res.status(503).json({ error: "Payment verification is not configured." });
    return;
  }

  try {
    const verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(ref)}`,
      {
        headers: { Authorization: `Bearer ${secretKey}` },
      }
    );

    const verifyJson = (await verifyRes.json()) as {
      status?: boolean;
      data?: {
        reference?: string;
        status?: string;
        amount?: number;
        currency?: string;
      };
    };

    if (!verifyRes.ok || !verifyJson.status) {
      res.status(502).json({ error: "The payment provider could not verify this transaction." });
      return;
    }

    const verified = verifyJson.data;

    if (
      verified?.status === "success" &&
      verified.reference === ref &&
      Number(verified.amount) === payment.total_amount * 100 &&
      String(verified.currency || "").toUpperCase() === payment.currency.toUpperCase()
    ) {
      const update = db.prepare(
        `UPDATE payments
         SET status = 'success', paid_at = datetime('now')
         WHERE id = ? AND status = 'pending' AND payment_provider = 'paystack'`
      ).run(payment.id);

      if (Number(update.changes) > 0) {
        db.prepare("DELETE FROM org_payment_access_revocations WHERE org_id = ?").run(payment.org_id);

        logAudit(req.user!.id, "payments.verify_success", req, {
          reference: ref,
          org_id: payment.org_id,
          amount: payment.total_amount,
          currency: payment.currency,
        });
      }
    }

    const latest = db.prepare(
      "SELECT status FROM payments WHERE id = ?"
    ).get(payment.id) as { status: string } | undefined;

    res.json({ reference: ref, status: latest?.status || payment.status });
  } catch {
    res.status(502).json({ error: "Payment verification could not be completed. Please retry." });
  }
});

app.post("/api/payments/webhook", (req, res) => {
  const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody;

  // Paystack signatures must be calculated from the exact bytes received.
  // Never substitute JSON.stringify(req.body), because it changes the signed payload.
  if (!Buffer.isBuffer(rawBody)) {
    res.status(400).json({ error: "Original webhook request body is unavailable." });
    return;
  }

  const paystackSignature = String(req.headers["paystack-signature"] || "").trim();
  const legacySignature = String(req.headers["x-paystack-signature"] || "").trim();

  let signatureValid = false;

  if (paystackSignature) {
    // Current Paystack format:
    // t=<unix-seconds>,v1=<key-id>:<128-char-hex-signature>[,v1=...]
    const signingSecret = process.env.PAYSTACK_WEBHOOK_SECRET || "";

    if (!signingSecret) {
      res.status(503).json({ error: "Paystack webhook signing secret is not configured." });
      return;
    }

    const fields = paystackSignature.split(",").map((part) => part.trim());
    const timestampFields = fields.filter((part) => part.startsWith("t="));
    const signatureFields = fields.filter((part) => part.startsWith("v1="));

    if (timestampFields.length !== 1 || signatureFields.length < 1) {
      res.status(401).json({ error: "Invalid Paystack signature." });
      return;
    }

    const timestampText = timestampFields[0].slice(2);
    if (!/^[0-9]{1,12}$/.test(timestampText)) {
      res.status(401).json({ error: "Invalid Paystack signature." });
      return;
    }

    const timestampSeconds = Number(timestampText);
    const nowSeconds = Math.floor(Date.now() / 1000);

    if (
      !Number.isSafeInteger(timestampSeconds) ||
      Math.abs(nowSeconds - timestampSeconds) > 300
    ) {
      res.status(401).json({ error: "Paystack signature timestamp is outside the allowed window." });
      return;
    }

    const computedSignature = crypto
      .createHmac("sha512", signingSecret)
      .update(`${timestampText}.`)
      .update(rawBody)
      .digest();

    // Paystack may send multiple v1 values; accept any valid signature for the configured active secret.
    for (const field of signatureFields) {
      const value = field.slice(3);
      const separator = value.lastIndexOf(":");

      if (separator <= 0) continue;

      const keyId = value.slice(0, separator);
      const hexSignature = value.slice(separator + 1);

      if (
        !/^[A-Za-z0-9_-]{1,128}$/.test(keyId) ||
        !/^[a-f0-9]{128}$/i.test(hexSignature)
      ) {
        continue;
      }

      const suppliedSignature = Buffer.from(hexSignature, "hex");

      if (
        suppliedSignature.length === computedSignature.length &&
        crypto.timingSafeEqual(computedSignature, suppliedSignature)
      ) {
        signatureValid = true;
      }
    }
  } else {
    // Backward compatibility for Paystack's legacy header.
    const secret = process.env.PAYSTACK_SECRET_KEY || "";

    if (!secret || !/^[a-f0-9]{128}$/i.test(legacySignature)) {
      res.status(401).json({ error: "Invalid Paystack signature." });
      return;
    }

    const suppliedSignature = Buffer.from(legacySignature, "hex");
    const computedSignature = crypto
      .createHmac("sha512", secret)
      .update(rawBody)
      .digest();

    signatureValid =
      suppliedSignature.length === computedSignature.length &&
      crypto.timingSafeEqual(computedSignature, suppliedSignature);
  }

  if (!signatureValid) {
    res.status(401).json({ error: "Invalid Paystack signature." });
    return;
  }

  if (req.body?.event === "charge.success") {
    const ref = String(req.body?.data?.reference || "");
    const amountKobo = Number(req.body?.data?.amount);
    const currency = String(req.body?.data?.currency || "").toUpperCase();

    if (ref && Number.isSafeInteger(amountKobo) && amountKobo > 0) {
      const payment = db.prepare(
        `SELECT id, org_id, status, total_amount, currency, payment_provider
         FROM payments WHERE reference = ?`
      ).get(ref) as
        | {
            id: number;
            org_id: number;
            status: string;
            total_amount: number;
            currency: string;
            payment_provider: string;
          }
        | undefined;

      if (
        payment &&
        payment.payment_provider === "paystack" &&
        payment.status === "pending" &&
        amountKobo === payment.total_amount * 100 &&
        currency === payment.currency.toUpperCase()
      ) {
        const update = db.prepare(
          `UPDATE payments
           SET status = 'success', paid_at = datetime('now')
           WHERE id = ? AND status = 'pending' AND payment_provider = 'paystack'`
        ).run(payment.id);

        if (Number(update.changes) > 0) {
          db.prepare(
            "DELETE FROM org_payment_access_revocations WHERE org_id = ?"
          ).run(payment.org_id);

          logAudit(null, "payments.webhook_success", req, {
            reference: ref,
            org_id: payment.org_id,
            amount: payment.total_amount,
            currency: payment.currency,
          });
        }
      }
    }
  }

  // Refund events must identify one exact local refund attempt.
  // Do not fall back to the transaction reference: one payment can have
  // more than one refund attempt, and that fallback is ambiguous.
  const refundEvent = String(req.body?.event || "");
  const refundEventStatuses: Record<string, string> = {
    "refund.pending": "pending",
    "refund.processing": "processing",
    "refund.needs-attention": "needs-attention",
    "refund.failed": "failed",
    "refund.processed": "processed",
  };

  const nextRefundStatus = refundEventStatuses[refundEvent];

  if (nextRefundStatus) {
    const data = req.body?.data || {};
    const providerRefundReference = String(data.refund_reference || "");
    const providerRefundId = data.id == null ? "" : String(data.id);
    const transactionReference = String(
      data.transaction_reference || data.transaction?.reference || ""
    );

    if (providerRefundReference || providerRefundId) {
      const matches = db.prepare(`
        SELECT pr.id, pr.payment_id, pr.amount, pr.currency,
               p.org_id, p.reference AS payment_reference, pr.status AS current_status
        FROM payment_refunds pr
        JOIN payments p ON p.id = pr.payment_id
        WHERE (? <> '' AND pr.reference = ?)
           OR (? <> '' AND pr.provider_refund_id = ?)
        ORDER BY pr.id DESC
      `).all(
        providerRefundReference,
        providerRefundReference,
        providerRefundId,
        providerRefundId
      ) as Array<{
        id: number;
        payment_id: number;
        amount: number;
        currency: string;
        org_id: number;
        payment_reference: string;
        current_status: string;
      }>;

      const refundRecord = matches.length === 1 ? matches[0] : undefined;
      const eventAmount = Number(data.amount);
      const eventCurrency = String(data.currency || "").toUpperCase();

      if (
        refundRecord &&
        transactionReference === refundRecord.payment_reference &&
        Number.isSafeInteger(eventAmount) &&
        eventAmount === Number(refundRecord.amount) &&
        eventCurrency === String(refundRecord.currency).toUpperCase() &&
        refundRecord.current_status !== "processed"
      ) {
        const update = db.prepare(`
          UPDATE payment_refunds
          SET status = ?,
              provider_status = ?,
              provider_refund_id = COALESCE(provider_refund_id, ?),
              updated_at = datetime('now'),
              processed_at = CASE
                WHEN ? = 'processed' THEN datetime('now')
                ELSE processed_at
              END
          WHERE id = ? AND status <> 'processed'
        `).run(
          nextRefundStatus,
          nextRefundStatus,
          providerRefundId || null,
          nextRefundStatus,
          refundRecord.id
        );

        if (Number(update.changes) > 0 && nextRefundStatus === "processed") {
          db.prepare(`
            UPDATE payments
            SET status = 'refunded'
            WHERE id = ? AND status = 'success'
          `).run(refundRecord.payment_id);

          db.prepare(`
            INSERT INTO org_payment_access_revocations (org_id, revoked_by, reason)
            VALUES (?, NULL, ?)
            ON CONFLICT(org_id) DO UPDATE SET
              revoked_by = NULL,
              reason = excluded.reason,
              revoked_at = datetime('now')
          `).run(
            refundRecord.org_id,
            `Paystack refund processed for payment ${refundRecord.payment_reference}`
          );
        }
      }
    }
  }

  res.json({ received: true });
});
app.post("/api/payments/:reference/refund", requireAdmin, async (req: AuthedRequest, res) => {
  const ref = String(req.params.reference || "").trim();

  if (!ref) {
    res.status(400).json({ error: "Payment reference is required." });
    return;
  }

  const payment = db.prepare(`
    SELECT id, org_id, status, payment_provider, total_amount, currency
    FROM payments
    WHERE reference = ?
  `).get(ref) as {
    id: number;
    org_id: number;
    status: string;
    payment_provider: string;
    total_amount: number;
    currency: string;
  } | undefined;

  if (!payment) {
    res.status(404).json({ error: "Payment not found." });
    return;
  }

  if (payment.payment_provider !== "paystack") {
    res.status(409).json({
      error: "Only verified Paystack payments can be refunded through this endpoint."
    });
    return;
  }

  if (payment.status !== "success") {
    res.status(409).json({
      error: "Only successful payments are eligible for a refund."
    });
    return;
  }

  const existingRefund = db.prepare(`
    SELECT id, reference, status, provider_refund_id
    FROM payment_refunds
    WHERE payment_id = ?
      AND status IN ('initiating', 'pending', 'processing', 'needs-attention', 'unknown')
    ORDER BY id DESC
    LIMIT 1
  `).get(payment.id) as {
    id: number;
    reference: string;
    status: string;
    provider_refund_id: string | null;
  } | undefined;

  if (existingRefund) {
    res.status(409).json({
      error: "A refund attempt is already active or requires reconciliation. No duplicate request was sent.",
      refund_reference: existingRefund.reference,
      refund_status: existingRefund.status
    });
    return;
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY;

  if (!secretKey) {
    res.status(503).json({
      error: "Paystack is not configured. No refund request was sent."
    });
    return;
  }

  const amountKobo = Math.round(Number(payment.total_amount) * 100);

  if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
    res.status(409).json({ error: "Payment amount is invalid." });
    return;
  }

  const currency = String(payment.currency || "").toUpperCase();

  if (!currency || currency !== "NGN") {
    res.status(409).json({ error: "Unsupported payment currency for refund." });
    return;
  }

  const refundReference = `EDORF-${crypto.randomBytes(16).toString("hex")}`;

  const insert = db.prepare(`
    INSERT INTO payment_refunds
      (payment_id, reference, amount, currency, status, created_by)
    VALUES (?, ?, ?, ?, 'initiating', ?)
  `).run(
    payment.id,
    refundReference,
    amountKobo,
    currency,
    req.user!.id
  );

  const refundId = Number(insert.lastInsertRowid);

  try {
    const providerResponse = await fetch("https://api.paystack.co/refund", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        transaction: ref,
        amount: amountKobo,
        currency,
        reference: refundReference,
        merchant_note: `Refund request for payment ${ref}`
      })
    });

    const providerJson = await providerResponse.json() as {
      status?: boolean;
      message?: string;
      data?: {
        id?: number | string;
        reference?: string;
        status?: string;
      };
    };

    if (!providerResponse.ok || providerJson.status !== true || !providerJson.data) {
      const reason = String(providerJson.message || "Paystack rejected the refund request.");

      db.prepare(`
        UPDATE payment_refunds
        SET status = 'failed',
            provider_status = 'failed',
            failure_reason = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(reason.slice(0, 500), refundId);

      logAudit(req.user!.id, "payments.refund_failed", req, {
        reference: ref,
        refund_reference: refundReference
      });

      res.status(502).json({
        error: "Paystack did not accept the refund request.",
        refund_reference: refundReference,
        details: reason
      });
      return;
    }

    const providerStatus = String(providerJson.data.status || "").toLowerCase();

    const allowedStatuses = [
      "pending",
      "processing",
      "needs-attention",
      "processed",
      "failed"
    ];

    const refundStatus = allowedStatuses.includes(providerStatus)
      ? providerStatus
      : "unknown";

    db.prepare(`
      UPDATE payment_refunds
      SET provider_refund_id = ?,
          provider_status = ?,
          status = ?,
          updated_at = datetime('now'),
          processed_at = CASE WHEN ? = 'processed' THEN datetime('now') ELSE processed_at END
      WHERE id = ?
    `).run(
      providerJson.data.id == null ? null : String(providerJson.data.id),
      providerStatus || null,
      refundStatus,
      refundStatus,
      refundId
    );

    // A provider response saying "processed" is the only response
    // that permits the local payment to become refunded.
    if (refundStatus === "processed") {
      db.prepare(`
        UPDATE payments
        SET status = 'refunded'
        WHERE id = ? AND status = 'success'
      `).run(payment.id);

      db.prepare(`
        INSERT INTO org_payment_access_revocations (org_id, revoked_by, reason)
        VALUES (?, ?, ?)
        ON CONFLICT(org_id) DO UPDATE SET
          revoked_by = excluded.revoked_by,
          reason = excluded.reason,
          revoked_at = datetime('now')
      `).run(
        payment.org_id,
        req.user!.id,
        `Paystack refund processed for payment ${ref}`
      );
    }

    logAudit(req.user!.id, "payments.refund_initiated", req, {
      reference: ref,
      refund_reference: refundReference,
      refund_status: refundStatus
    });

    res.status(202).json({
      reference: ref,
      refund_reference: refundReference,
      status: refundStatus,
      message: refundStatus === "processed"
        ? "Paystack confirms that the refund has been processed."
        : "Paystack accepted the refund request. The refund is not yet confirmed as completed."
    });

  } catch (error) {
    // Network failure is ambiguous: Paystack may have received
    // the request. Mark unknown and never automatically retry.
    const reason = error instanceof Error ? error.message : "Unknown provider communication error.";

    db.prepare(`
      UPDATE payment_refunds
      SET status = 'unknown',
          failure_reason = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(reason.slice(0, 500), refundId);

    logAudit(req.user!.id, "payments.refund_unknown", req, {
      reference: ref,
      refund_reference: refundReference
    });

    res.status(202).json({
      reference: ref,
      refund_reference: refundReference,
      status: "unknown",
      message: "The provider response could not be confirmed. Reconcile this refund before attempting another request."
    });
  }
});

app.post("/api/payments/:reference/refunds/:refundReference/reconcile", requireAdmin, async (req: AuthedRequest, res) => {
  const paymentReference = String(req.params.reference || "").trim();
  const refundReference = String(req.params.refundReference || "").trim();

  if (!paymentReference || !refundReference) {
    res.status(400).json({ error: "Payment and refund references are required." });
    return;
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    res.status(503).json({ error: "Paystack is not configured." });
    return;
  }

  const refund = db.prepare(`
    SELECT pr.id, pr.reference, pr.amount, pr.currency, pr.status,
           p.id AS payment_id, p.org_id, p.reference AS payment_reference,
           p.status AS payment_status, p.payment_provider
    FROM payment_refunds pr
    JOIN payments p ON p.id = pr.payment_id
    WHERE p.reference = ? AND pr.reference = ?
  `).get(paymentReference, refundReference) as {
    id: number;
    reference: string;
    amount: number;
    currency: string;
    status: string;
    payment_id: number;
    org_id: number;
    payment_reference: string;
    payment_status: string;
    payment_provider: string;
  } | undefined;

  if (!refund) {
    res.status(404).json({ error: "Refund attempt not found for this payment." });
    return;
  }

  if (refund.payment_provider !== "paystack") {
    res.status(409).json({ error: "Only Paystack refund attempts can be reconciled." });
    return;
  }

  if (["processed", "failed"].includes(refund.status)) {
    res.status(409).json({
      error: "This refund attempt is already in a terminal state.",
      refund_status: refund.status
    });
    return;
  }

  if (!["initiating", "unknown", "pending", "processing", "needs-attention"].includes(refund.status)) {
    res.status(409).json({
      error: "This refund attempt is not eligible for reconciliation.",
      refund_status: refund.status
    });
    return;
  }

  try {
    // This is a read-only provider lookup. It never submits another refund.
    const providerResponse = await fetch(
      `https://api.paystack.co/refund?reference=${encodeURIComponent(refund.reference)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json"
        }
      }
    );

    const providerJson = await providerResponse.json() as {
      status?: boolean;
      message?: string;
      data?: unknown;
    };

    if (!providerResponse.ok || providerJson.status !== true || !providerJson.data) {
      res.status(502).json({
        error: "Paystack refund lookup could not be confirmed. The local refund status was not changed."
      });
      return;
    }

    type PaystackRefundRecord = {
      id?: number | string;
      reference?: string;
      transaction_reference?: string;
      transaction?: { reference?: string } | string;
      amount?: number | string;
      currency?: string;
      status?: string;
    };

    const providerRecords = (
      Array.isArray(providerJson.data)
        ? providerJson.data
        : [providerJson.data]
    ) as PaystackRefundRecord[];

    const matchingRecords = providerRecords.filter(
      (record) => String(record.reference || "") === refund.reference
    );

    if (matchingRecords.length !== 1) {
      res.status(409).json({
        error: "Paystack did not return exactly one matching refund. The local status was not changed.",
        matches: matchingRecords.length
      });
      return;
    }

    const record = matchingRecords[0];
    const providerTransactionReference = String(
      record.transaction_reference ||
      (typeof record.transaction === "string"
        ? record.transaction
        : record.transaction?.reference || "")
    );
    const providerAmount = Number(record.amount);
    const providerCurrency = String(record.currency || "").toUpperCase();
    const providerStatus = String(record.status || "").toLowerCase();

    if (
      providerTransactionReference !== refund.payment_reference ||
      !Number.isSafeInteger(providerAmount) ||
      providerAmount !== Number(refund.amount) ||
      providerCurrency !== String(refund.currency).toUpperCase()
    ) {
      logAudit(req.user!.id, "payments.refund_reconcile_mismatch", req, {
        reference: paymentReference,
        refund_reference: refundReference
      });

      res.status(409).json({
        error: "Paystack refund details do not match the local attempt. No local status was changed."
      });
      return;
    }

    const allowedStatuses = [
      "pending",
      "processing",
      "needs-attention",
      "processed",
      "failed"
    ];

    if (!allowedStatuses.includes(providerStatus)) {
      res.status(409).json({
        error: "Paystack returned an unrecognized refund status. The local status was not changed."
      });
      return;
    }

    db.exec("BEGIN IMMEDIATE");

    try {
      const update = db.prepare(`
        UPDATE payment_refunds
        SET provider_refund_id = COALESCE(?, provider_refund_id),
            provider_status = ?,
            status = ?,
            updated_at = datetime('now'),
            failure_reason = CASE WHEN ? = 'failed' THEN failure_reason ELSE NULL END,
            processed_at = CASE
              WHEN ? = 'processed' THEN COALESCE(processed_at, datetime('now'))
              ELSE processed_at
            END
        WHERE id = ? AND status NOT IN ('processed', 'failed')
      `).run(
        record.id == null ? null : String(record.id),
        providerStatus,
        providerStatus,
        providerStatus,
        providerStatus,
        refund.id
      );

      if (Number(update.changes) === 0) {
        db.exec("ROLLBACK");
        res.status(409).json({
          error: "The refund attempt changed while reconciliation was running. Reload its status."
        });
        return;
      }

      if (providerStatus === "processed") {
        db.prepare(`
          UPDATE payments
          SET status = 'refunded'
          WHERE id = ? AND status = 'success'
        `).run(refund.payment_id);

        db.prepare(`
          INSERT INTO org_payment_access_revocations (org_id, revoked_by, reason)
          VALUES (?, ?, ?)
          ON CONFLICT(org_id) DO UPDATE SET
            revoked_by = excluded.revoked_by,
            reason = excluded.reason,
            revoked_at = datetime('now')
        `).run(
          refund.org_id,
          req.user!.id,
          `Paystack refund processed for payment ${refund.payment_reference}`
        );
      }

      db.exec("COMMIT");
    } catch (transactionError) {
      try {
        db.exec("ROLLBACK");
      } catch (rollbackError) {
        console.error("Refund reconciliation rollback failed:", rollbackError);
      }

      throw transactionError;
    }



    logAudit(req.user!.id, "payments.refund_reconciled", req, {
      reference: paymentReference,
      refund_reference: refundReference,
      refund_status: providerStatus
    });

    res.json({
      reference: paymentReference,
      refund_reference: refundReference,
      status: providerStatus,
      payment_status: providerStatus === "processed" ? "refunded" : refund.payment_status,
      message: providerStatus === "processed"
        ? "Paystack confirms that the refund has been processed."
        : providerStatus === "failed"
          ? "Paystack confirms that the refund failed. The original payment remains successful."
          : "The refund is still being processed by Paystack."
    });
  } catch {
    res.status(502).json({
      error: "Paystack refund reconciliation could not be completed. The local status was not changed."
    });
  }
});
app.get("/api/payments/:reference/receipt", requireAuth, async (req: AuthedRequest, res) => {
  const ref = String(req.params.reference);
  const row = db
    .prepare("SELECT p.*, o.name as org_name FROM payments p JOIN organisations o ON p.org_id = o.id WHERE p.reference = ?")
    .get(ref) as Record<string, unknown> | undefined;
  if (!row || (req.user?.role !== "super_admin" && Number(row.org_id) !== req.user?.org_id)) {
    res.status(404).json({ error: "Receipt not found." });
    return;
  }
  const pdf = await buildReceiptPdfBuffer(String(row.org_name), {
    reference: String(row.reference),
    tier_snapshot: String(row.tier_snapshot),
    staff_count_snapshot: Number(row.staff_count_snapshot),
    amount: Number(row.amount),
    vat: Number(row.vat),
    total_amount: Number(row.total_amount),
    payment_provider: String(row.payment_provider),
    status: String(row.status),
    paid_at: row.paid_at as string | null,
  });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="receipt_${ref}.pdf"`);
  res.send(pdf);
});

// --- PAGE BUILDER & PUBLIC PAGES ---
app.get("/api/pages/stats", (_req, res) => {
  const orgs = (db.prepare("SELECT COUNT(*) as c FROM organisations").get() as { c: number }).c;
  const policies = (db.prepare("SELECT COUNT(*) as c FROM policies").get() as { c: number }).c;
  const avgRow = db.prepare("SELECT AVG(overall_score) as avg FROM assessments").get() as { avg: number | null };
  res.json({
    total_orgs: orgs,
    total_policies: policies,
    avg_score: avgRow.avg ? Math.round(avgRow.avg) : 76,
  });
});

app.get("/api/pages", (_req, res) => {
  const rows = db.prepare("SELECT id, slug, title, seo_title, meta_description, og_image_url, status, scheduled_at, show_in_menu, menu_order, updated_at FROM pages WHERE deleted_at IS NULL ORDER BY menu_order ASC, id ASC").all();
  res.json(rows);
});

app.get("/api/pages/by-slug", (req, res) => {
  const rawSlug = String(req.query.slug || "/");
  const slug = rawSlug === "/" ? "/" : "/" + rawSlug.replace(/^\/+/, "");
  const page = db.prepare("SELECT * FROM pages WHERE slug = ? AND deleted_at IS NULL").get(slug) as Record<string, unknown> | undefined;
  if (!page) {
    res.status(404).json({ error: "Page not found." });
    return;
  }
  const preview = req.query.preview === "1";
  const blocksJson = preview || page.status !== "published" ? page.blocks_json : page.published_blocks_json;
  const versions = db
    .prepare("SELECT id, version_number, created_at FROM page_versions WHERE page_id = ? ORDER BY version_number DESC LIMIT 15")
    .all(Number(page.id));
  res.json({
    ...page,
    show_in_menu: Boolean(page.show_in_menu),
    blocks: JSON.parse(String(blocksJson || "[]")),
    draft_blocks: JSON.parse(String(page.blocks_json || "[]")),
    versions,
  });
});

app.post("/api/pages", requireAdmin, (req: AuthedRequest, res) => {
  const rawSlug = String(req.body?.slug || "/").trim();
  const slug = rawSlug === "/" ? "/" : "/" + rawSlug.replace(/^\/+/, "");
  const title = String(req.body?.title || "Untitled Page").trim();
  const blocks = Array.isArray(req.body?.blocks) ? req.body.blocks : [];
  const publish = Boolean(req.body?.publish);
  const existing = db.prepare("SELECT id, published_blocks_json, status FROM pages WHERE slug = ?").get(slug) as
    | { id: number; published_blocks_json: string; status: string }
    | undefined;

  let pageId: number;
  if (existing) {
    pageId = existing.id;
    db.prepare(
      `UPDATE pages SET title = ?, seo_title = ?, meta_description = ?, og_image_url = ?, status = ?, scheduled_at = ?, show_in_menu = ?, menu_order = ?, blocks_json = ?, published_blocks_json = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      title,
      String(req.body?.seo_title || title),
      String(req.body?.meta_description || ""),
      String(req.body?.og_image_url || ""),
      publish ? "published" : req.body?.status || existing.status,
      req.body?.scheduled_at || null,
      req.body?.show_in_menu === false ? 0 : 1,
      Number(req.body?.menu_order || 0),
      JSON.stringify(blocks),
      publish ? JSON.stringify(blocks) : existing.published_blocks_json,
      pageId
    );
  } else {
    const ins = db
      .prepare(
        `INSERT INTO pages (slug, title, seo_title, meta_description, og_image_url, status, scheduled_at, show_in_menu, menu_order, blocks_json, published_blocks_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        slug,
        title,
        String(req.body?.seo_title || title),
        String(req.body?.meta_description || ""),
        String(req.body?.og_image_url || ""),
        publish ? "published" : "draft",
        req.body?.scheduled_at || null,
        req.body?.show_in_menu === false ? 0 : 1,
        Number(req.body?.menu_order || 0),
        JSON.stringify(blocks),
        publish ? JSON.stringify(blocks) : "[]"
      );
    pageId = Number(ins.lastInsertRowid);
  }

  const verCount = (db.prepare("SELECT COUNT(*) as c FROM page_versions WHERE page_id = ?").get(pageId) as { c: number }).c + 1;
  db.prepare("INSERT INTO page_versions (page_id, version_number, blocks_json, created_by) VALUES (?, ?, ?, ?)").run(
    pageId,
    verCount,
    JSON.stringify(blocks),
    req.user!.id
  );
  logAudit(req.user!.id, publish ? "pages.publish" : "pages.save_draft", req, { slug, version: verCount });
  res.json({ id: pageId, slug, version: verCount, status: publish ? "published" : "draft" });
});

app.post("/api/pages/:id/rollback", requireAdmin, (req: AuthedRequest, res) => {
  const pageId = Number(req.params.id);
  const versionId = Number(req.body?.version_id);
  const ver = db.prepare("SELECT blocks_json, version_number FROM page_versions WHERE id = ? AND page_id = ?").get(versionId, pageId) as
    | { blocks_json: string; version_number: number }
    | undefined;
  if (!ver) {
    res.status(404).json({ error: "Revision not found." });
    return;
  }
  db.prepare("UPDATE pages SET blocks_json = ?, published_blocks_json = ?, updated_at = datetime('now') WHERE id = ?").run(
    ver.blocks_json,
    ver.blocks_json,
    pageId
  );
  logAudit(req.user!.id, "pages.rollback", req, { page_id: pageId, version: ver.version_number });
  res.json({ rolled_back_to: ver.version_number, blocks: JSON.parse(ver.blocks_json) });
});

//
// Milestone 7C: Super Admin page management.
// Page revisions are retained when a page is archived.
//

app.get("/api/admin/pages", requireAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT
      p.id, p.slug, p.title, p.status, p.seo_title, p.meta_description,
      p.og_image_url, p.show_in_menu, p.menu_order, p.updated_at, p.deleted_at,
      (SELECT COUNT(*) FROM page_versions pv WHERE pv.page_id = p.id) AS version_count,
      (SELECT MAX(pv.created_at) FROM page_versions pv WHERE pv.page_id = p.id) AS latest_revision_at
    FROM pages p
    ORDER BY CASE WHEN p.deleted_at IS NULL THEN 0 ELSE 1 END,
             p.menu_order ASC, p.id ASC
  `).all();

  res.json(rows);
});

app.post("/api/admin/pages/:id/archive", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid page ID." });
    return;
  }

  const page = db.prepare("SELECT id, slug, title, deleted_at FROM pages WHERE id = ?").get(id) as
    | { id: number; slug: string; title: string; deleted_at: string | null }
    | undefined;

  if (!page) {
    res.status(404).json({ error: "Page not found." });
    return;
  }
  if (page.slug === "/") {
    res.status(409).json({ error: "The home page cannot be archived." });
    return;
  }
  if (page.deleted_at) {
    res.status(409).json({ error: "This page is already archived." });
    return;
  }

  db.prepare("UPDATE pages SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(id);
  logAudit(req.user!.id, "admin.archive_page", req, { page_id: id, slug: page.slug, title: page.title });
  res.json({ archived: true });
});

app.post("/api/admin/pages/:id/restore", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid page ID." });
    return;
  }

  const page = db.prepare("SELECT id, slug, title, deleted_at FROM pages WHERE id = ?").get(id) as
    | { id: number; slug: string; title: string; deleted_at: string | null }
    | undefined;

  if (!page) {
    res.status(404).json({ error: "Page not found." });
    return;
  }
  if (!page.deleted_at) {
    res.status(409).json({ error: "This page is not archived." });
    return;
  }

  db.prepare("UPDATE pages SET deleted_at = NULL, updated_at = datetime('now') WHERE id = ?").run(id);
  logAudit(req.user!.id, "admin.restore_page", req, { page_id: id, slug: page.slug, title: page.title });
  res.json({ restored: true });
});

app.patch("/api/admin/pages/:id/status", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const status = String(req.body?.status || "");

  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid page ID." });
    return;
  }
  if (status !== "draft" && status !== "published") {
    res.status(400).json({ error: "Status must be draft or published." });
    return;
  }

  const page = db.prepare("SELECT id, slug, title, status, deleted_at FROM pages WHERE id = ?").get(id) as
    | { id: number; slug: string; title: string; status: string; deleted_at: string | null }
    | undefined;

  if (!page) {
    res.status(404).json({ error: "Page not found." });
    return;
  }
  if (page.deleted_at) {
    res.status(409).json({ error: "Restore this page before changing its publication status." });
    return;
  }

  if (status === "published") {
    db.prepare(`
      UPDATE pages
      SET status = 'published',
          published_blocks_json = blocks_json,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(id);
  } else {
    db.prepare("UPDATE pages SET status = 'draft', updated_at = datetime('now') WHERE id = ?").run(id);
  }

  logAudit(req.user!.id, status === "published" ? "admin.publish_page" : "admin.unpublish_page", req, {
    page_id: id,
    slug: page.slug,
    title: page.title,
  });
  res.json({ updated: true, status });
});
// --- MEDIA LIBRARY ---
app.get("/api/media", requireAdmin, (_req, res) => {
  const rows = db.prepare("SELECT id, filename, secure_url, public_id, mime_type, size_bytes, created_at FROM media WHERE is_active = 1 ORDER BY created_at DESC").all() as Array<{
    id: number;
    filename: string;
    secure_url: string;
    public_id: string;
    mime_type: string;
    size_bytes: number;
    created_at: string;
  }>;
  res.json(
    rows.map((r) => ({
      ...r,
      secure_url: r.secure_url.startsWith("data:") ? `/api/media/file/${r.id}` : r.secure_url,
    }))
  );
});

app.get("/api/media/file/:id", (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare("SELECT mime_type, secure_url FROM media WHERE id = ?").get(id) as
    | { mime_type: string; secure_url: string }
    | undefined;
  if (!row) {
    res.status(404).send("Media not found");
    return;
  }
  const match = row.secure_url.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    res.redirect(row.secure_url);
    return;
  }
  const buf = Buffer.from(match[2], "base64");
  res.setHeader("Content-Type", row.mime_type || match[1]);
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.send(buf);
});

app.post("/api/media", requireAdmin, uploadImages.single("file"), (req: AuthedRequest, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: "Image file required." });
    return;
  }
  const cleanName = path.basename(file.originalname || "asset.png");
  const ext = cleanName.split(".").pop()?.toLowerCase() || "";
  if (!["png", "jpg", "jpeg", "webp"].includes(ext)) {
    res.status(400).json({ error: "Only PNG, JPG, and WEBP images allowed." });
    return;
  }
  const magic = validateMagicBytes(file.buffer, ext);
  if (!magic.ok) {
    res.status(400).json({ error: magic.error });
    return;
  }
  const dataUrl = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
  const publicId = `copilot/media/${crypto.randomUUID()}`;
  const ins = db
    .prepare("INSERT INTO media (filename, secure_url, public_id, mime_type, size_bytes) VALUES (?, ?, ?, ?, ?)")
    .run(cleanName, dataUrl, publicId, file.mimetype, file.size);
  const mediaId = Number(ins.lastInsertRowid);
  res.status(201).json({
    id: mediaId,
    filename: cleanName,
    secure_url: `/api/media/file/${mediaId}`,
    public_id: publicId,
  });
});


// Super Admin media deletion. Referenced assets are protected.
app.delete("/api/media/:id", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid media ID." });
    return;
  }

  const media = db.prepare("SELECT id, filename, is_active FROM media WHERE id = ?").get(id) as
    | { id: number; filename: string; is_active: number }
    | undefined;

  if (!media || media.is_active !== 1) {
    res.status(404).json({ error: "Active media item not found." });
    return;
  }

  const mediaUrl = `/api/media/file/${id}`;
  const references: Array<{
    page_id: number;
    page_title: string;
    slug: string;
    area: string;
    version_number?: number;
  }> = [];

  const containsMediaUrl = (value: unknown): boolean => {
    if (value === mediaUrl) return true;
    if (Array.isArray(value)) return value.some(containsMediaUrl);
    if (value && typeof value === "object") {
      return Object.values(value as Record<string, unknown>).some(containsMediaUrl);
    }
    return false;
  };

  const jsonContainsMediaUrl = (raw: string | null | undefined): boolean => {
    if (!raw) return false;
    try {
      return containsMediaUrl(JSON.parse(raw));
    } catch {
      return false;
    }
  };

  const pages = db.prepare(
    `SELECT id, title, slug, blocks_json, published_blocks_json, og_image_url
     FROM pages`
  ).all() as Array<{
    id: number;
    title: string;
    slug: string;
    blocks_json: string;
    published_blocks_json: string;
    og_image_url: string | null;
  }>;

  for (const page of pages) {
    if (jsonContainsMediaUrl(page.blocks_json)) {
      references.push({
        page_id: page.id,
        page_title: page.title,
        slug: page.slug,
        area: "Draft page content",
      });
    }

    if (jsonContainsMediaUrl(page.published_blocks_json)) {
      references.push({
        page_id: page.id,
        page_title: page.title,
        slug: page.slug,
        area: "Published page content",
      });
    }

    if (page.og_image_url === mediaUrl) {
      references.push({
        page_id: page.id,
        page_title: page.title,
        slug: page.slug,
        area: "Social sharing image",
      });
    }
  }

  const revisions = db.prepare(
    `SELECT pv.version_number, pv.blocks_json, p.id AS page_id,
            p.title AS page_title, p.slug
     FROM page_versions pv
     JOIN pages p ON p.id = pv.page_id`
  ).all() as Array<{
    version_number: number;
    blocks_json: string;
    page_id: number;
    page_title: string;
    slug: string;
  }>;

  for (const revision of revisions) {
    if (jsonContainsMediaUrl(revision.blocks_json)) {
      references.push({
        page_id: revision.page_id,
        page_title: revision.page_title,
        slug: revision.slug,
        area: "Saved page revision",
        version_number: revision.version_number,
      });
    }
  }

    // Current content remains protected. Revision-only references are archived.
  const activeReferences = references.filter(
    (reference) => reference.area !== "Saved page revision"
  );

  const revisionReferences = references.filter(
    (reference) => reference.area === "Saved page revision"
  );

  if (activeReferences.length > 0) {
    res.status(409).json({
      error: "This image is still used by current page content. Remove those references before removing it from the library.",
      references: activeReferences,
    });
    return;
  }

  if (revisionReferences.length > 0) {
    db.prepare("UPDATE media SET is_active = 0 WHERE id = ?").run(id);

    logAudit(req.user!.id, "admin.archive_media", req, {
      media_id: id,
      filename: media.filename,
      retained_for_revisions: revisionReferences.length,
      revision_references: revisionReferences.map((reference) => ({
        page_id: reference.page_id,
        version_number: reference.version_number,
      })),
    });

    res.json({
      deleted: false,
      archived: true,
      retained_for_revisions: revisionReferences.length,
      message: "Image removed from the active Media Library. The file is retained for saved page revisions.",
    });

    return;
  }

  db.prepare("DELETE FROM media WHERE id = ?").run(id);

  logAudit(req.user!.id, "admin.delete_media", req, {
    media_id: id,
    filename: media.filename,
  });

  res.json({ deleted: true, id });
});
// --- ADMIN MODULE ---
app.get("/api/admin/dashboard", requireAdmin, (_req, res) => {
  const totalOrgs = (db.prepare("SELECT COUNT(*) as c FROM organisations").get() as { c: number }).c;
  const totalPolicies = (db.prepare("SELECT COUNT(*) as c FROM policies").get() as { c: number }).c;
  const assessments = db.prepare("SELECT overall_score, gaps_json FROM assessments").all() as Array<{ overall_score: number; gaps_json: string }>;
  const avgScore = assessments.length ? Math.round(assessments.reduce((acc, a) => acc + a.overall_score, 0) / assessments.length) : 0;

  const failedCounts = new Map<string, number>();
  for (const a of assessments) {
    for (const g of JSON.parse(a.gaps_json || "[]") as Array<{ control: string; status: string }>) {
      if (g.status !== "Present") {
        failedCounts.set(g.control, (failedCounts.get(g.control) || 0) + 1);
      }
    }
  }
  const mostFailedControls = Array.from(failedCounts.entries())
    .map(([control, count]) => ({ control, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const realRev = (
    db.prepare("SELECT COALESCE(SUM(total_amount), 0) as s FROM payments WHERE status = 'success' AND payment_provider = 'paystack'").get() as {
      s: number;
    }
  ).s;
  const mockRev = (
    db.prepare("SELECT COALESCE(SUM(total_amount), 0) as s FROM payments WHERE status = 'success' AND payment_provider = 'mock'").get() as {
      s: number;
    }
  ).s;

  res.json({
    total_orgs: totalOrgs,
    total_policies: totalPolicies,
    total_assessments: assessments.length,
    avg_score: avgScore,
    most_failed_controls: mostFailedControls,
    real_revenue_ngn: realRev,
    mock_revenue_ngn: mockRev,
    payment_mode: getPaymentMode(),
  });
});

app.get("/api/admin/orgs", requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT o.*,
              (SELECT COUNT(*) FROM policies p WHERE p.org_id = o.id) as policy_count,
              (SELECT MAX(overall_score) FROM assessments a WHERE a.org_id = o.id) as latest_score,
              CASE
                WHEN EXISTS (SELECT 1 FROM payments p WHERE p.org_id = o.id AND p.status = 'success')
                 AND NOT EXISTS (SELECT 1 FROM org_payment_access_revocations r WHERE r.org_id = o.id)
                THEN 1 ELSE 0
              END as has_paid_access
       FROM organisations o ORDER BY o.created_at DESC`
    )
    .all();

  const safeRows = rows.map((row: Record<string, unknown>) => {
    const safeRow = { ...row };
    delete safeRow.dpo_contact_encrypted;
    delete safeRow.profile_json;
    return safeRow;
  });

  res.json(safeRows);
});

app.post("/api/admin/orgs/:id/fee-override", requireAdmin, (req: AuthedRequest, res) => {
  const orgId = Number(req.params.id);
  const amount = req.body?.amount === null || req.body?.amount === "" ? null : Number(req.body?.amount);
  const reason = String(req.body?.reason || "MCDE administrative fee override").trim();
  db.prepare("UPDATE organisations SET fee_override_amount = ?, fee_override_reason = ? WHERE id = ?").run(amount, reason, orgId);
  logAudit(req.user!.id, "admin.fee_override", req, { org_id: orgId, amount, reason });
  res.json({ updated: true, org_id: orgId, fee_override_amount: amount, fee_override_reason: reason });
});

app.post("/api/admin/orgs/:id/reset-payment-access", requireAdmin, (req: AuthedRequest, res) => {
  const orgId = Number(req.params.id);
  if (!Number.isSafeInteger(orgId) || orgId <= 0) {
    res.status(400).json({ error: "A valid organisation ID is required." });
    return;
  }

  const org = db.prepare("SELECT id, name FROM organisations WHERE id = ?").get(orgId) as
    | { id: number; name: string }
    | undefined;
  if (!org) {
    res.status(404).json({ error: "Organisation not found." });
    return;
  }

  const reason = String(req.body?.reason || "").trim();
  if (!reason || reason.length < 5 || reason.length > 500) {
    res.status(400).json({ error: "Please provide a reason between 5 and 500 characters." });
    return;
  }

  db.prepare(
    `INSERT INTO org_payment_access_revocations (org_id, revoked_by, reason, revoked_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(org_id) DO UPDATE SET
       revoked_by = excluded.revoked_by,
       reason = excluded.reason,
       revoked_at = excluded.revoked_at`
  ).run(orgId, req.user!.id, reason);

  logAudit(req.user!.id, "admin.reset_payment_access", req, {
    org_id: orgId,
    organisation_name: org.name,
    reason,
  });
  res.json({ updated: true, org_id: orgId, has_paid_access: false });
});

app.put("/api/admin/orgs/:id", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid organisation ID." });
    return;
  }

  const existing = db.prepare("SELECT * FROM organisations WHERE id = ?").get(id) as Record<string, any> | undefined;
  if (!existing) {
    res.status(404).json({ error: "Organisation not found." });
    return;
  }

  const name = String(req.body?.name ?? existing.name).trim();
  const rcNumber = String(req.body?.rc_number ?? existing.rc_number ?? "").trim();
  const sector = String(req.body?.sector ?? existing.sector ?? "").trim();
  const website = String(req.body?.website ?? existing.website ?? "").trim();
  const staff = Number(req.body?.number_of_staff ?? existing.number_of_staff);
  const subjects = Number(req.body?.number_of_data_subjects ?? existing.number_of_data_subjects);

  if (!name || name.length > 200 || !Number.isSafeInteger(staff) || staff < 1 ||
      !Number.isSafeInteger(subjects) || subjects < 0 ||
      rcNumber.length > 100 || sector.length > 150 || website.length > 500) {
    res.status(400).json({ error: "Please provide valid organisation details." });
    return;
  }

  db.prepare(
    `UPDATE organisations
     SET name = ?, rc_number = ?, sector = ?, website = ?,
         number_of_staff = ?, number_of_data_subjects = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(name, rcNumber, sector, website, staff, subjects, id);

  logAudit(req.user!.id, "admin.update_organisation", req, {
    org_id: id,
    previous_name: existing.name,
    new_name: name,
  });

  res.json({ updated: true, id, name, rc_number: rcNumber, sector, website,
    number_of_staff: staff, number_of_data_subjects: subjects });
});

app.put("/api/admin/orgs/:id/status", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const active = req.body?.is_active;

  if (!Number.isSafeInteger(id) || id <= 0 || typeof active !== "boolean") {
    res.status(400).json({ error: "A valid organisation ID and activation status are required." });
    return;
  }

  const org = db.prepare("SELECT id, name, is_active FROM organisations WHERE id = ?").get(id) as
    | { id: number; name: string; is_active: number }
    | undefined;

  if (!org) {
    res.status(404).json({ error: "Organisation not found." });
    return;
  }

  if (Boolean(org.is_active) === active) {
    res.json({ updated: false, id, is_active: active });
    return;
  }

  const reason = String(req.body?.reason || "").trim();
  if (reason.length < 5 || reason.length > 500) {
    res.status(400).json({ error: "Please provide an administrative reason between 5 and 500 characters." });
    return;
  }

  db.prepare("UPDATE organisations SET is_active = ?, updated_at = datetime('now') WHERE id = ?")
    .run(active ? 1 : 0, id);

  logAudit(req.user!.id, active ? "admin.activate_organisation" : "admin.deactivate_organisation", req, {
    org_id: id, organisation_name: org.name, reason,
  });

  res.json({ updated: true, id, is_active: active });
});
app.get("/api/admin/users", requireAdmin, (_req, res) => {
  const users = db.prepare(
    `SELECT u.id, u.email, u.role, u.org_id, u.is_active, u.last_login, u.created_at,
            o.name AS org_name
     FROM users u
     LEFT JOIN organisations o ON o.id = u.org_id
     ORDER BY u.created_at DESC`
  ).all();

  res.json(users);
});

app.put("/api/admin/users/:id", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid user ID." });
    return;
  }

  const existing = db.prepare("SELECT id, email, role, org_id, is_active FROM users WHERE id = ?").get(id) as
    | { id: number; email: string; role: string; org_id: number | null; is_active: number }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: "User not found." });
    return;
  }

  const email = String(req.body?.email ?? existing.email).trim().toLowerCase();
  const role = String(req.body?.role ?? existing.role);
  const orgIdRaw = req.body?.org_id === undefined ? existing.org_id : req.body.org_id;
  const orgId = orgIdRaw === null || orgIdRaw === "" ? null : Number(orgIdRaw);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      !["org_user", "super_admin"].includes(role) ||
      (orgId !== null && (!Number.isSafeInteger(orgId) || orgId <= 0))) {
    res.status(400).json({ error: "Please provide a valid email, role and organisation." });
    return;
  }

  if (role === "org_user" && !orgId) {
    res.status(400).json({ error: "An organisation user must be assigned to an organisation." });
    return;
  }

  if (orgId !== null && !db.prepare("SELECT id FROM organisations WHERE id = ?").get(orgId)) {
    res.status(400).json({ error: "The selected organisation does not exist." });
    return;
  }

  const duplicate = db.prepare("SELECT id FROM users WHERE email = ? AND id <> ?").get(email, id);
  if (duplicate) {
    res.status(409).json({ error: "That email address is already assigned to another account." });
    return;
  }

  if (id === req.user!.id && (role !== "super_admin" || !existing.is_active)) {
    res.status(400).json({ error: "You cannot demote or deactivate your own Super Admin account." });
    return;
  }

  if (existing.role === "super_admin" && existing.is_active &&
      (role !== "super_admin" || !existing.is_active)) {
    const count = db.prepare(
      "SELECT COUNT(*) AS total FROM users WHERE role = 'super_admin' AND is_active = 1"
    ).get() as { total: number };

    if (count.total <= 1) {
      res.status(400).json({ error: "The last active Super Admin account cannot be demoted or deactivated." });
      return;
    }
  }

  db.prepare("UPDATE users SET email = ?, role = ?, org_id = ? WHERE id = ?")
    .run(email, role, orgId, id);

  logAudit(req.user!.id, "admin.update_user", req, {
    target_user_id: id,
    previous_email: existing.email,
    email,
    previous_role: existing.role,
    role,
    org_id: orgId,
  });

  res.json({ updated: true, id, email, role, org_id: orgId });
});

app.put("/api/admin/users/:id/status", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const active = req.body?.is_active;

  if (!Number.isSafeInteger(id) || id <= 0 || typeof active !== "boolean") {
    res.status(400).json({ error: "A valid user ID and activation status are required." });
    return;
  }

  const user = db.prepare("SELECT id, email, role, is_active FROM users WHERE id = ?").get(id) as
    | { id: number; email: string; role: string; is_active: number }
    | undefined;

  if (!user) {
    res.status(404).json({ error: "User not found." });
    return;
  }

  if (id === req.user!.id && !active) {
    res.status(400).json({ error: "You cannot deactivate your own account." });
    return;
  }

  if (user.role === "super_admin" && user.is_active && !active) {
    const count = db.prepare(
      "SELECT COUNT(*) AS total FROM users WHERE role = 'super_admin' AND is_active = 1"
    ).get() as { total: number };

    if (count.total <= 1) {
      res.status(400).json({ error: "The last active Super Admin account cannot be deactivated." });
      return;
    }
  }

  const reason = String(req.body?.reason || "").trim();
  if (reason.length < 5 || reason.length > 500) {
    res.status(400).json({ error: "Please provide an administrative reason between 5 and 500 characters." });
    return;
  }

  db.prepare("UPDATE users SET is_active = ? WHERE id = ?").run(active ? 1 : 0, id);

  logAudit(req.user!.id, active ? "admin.activate_user" : "admin.deactivate_user", req, {
    target_user_id: id, email: user.email, reason,
  });

  res.json({ updated: true, id, is_active: active });
});
app.get("/api/admin/source-docs", requireAdmin, (_req, res) => {
  const docs = db
    .prepare(
      `SELECT sd.*, (SELECT COUNT(*) FROM document_chunks dc WHERE dc.source_document_id = sd.id) as chunk_count
       FROM source_documents sd ORDER BY sd.created_at DESC`
    )
    .all();
  res.json(docs);
});

app.post("/api/admin/source-docs", requireAdmin, uploadDocs.single("file"), async (req: AuthedRequest, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: "Source document PDF or DOCX required." });
    return;
  }
  const cleanName = path.basename(file.originalname || "doc.pdf");
  const ext = cleanName.split(".").pop()?.toLowerCase() || "";
  if (ext !== "pdf" && ext !== "docx") {
    res.status(400).json({ error: "Only PDF and DOCX source documents permitted." });
    return;
  }
  const magic = validateMagicBytes(file.buffer, ext);
  if (!magic.ok) {
    res.status(400).json({ error: magic.error });
    return;
  }

  try {
    let rawText = "";
    if (ext === "docx") {
      rawText = (await mammoth.extractRawText({ buffer: file.buffer })).value;
    } else {
      rawText = await extractTextFromPdfBuffer(file.buffer);
      if (rawText.length < 60 && process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY") {
        rawText = await extractTextWithGeminiPdf(file.buffer);
      }
    }
    if (!rawText.trim()) {
      res.status(400).json({ error: "Could not extract readable text from this document. Ensure it is a valid text-based PDF or DOCX." });
      return;
    }
    const title = String(req.body?.title || cleanName).trim();
    const docType = String(req.body?.doc_type || "GUIDELINE");
    const version = String(req.body?.version || "1.0");
    const publicId = `copilot/source_docs/${crypto.randomUUID()}`;
    const cloudUrl = `https://res.cloudinary.com/edo-mcde/raw/upload/${publicId}.${ext}`;

    const ins = db
      .prepare("INSERT INTO source_documents (title, doc_type, cloudinary_url, public_id, version, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)")
      .run(title, docType, cloudUrl, publicId, version, req.user!.id);
    const docId = Number(ins.lastInsertRowid);

        // Enhanced chunker â€” mirrors Flask's app/services/rag.py logic
    // Handles: PART I/IV, Section 24, Article 5, Chapter 2, numbered headings, §
    const headingRegex = /^[ \t]*(?:(?:PART|Part)\s+(?:[IVXLCDM]+|\d+)|(?:SECTION|Section|§)\s+\d+[A-Za-z]?|(?:ARTICLE|Article)\s+(?:\d+|[IVXLCDM]+)|(?:CHAPTER|Chapter)\s+\d+|\d{1,3}\.\s+[A-Z][a-z])/m;
    
    let segments: string[] = [];
    const headingMatches: { index: number, ref: string }[] = [];
    const lines = rawText.split('\n');
    let lineOffset = 0;
    for (const line of lines) {
      const m = line.match(headingRegex);
      if (m) headingMatches.push({ index: lineOffset, ref: m[0].trim() });
      lineOffset += line.length + 1;
    }
    
    if (headingMatches.length >= 3) {
      for (let i = 0; i < headingMatches.length; i++) {
        const start = headingMatches[i].index;
        const end = i + 1 < headingMatches.length ? headingMatches[i + 1].index : rawText.length;
        const body = rawText.slice(start, end).trim();
        if (body.length > 20) segments.push(body);
      }
    } else {
      // Paragraph fallback â€” split on blank lines, accumulate to 1500 chars
      const paragraphs = rawText.split(/\n\s*\n/).filter((p) => p.trim().length > 0);
      let buffer: string[] = [];
      let bufLen = 0;
      for (const p of paragraphs) {
        if (bufLen + p.length > 1500 && buffer.length > 0) {
          segments.push(buffer.join('\n\n'));
          buffer = [];
          bufLen = 0;
        }
        buffer.push(p);
        bufLen += p.length + 2;
      }
      if (buffer.length > 0) segments.push(buffer.join('\n\n'));
    }
    segments = segments.filter((s) => s.trim().length > 20);
    const insertChunk = db.prepare("INSERT INTO document_chunks (source_document_id, section_ref, content) VALUES (?, ?, ?)");
    let count = 0;
    for (const seg of segments.slice(0, 200)) {
      const m = seg.match(/^[ \t]*((?:(?:PART|Part)\s+(?:[IVXLCDM]+|\d+)|(?:SECTION|Section|§)\s+\d+[A-Za-z]?|(?:ARTICLE|Article)\s+(?:\d+|[IVXLCDM]+)|(?:CHAPTER|Chapter)\s+\d+|\d{1,3}\.\s+[A-Z][a-z])[^\n]*)/m);
      const ref = m ? m[1].slice(0, 100) : `${title} Clause ${count + 1}`;
      insertChunk.run(docId, ref, seg.trim().slice(0, 1500));
      count++;
    }
    if (count === 0 && rawText.trim()) {
      insertChunk.run(docId, `${title} General`, rawText.trim().slice(0, 1500));
      count = 1;
    }
    logAudit(req.user!.id, "admin.upload_source_doc", req, { doc_id: docId, chunks: count });
    res.status(201).json({ id: docId, title, chunk_count: count });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to index source document." });
  }
});

app.patch("/api/admin/source-docs/:id/status", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const isActive = req.body?.is_active;

  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid source document ID." });
    return;
  }

  if (typeof isActive !== "boolean") {
    res.status(400).json({ error: "is_active must be a boolean." });
    return;
  }

  const doc = db.prepare(
    "SELECT id, title FROM source_documents WHERE id = ?"
  ).get(id) as { id: number; title: string } | undefined;

  if (!doc) {
    res.status(404).json({ error: "Source document not found." });
    return;
  }

  db.prepare(
    "UPDATE source_documents SET is_active = ? WHERE id = ?"
  ).run(isActive ? 1 : 0, id);

  logAudit(
    req.user!.id,
    isActive ? "admin.activate_source_doc" : "admin.deactivate_source_doc",
    req,
    { doc_id: id, title: doc.title }
  );

  res.json({ updated: true, is_active: isActive });
});

app.delete("/api/admin/source-docs/:id", requireAdmin, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid source document ID." });
    return;
  }

  const doc = db.prepare(
    `SELECT sd.id, sd.title,
       (SELECT COUNT(*) FROM document_chunks dc WHERE dc.source_document_id = sd.id) AS chunk_count
     FROM source_documents sd
     WHERE sd.id = ?`
  ).get(id) as { id: number; title: string; chunk_count: number } | undefined;

  if (!doc) {
    res.status(404).json({ error: "Source document not found." });
    return;
  }

  db.prepare("DELETE FROM source_documents WHERE id = ?").run(id);

  logAudit(req.user!.id, "admin.delete_source_doc", req, {
    doc_id: id,
    title: doc.title,
    deleted_chunks: doc.chunk_count
  });

  res.json({ deleted: true, deleted_chunks: doc.chunk_count });
});

app.get("/api/admin/audit-logs", requireAdmin, (_req, res) => {
  const logs = db
    .prepare(
      `SELECT al.*, u.email as user_email
       FROM audit_logs al
       LEFT JOIN users u ON al.user_id = u.id
       ORDER BY al.id DESC LIMIT 120`
    )
    .all();
  res.json(logs);
});

app.get("/api/admin/settings", requireAdmin, (_req, res) => {
  res.json({
    enable_mock_payment: getPaymentMode() === "mock",
    enable_vat: ((db.prepare("SELECT value FROM app_settings WHERE key = 'enable_vat'").get() as { value: string } | undefined)?.value ?? "true") === "true",
  });
});

app.put("/api/admin/settings", requireAdmin, (req: AuthedRequest, res) => {
  if (typeof req.body?.enable_mock_payment === "boolean") {
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('enable_mock_payment', ?)").run(
      req.body.enable_mock_payment ? "true" : "false"
    );
  }
  if (typeof req.body?.enable_vat === "boolean") {
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('enable_vat', ?)").run(
      req.body.enable_vat ? "true" : "false"
    );
  }
  logAudit(req.user!.id, "admin.update_settings", req, req.body);
  res.json({ enable_mock_payment: getPaymentMode() === "mock" });
});

app.get("/api/admin/security-check", requireAdmin, (_req, res) => {
  let dbOk = false;
  try {
    db.prepare("SELECT 1").get();
    dbOk = true;
  } catch {
    dbOk = false;
  }
  res.json({
    database_connected: dbOk,
    gemini_configured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY"),
    jwt_configured: Boolean(process.env.JWT_SECRET_KEY && process.env.JWT_SECRET_KEY.length >= 32),
    encryption_configured: Boolean(process.env.FERNET_ENCRYPTION_KEY && process.env.FERNET_ENCRYPTION_KEY.length >= 32),
    cloudinary_configured: Boolean(process.env.CLOUDINARY_URL),
    paystack_configured: Boolean(process.env.PAYSTACK_SECRET_KEY),
    payment_mode: getPaymentMode(),
    rate_limiter_active: true,
    security_headers_active: true,
    pii_redaction_active: true,
  });
});

// Multer & API JSON error handler
app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.path.startsWith("/api")) {
    const msg = err instanceof Error ? err.message : "Request failed.";
    res.status(400).json({ error: msg });
    return;
  }
  next(err);
});

// --- VITE DEV / PROD STATIC MOUNT ---
async function start() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Edo State Data Protection Compliance Co-Pilot running on http://0.0.0.0:${PORT}`);
  });
}

start();
