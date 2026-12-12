import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import { db } from "./db.ts";

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET_KEY;

  if (!secret || secret.length < 32) {
    throw new Error(
      "JWT_SECRET_KEY is missing or invalid. Configure a secret of at least 32 characters."
    );
  }

  return secret;
}

function getAesKey(): Buffer {
  const raw = process.env.FERNET_ENCRYPTION_KEY;

  if (!raw || raw.length < 32) {
    throw new Error(
      "FERNET_ENCRYPTION_KEY is missing or invalid. Configure a secret of at least 32 characters."
    );
  }

  // Preserve the existing derivation for compatibility with stored ciphertext.
  return crypto.createHash("sha256").update(raw).digest();
}

export function assertSecurityConfig(): void {
  getJwtSecret();
  getAesKey();
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 12);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

export function validatePasswordStrength(password: string): { ok: boolean; error?: string } {
  if (password.length < 8) return { ok: false, error: "Password must be at least 8 characters." };
  if (!/[A-Z]/.test(password)) return { ok: false, error: "Password must include an uppercase letter." };
  if (!/[a-z]/.test(password)) return { ok: false, error: "Password must include a lowercase letter." };
  if (!/\d/.test(password)) return { ok: false, error: "Password must include a number." };
  if (!/[^A-Za-z0-9]/.test(password)) return { ok: false, error: "Password must include a special symbol." };
  return { ok: true };
}

export interface JwtPayload {
  sub: number;
  role: string;
  org_id: number | null;
  type: "access" | "refresh";
}

export function signAccessToken(payload: Omit<JwtPayload, "type">): string {
  return jwt.sign({ ...payload, type: "access" }, getJwtSecret(), { expiresIn: "15m" });
}

export function signRefreshToken(payload: Omit<JwtPayload, "type">): string {
  return jwt.sign({ ...payload, type: "refresh" }, getJwtSecret(), { expiresIn: "7d" });
}

export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, getJwtSecret()) as unknown as JwtPayload;
}

export function encryptSensitive(plainText: string): string {
  if (!plainText) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSensitive(encryptedText: string): string {
  if (!encryptedText) return "";

  const parts = encryptedText.split(":");

  if (parts.length !== 3) {
    throw new Error("Invalid encrypted data format.");
  }

  const [ivHex, tagHex, encryptedHex] = parts;

  if (
    !/^[0-9a-f]+$/i.test(ivHex) ||
    ivHex.length !== 24 ||
    !/^[0-9a-f]+$/i.test(tagHex) ||
    tagHex.length !== 32 ||
    !/^(?:[0-9a-f]{2})*$/i.test(encryptedHex)
  ) {
    throw new Error("Invalid encrypted data format.");
  }

  try {
    const iv = Buffer.from(ivHex, "hex");
    const tag = Buffer.from(tagHex, "hex");
    const encrypted = Buffer.from(encryptedHex, "hex");

    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      getAesKey(),
      iv
    );

    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);

    return decrypted.toString("utf8");
  } catch {
    throw new Error(
      "Unable to decrypt sensitive data. Check encryption key configuration."
    );
  }
}

export function stripPii(text: string, preserve: string[] = []): string {
  if (!text) return text;
  // Temporarily protect preserved values with placeholders
  const placeholders: Array<[string, string]> = [];
  preserve.forEach((val, i) => {
    if (val && String(val).length > 3) {
      const placeholder = `__PRESERVE_${i}_${Date.now()}__`;
      placeholders.push([placeholder, String(val)]);
      text = text.split(String(val)).join(placeholder);
    }
  });
  // Apply PII redaction
  text = text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL_REDACTED]")
    .replace(/\b(\+?234|0)[789][01]\d{8}\b/g, "[PHONE_REDACTED]")
    .replace(/\b\d{11}\b/g, "[ID_NUMBER_REDACTED]");
  // Restore preserved values
  placeholders.forEach(([placeholder, val]) => {
    text = text.split(placeholder).join(val);
  });
  return text;
}

export function sanitizeHtml(html: string): string {
  return (html || "")
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son\w+="[^"]*"/gi, "")
    .replace(/\son\w+='[^']*'/gi, "")
    .replace(/javascript:/gi, "");
}

export function validateMagicBytes(buffer: Buffer, ext: string): { ok: boolean; error?: string } {
  if (buffer.length < 4) return { ok: false, error: "File is empty or corrupted." };
  if (buffer.subarray(0, 2).toString() === "MZ" || buffer.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) {
    return { ok: false, error: "Executable payloads are prohibited." };
  }
  if (ext === "pdf" && !buffer.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    return { ok: false, error: "Invalid PDF magic signature." };
  }
  if (ext === "docx" && !buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    return { ok: false, error: "Invalid DOCX magic signature." };
  }
  if (ext === "png" && !buffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) {
    return { ok: false, error: "Invalid PNG magic signature." };
  }
  if ((ext === "jpg" || ext === "jpeg") && !buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
    return { ok: false, error: "Invalid JPEG magic signature." };
  }
  if (ext === "webp" && buffer.subarray(0, 4).toString() !== "RIFF") {
    return { ok: false, error: "Invalid WEBP magic signature." };
  }
  return { ok: true };
}

export function logAudit(userId: number | null, action: string, req: Request, details: Record<string, unknown> = {}) {
  const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || "unknown";
  const ua = (req.headers["user-agent"] || "").slice(0, 500);
  db.prepare("INSERT INTO audit_logs (user_id, action, ip_address, user_agent, details_json) VALUES (?, ?, ?, ?, ?)").run(
    userId,
    action,
    ip,
    ua,
    JSON.stringify(details)
  );
}

export interface AuthedRequest extends Request {
  user?: { id: number; email: string; role: string; org_id: number | null };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  try {
    const token = authHeader.slice(7);
    const decoded = verifyToken(token);
    if (decoded.type !== "access") {
      res.status(401).json({ error: "Invalid access token." });
      return;
    }
    const row = db.prepare(
      `SELECT u.id, u.email, u.role, u.org_id, u.is_active,
              o.is_active AS org_is_active
       FROM users u
       LEFT JOIN organisations o ON o.id = u.org_id
       WHERE u.id = ?`
    ).get(decoded.sub) as
      | { id: number; email: string; role: string; org_id: number | null; is_active: number; org_is_active: number | null }
      | undefined;
    if (!row || !row.is_active || (row.role === "org_user" && (!row.org_id || !row.org_is_active))) {
      res.status(401).json({ error: "Account inactive or not found." });
      return;
    }
    req.user = { id: row.id, email: row.email, role: row.role, org_id: row.org_id };
    next();
  } catch {
    res.status(401).json({ error: "Session expired or invalid token." });
  }
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (req.user?.role !== "super_admin") {
      res.status(403).json({ error: "Super Admin access required." });
      return;
    }
    next();
  });
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(maxPerMin: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.path}:${(req.headers["x-forwarded-for"] as string) || req.ip || "local"}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);
    if (!existing || existing.resetAt < now) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    if (existing.count >= maxPerMin) {
      res.status(429).json({ error: "Too many requests. Please wait a minute and try again." });
      return;
    }
    existing.count += 1;
    next();
  };
}
