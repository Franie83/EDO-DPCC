import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";

const dataDir = path.resolve(process.cwd(), "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const db = new DatabaseSync(path.join(dataDir, "copilot.db"));
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS organisations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      rc_number TEXT,
      sector TEXT,
      website TEXT,
      profile_json TEXT NOT NULL DEFAULT '{}',
      number_of_staff INTEGER NOT NULL DEFAULT 1,
      number_of_data_subjects INTEGER NOT NULL DEFAULT 0,
      logo_url TEXT,
      dpo_contact_encrypted TEXT,
      fee_override_amount INTEGER,
      fee_override_reason TEXT,
      erasure_requested_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'org_user',
      org_id INTEGER REFERENCES organisations(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      last_login TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS source_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      cloudinary_url TEXT NOT NULL,
      public_id TEXT NOT NULL,
      version TEXT NOT NULL DEFAULT '1.0',
      uploaded_by INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS document_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_document_id INTEGER NOT NULL REFERENCES source_documents(id) ON DELETE CASCADE,
      section_ref TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS policies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      policy_type TEXT NOT NULL,
      title TEXT NOT NULL,
      content_html TEXT NOT NULL,
      citations_json TEXT NOT NULL DEFAULT '[]',
      version INTEGER NOT NULL DEFAULT 1,
      cloudinary_pdf_url TEXT,
      cloudinary_docx_url TEXT,
      status TEXT NOT NULL DEFAULT 'final',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS assessments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      document_name TEXT NOT NULL,
      policy_type TEXT NOT NULL,
      source_file_url TEXT,
      extracted_text TEXT,
      overall_score INTEGER NOT NULL DEFAULT 0,
      grade TEXT NOT NULL,
      domain_scores_json TEXT NOT NULL DEFAULT '{}',
      gaps_json TEXT NOT NULL DEFAULT '[]',
      clause_comparisons_json TEXT NOT NULL DEFAULT '[]',
      remediation_json TEXT NOT NULL DEFAULT '{}',
      report_pdf_url TEXT,
      fixed_policy_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      seo_title TEXT,
      meta_description TEXT,
      og_image_url TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      scheduled_at TEXT,
      show_in_menu INTEGER NOT NULL DEFAULT 1,
      menu_order INTEGER NOT NULL DEFAULT 0,
      blocks_json TEXT NOT NULL DEFAULT '[]',
      published_blocks_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS page_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      page_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      blocks_json TEXT NOT NULL,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      secure_url TEXT NOT NULL,
      public_id TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fee_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      base_price INTEGER NOT NULL DEFAULT 50000,
      pricing_type TEXT NOT NULL DEFAULT 'staff_based',
      is_active INTEGER NOT NULL DEFAULT 1,
      applies_to TEXT NOT NULL DEFAULT 'Both',
      created_by INTEGER
    );

    CREATE TABLE IF NOT EXISTS fee_tiers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fee_item_id INTEGER NOT NULL REFERENCES fee_items(id) ON DELETE CASCADE,
      min_staff INTEGER NOT NULL,
      max_staff INTEGER,
      price INTEGER NOT NULL,
      label TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      fee_item_id INTEGER REFERENCES fee_items(id) ON DELETE SET NULL,
      staff_count_snapshot INTEGER NOT NULL,
      tier_snapshot TEXT NOT NULL,
      amount INTEGER NOT NULL,
      vat INTEGER NOT NULL DEFAULT 0,
      total_amount INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'NGN',
      payment_provider TEXT NOT NULL DEFAULT 'mock',
      reference TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      paid_at TEXT,
      paystack_access_code TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS org_payment_access_revocations (
      org_id INTEGER PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
      revoked_by INTEGER,
      reason TEXT NOT NULL,
      revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      action TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      timestamp TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  // Milestone 2: Policy Reassessments (separate from seedInitialData)
  db.exec(`
    CREATE TABLE IF NOT EXISTS policy_reassessments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      original_assessment_id INTEGER NOT NULL,
      remediated_policy_id INTEGER NOT NULL,
      original_score INTEGER NOT NULL,
      new_score INTEGER NOT NULL,
      score_improvement INTEGER NOT NULL,
      resolved_gaps_json TEXT NOT NULL,
      outstanding_gaps_json TEXT NOT NULL,
      missing_org_info_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Milestone 7B: organisation activation state.
  // Existing organisations remain active when this migration first runs.
  const organisationColumns = db.prepare("PRAGMA table_info(organisations)").all() as Array<{ name: string }>;
  if (!organisationColumns.some((column) => column.name === "is_active")) {
    db.exec("ALTER TABLE organisations ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1");
  }

  // Milestone 7C: preserve assessments when Super Admin archives them.
  const assessmentColumns = db.prepare("PRAGMA table_info(assessments)").all() as Array<{ name: string }>;
  if (!assessmentColumns.some((column) => column.name === "deleted_at")) {
    db.exec("ALTER TABLE assessments ADD COLUMN deleted_at TEXT");
  }

  // Milestone 7C: archive media while retaining assets used by revisions.
  const mediaColumns = db.prepare("PRAGMA table_info(media)").all() as Array<{ name: string }>;
  if (!mediaColumns.some((column) => column.name === "is_active")) {
    db.exec("ALTER TABLE media ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1");
  }

  // Milestone 7C: archive pages without deleting their revision history.
  const pageColumns = db.prepare("PRAGMA table_info(pages)").all() as Array<{ name: string }>;
  if (!pageColumns.some((column) => column.name === "deleted_at")) {
    db.exec("ALTER TABLE pages ADD COLUMN deleted_at TEXT");
  }

  // Milestone 8B.4: auditable Paystack refund attempts.
  db.exec(`
    CREATE TABLE IF NOT EXISTS payment_refunds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      reference TEXT NOT NULL UNIQUE,
      provider_refund_id TEXT,
      amount INTEGER NOT NULL,
      currency TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'initiating',
      provider_status TEXT,
      failure_reason TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      processed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_payment_refunds_payment_id
      ON payment_refunds(payment_id);

    CREATE INDEX IF NOT EXISTS idx_payment_refunds_status
      ON payment_refunds(status);
  `);
  seedInitialData();
  migrateCleanup();
}

function migrateCleanup() {
  // Ensure /for-mdas page is removed if already seeded
  db.prepare("DELETE FROM pages WHERE slug = '/for-mdas'").run();

  // Remove MDA card and hardcoded fee copy from existing home/msme/faq pages if present
  const home = db.prepare("SELECT id, blocks_json, published_blocks_json FROM pages WHERE slug = '/'").get() as
    | { id: number; blocks_json: string; published_blocks_json: string }
    | undefined;
  if (home) {
    const cleanHome = (raw: string) => {
      try {
        const blocks = JSON.parse(raw || "[]") as Array<{ id: string; type: string; props: Record<string, any> }>;
        return JSON.stringify(
          blocks.map((b) => {
            if (b.type === "three_col_features" && Array.isArray(b.props?.items)) {
              return {
                ...b,
                props: {
                  ...b.props,
                  items: b.props.items.map((it: Record<string, any>) =>
                    it.link === "/page/for-mdas"
                      ? {
                          title: "Enterprise & Digital Platforms",
                          desc: "Structured NDPA Section 29 processor agreements, DPIA checklists, and 72-hour breach workflows.",
                          link: "/page/pricing",
                          imageUrl: "/src/assets/images/edo_mda_governance_1796745600838.jpg",
                        }
                      : it.link === "/page/for-msmes"
                      ? {
                          ...it,
                          desc: "Tailored staff-based compliance pricing with ready-to-publish NDPA Section 25 privacy notices.",
                        }
                      : it
                  ),
                },
              };
            }
            return b;
          })
        );
      } catch {
        return raw;
      }
    };
    db.prepare("UPDATE pages SET blocks_json = ?, published_blocks_json = ? WHERE id = ?").run(
      cleanHome(home.blocks_json),
      cleanHome(home.published_blocks_json),
      home.id
    );
  }
}

function seedInitialData() {
  const userCount = db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number };
  if (userCount.c > 0) return;

  db.prepare("INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)").run(
    "enable_mock_payment",
    (process.env.PAYMENT_MODE || "mock") === "mock" ? "true" : "false"
  );

    // Milestone 2: policy_reassessments now created in initDatabase()
  db.prepare("INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)").run("enable_vat", "true");

  // Seed Organisations
  const org1 = db
    .prepare(
      `INSERT INTO organisations (name, rc_number, sector, website, profile_json, number_of_staff, number_of_data_subjects)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      "Benin Digital Ventures Ltd",
      "RC-1849201",
      "Fintech & Digital Services",
      "https://benindigital.ng",
      JSON.stringify({
        address: "14 Sapele Road, Benin City, Edo State",
        contact_name: "Osagie Ighodaro",
        contact_email: "dpo@benintech.ng",
        contact_phone: "+2348030001122",
        controller_type: "Both",
        data_collected: ["Name", "Email", "Phone", "BVN", "NIN", "Financial", "Location"],
        purpose: "Customer onboarding, KYC verification, wallet settlements, and NDPA regulatory reporting",
        storage_location: "Nigeria & EU Cloud",
        third_parties: "Paystack, NIBSS, AWS Europe (Ireland)",
        cross_border: true,
        dpo_name: "Osagie Ighodaro",
        dpo_email: "dpo@benintech.ng",
        dpo_phone: "+2348030001122",
      }),
      35,
      42000
    );

  const org2 = db
    .prepare(
      `INSERT INTO organisations (name, rc_number, sector, website, profile_json, number_of_staff, number_of_data_subjects)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      "Edo Heritage Agro-Processing Ltd",
      "RC-2190441",
      "Agriculture & Supply Chain",
      "https://edoheritageagro.ng",
      JSON.stringify({
        address: "Plot 8 Iguobazuwa Industrial Corridor, Edo State",
        contact_name: "Ehi Obaseki",
        contact_email: "compliance@edoheritageagro.ng",
        controller_type: "Controller",
        data_collected: ["Name", "Email", "Phone", "Location", "Financial"],
        purpose: "Farmer cooperative payouts and logistics tracking",
        storage_location: "Nigeria",
        third_parties: "Local commercial banks",
        cross_border: false,
        dpo_name: "Ehi Obaseki",
        dpo_email: "compliance@edoheritageagro.ng",
      }),
      120,
      15500
    );

  // Seed Users (12-round bcrypt)
  const adminHash = bcrypt.hashSync("EdoAdmin!2026", 12);
  const dpoHash = bcrypt.hashSync("BeninDpo!2026", 12);
  const org2Hash = bcrypt.hashSync("AgroDpo!2026", 12);

  db.prepare("INSERT INTO users (email, password_hash, role, org_id) VALUES (?, ?, ?, ?)").run(
    "admin@edodida.edo.gov.ng",
    adminHash,
    "super_admin",
    null
  );
  db.prepare("INSERT INTO users (email, password_hash, role, org_id) VALUES (?, ?, ?, ?)").run(
    "dpo@benintech.ng",
    dpoHash,
    "org_user",
    Number(org1.lastInsertRowid)
  );
  db.prepare("INSERT INTO users (email, password_hash, role, org_id) VALUES (?, ?, ?, ?)").run(
    "compliance@edoheritageagro.ng",
    org2Hash,
    "org_user",
    Number(org2.lastInsertRowid)
  );

  // Seed Ground Truth Knowledge Base
  const ndpaDoc = db
    .prepare(
      `INSERT INTO source_documents (title, doc_type, cloudinary_url, public_id, version, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      "Nigeria Data Protection Act (NDPA) 2023",
      "NDPA_2023",
      "https://res.cloudinary.com/edo-mcde/raw/upload/copilot/source_docs/ndpa_2023.pdf",
      "copilot/source_docs/ndpa_2023",
      "2023.1",
      1
    );

  const gaidDoc = db
    .prepare(
      `INSERT INTO source_documents (title, doc_type, cloudinary_url, public_id, version, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      "NDPC General Application and Implementation Directive (GAID) 2025",
      "NDPC_GAID",
      "https://res.cloudinary.com/edo-mcde/raw/upload/copilot/source_docs/ndpc_gaid.pdf",
      "copilot/source_docs/ndpc_gaid",
      "2025.1",
      1
    );

  const ndpaId = Number(ndpaDoc.lastInsertRowid);
  const gaidId = Number(gaidDoc.lastInsertRowid);

  const chunks: Array<[number, string, string]> = [
    [ndpaId, "NDPA Section 24(1)-(3)", "Personal data must be processed fairly, lawfully, transparently; collected for specified, explicit, and legitimate purposes; adequate, relevant, and limited to what is necessary (data minimisation); accurate; kept no longer than necessary; and protected against unauthorised processing or loss."],
    [ndpaId, "NDPA Section 25(1)-(2)", "Lawful bases for processing include consent, contract performance, legal obligation, vital interests, public interest, and legitimate interests. Consent must be freely given, specific, informed, and unambiguous, with right to withdraw at any time."],
    [ndpaId, "NDPA Section 27", "Before collecting personal data directly, the controller must inform the data subject of controller identity, DPO contact details, purposes and legal basis, recipients, retention period, data subject rights, and right to lodge a complaint with the NDPC."],
    [ndpaId, "NDPA Section 28-29", "Data controllers must implement appropriate technical and organisational security measures and execute written Data Processing Agreements with processors imposing confidentiality and security obligations."],
    [ndpaId, "NDPA Section 31", "Processing personal data of a child or person lacking legal capacity requires verifiable consent of a parent or legal guardian, with age-verification controls."],
    [ndpaId, "NDPA Section 32", "Data Protection Officers (DPOs) must be designated by controllers/processors of major importance, with independent reporting to senior management and published contact details."],
    [ndpaId, "NDPA Section 34-38", "Data subjects hold rights to confirmation, access, rectification, erasure, restriction, data portability, objection to direct marketing or automated decision-making, and response within 30 days."],
    [ndpaId, "NDPA Section 40", "Personal data breaches likely to result in risk to rights and freedoms must be notified to the NDPC within 72 hours of becoming aware, and affected data subjects must be notified without undue delay where high risk exists."],
    [ndpaId, "NDPA Section 41-43", "Cross-border transfer of personal data outside Nigeria is permitted only where the recipient country ensures an adequate level of protection, or subject to Standard Contractual Clauses (SCCs), Binding Corporate Rules (BCRs), or explicit informed consent."],
    [gaidId, "NDPC GAID Article 12-15 (DPIA)", "Data Protection Impact Assessments (DPIAs) are mandatory prior to high-risk processing including large-scale profiling, biometric/NIN/BVN aggregation, systematic monitoring, or children's data."],
    [gaidId, "NDPC GAID Article 18-22 (Audit & CAR)", "Organisations of major importance must file annual Compliance Audit Returns (CAR) with the NDPC and maintain a Records of Processing Activities (ROPA) register."],
    [gaidId, "NDPC GAID Article 27 (DSAR SOP)", "Organisations must maintain a documented Data Subject Access Request Standard Operating Procedure guaranteeing identity verification and resolution within 30 calendar days."],
  ];

  const insertChunk = db.prepare("INSERT INTO document_chunks (source_document_id, section_ref, content) VALUES (?, ?, ?)");
  for (const [docId, ref, content] of chunks) {
    insertChunk.run(docId, ref, content);
  }

  // Seed Fee Items & 6 Staff Tiers
  const tiers = [
    [1, 10, 50000, "1 - 10 staff"],
    [11, 50, 100000, "11 - 50 staff"],
    [51, 200, 250000, "51 - 200 staff"],
    [201, 500, 500000, "201 - 500 staff"],
    [501, 1000, 1000000, "501 - 1000 staff"],
    [1001, null, 1500000, "1000+ staff"],
  ] as const;

  const fi1 = db
    .prepare("INSERT INTO fee_items (name, description, base_price, pricing_type, is_active, applies_to, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(
      "Full Compliance Pack",
      "Complete NDPA 2023 & NDPC GAID onboarding: External Privacy Policy, Internal Data Protection Policy, and Clause-by-Clause Gap Assessment.",
      50000,
      "staff_based",
      1,
      "Both",
      1
    );
  const fi2 = db
    .prepare("INSERT INTO fee_items (name, description, base_price, pricing_type, is_active, applies_to, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(
      "NDPA Compliance Assessment",
      "Upload existing privacy or internal policies for automated clause-by-clause NDPA 2023 & GAID scoring, gap table, and remediation roadmap.",
      50000,
      "staff_based",
      1,
      "Assessment",
      1
    );
  db.prepare("INSERT INTO fee_items (name, description, base_price, pricing_type, is_active, applies_to, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    "External Privacy Policy Generation",
    "Customised public-facing NDPA Section 25 & 27 privacy policy with PDF and DOCX export.",
    50000,
    "fixed",
    1,
    "Policy Generation",
    1
  );

  const insertTier = db.prepare("INSERT INTO fee_tiers (fee_item_id, min_staff, max_staff, price, label) VALUES (?, ?, ?, ?, ?)");
  for (const fiId of [Number(fi1.lastInsertRowid), Number(fi2.lastInsertRowid)]) {
    for (const [minS, maxS, price, label] of tiers) {
      insertTier.run(fiId, minS, maxS, price, label);
    }
  }

  // Seed Mock Payment for Org 1
  db.prepare(
    `INSERT INTO payments (org_id, fee_item_id, staff_count_snapshot, tier_snapshot, amount, vat, total_amount, currency, payment_provider, reference, status, paid_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'NGN', 'mock', ?, 'success', datetime('now'))`
  ).run(Number(org1.lastInsertRowid), Number(fi1.lastInsertRowid), 35, "11 - 50 staff", 100000, 7500, 107500, "MOCK-SEED01");

  // Seed Initial Policy & Assessment for Org 1 so Dashboard is immediately informative
  db.prepare(
    `INSERT INTO policies (org_id, policy_type, title, content_html, citations_json, version, status)
     VALUES (?, 'external', ?, ?, ?, 1, 'final')`
  ).run(
    Number(org1.lastInsertRowid),
    "External Privacy Policy â€” Benin Digital Ventures Ltd",
    `<h2>1. Who We Are</h2><p>Benin Digital Ventures Ltd (RC-1849201), headquartered at 14 Sapele Road, Benin City, Edo State, acts as both a Data Controller and Data Processor under the Nigeria Data Protection Act (NDPA) 2023 [NDPA Section 24(1)-(3)].</p><h2>2. Data Protection Officer (DPO)</h2><p>Our designated Data Protection Officer is Osagie Ighodaro, reachable at dpo@benintech.ng or +2348030001122 [NDPA Section 32].</p><h2>3. Personal Data We Collect & Lawful Bases</h2><p>We collect Name, Email, Phone, BVN, NIN, Financial, and Location data strictly for KYC verification, wallet settlements, and regulatory reporting pursuant to contract performance and legal obligations [NDPA Section 25(1)-(2), NDPA Section 27].</p><h2>4. Cross-Border Data Transfers</h2><p>Data hosted in EU cloud infrastructure is safeguarded via NDPC-approved Standard Contractual Clauses [NDPA Section 41-43].</p><h2>5. Your Rights & NDPC Complaint Channel</h2><p>You may request access, rectification, erasure, portability, or withdraw consent within 30 days [NDPA Section 34-38], or escalate concerns to the Nigeria Data Protection Commission (NDPC).</p>`,
    JSON.stringify(["NDPA Section 24(1)-(3)", "NDPA Section 25(1)-(2)", "NDPA Section 27", "NDPA Section 32", "NDPA Section 34-38", "NDPA Section 41-43"])
  );

  db.prepare(
    `INSERT INTO assessments (org_id, document_name, policy_type, overall_score, grade, domain_scores_json, gaps_json, clause_comparisons_json, remediation_json)
     VALUES (?, ?, 'external', 76, 'Substantially Compliant', ?, ?, ?, ?)`
  ).run(
    Number(org1.lastInsertRowid),
    "Benin_Digital_Legacy_Privacy_Notice_2024.pdf",
    JSON.stringify({
      "Lawful Basis": 85,
      "Rights": 80,
      "Retention": 62,
      "Security": 88,
      "Breach": 70,
      "Third-Party": 75,
      "Cross-Border": 65,
      "DPO & Governance": 90,
      "DPIA": 68,
      "Children": 55,
      "Transparency": 84,
      "Accountability": 88,
    }),
    JSON.stringify([
      {
        control: "Retention Schedule Specificity",
        policy_says: "Data is kept for as long as necessary.",
        status: "Partial",
        risk: "High",
        ndpa_ref: "NDPA Section 24(1)(e) & Section 27",
        recommended_fix: "State explicit statutory retention timelines (e.g., 5 years post-account closure under CBN AML rules) and automated archival triggers.",
      },
      {
        control: "Children & Guardian Consent",
        policy_says: "Not addressed in uploaded policy.",
        status: "Missing",
        risk: "High",
        ndpa_ref: "NDPA Section 31",
        recommended_fix: "Add age-gating disclosure stating services are restricted to individuals aged 18+ or require verifiable parental consent.",
      },
      {
        control: "72-Hour NDPC Breach Notification",
        policy_says: "Security incidents are investigated internally.",
        status: "Partial",
        risk: "Critical",
        ndpa_ref: "NDPA Section 40",
        recommended_fix: "Commit to notifying the NDPC within 72 hours of breach awareness and notifying affected data subjects without undue delay.",
      },
    ]),
    JSON.stringify([
      {
        ndpa_requirement: "NDPA Sec 40: Notify NDPC within 72 hours of a personal data breach.",
        your_policy: "Mentions internal security incident investigation only.",
        recommendation: "Insert mandatory 72-hour NDPC reporting SLA and high-risk subject notification clause.",
      },
      {
        ndpa_requirement: "NDPA Sec 43: Specify transfer safeguards for EU cloud hosting.",
        your_policy: "States third-party cloud providers are used.",
        recommendation: "Reference NDPC adequacy / Standard Contractual Clauses for AWS Europe transfers.",
      },
    ]),
    JSON.stringify({
      fix_now_0_7_days: [
        { task: "Add 72-hour NDPC breach notification SLA clause", owner: "DPO", ndpa_ref: "NDPA Section 40" },
        { task: "Publish verifiable age-gate & guardian consent section", owner: "Legal", ndpa_ref: "NDPA Section 31" },
      ],
      fix_soon_7_30_days: [
        { task: "Document concrete retention schedule per data category", owner: "IT", ndpa_ref: "NDPA Section 24(1)(e)" },
        { task: "Execute updated SCC addendum with AWS Ireland sub-processor", owner: "Legal", ndpa_ref: "NDPA Section 43" },
      ],
      improve_30_90_days: [
        { task: "Conduct annual staff NDPA awareness training & ROPA audit", owner: "HR", ndpa_ref: "NDPC GAID Art 18" },
      ],
    })
  );

  // Seed Media Library with our generated images
  const insertMedia = db.prepare("INSERT INTO media (filename, secure_url, public_id, mime_type, size_bytes) VALUES (?, ?, ?, ?, ?)");
  insertMedia.run("hero_edo_digital_gov.jpg", "/src/assets/images/hero_edo_digital_gov_1796745599517.jpg", "copilot/media/hero_edo_digital_gov", "image/jpeg", 420000);
  insertMedia.run("edo_compliance_workspace.jpg", "/src/assets/images/edo_compliance_workspace_1796745599816.jpg", "copilot/media/edo_compliance_workspace", "image/jpeg", 310000);
  insertMedia.run("edo_msme_digital.jpg", "/src/assets/images/edo_msme_digital_1796745599428.jpg", "copilot/media/edo_msme_digital", "image/jpeg", 350000);
  insertMedia.run("edo_mda_governance.jpg", "/src/assets/images/edo_mda_governance_1796745600838.jpg", "copilot/media/edo_mda_governance", "image/jpeg", 380000);

  // Seed 5 Public Pages (Edo Templates)
  const homeBlocks = [
    {
      id: "blk-hero",
      type: "hero_banner",
      props: {
        eyebrow: "Edo State Ministry of Communication and Digital Economy",
        headline: "NDPA 2023 & NDPC GAID Compliance for Edo Organisations",
        subheadline: "Generate legally grounded privacy policies, audit existing governance documents clause-by-clause, and calculate transparent staff-based compliance fees in minutes.",
        ctaText: "Start Compliance Onboarding",
        ctaLink: "/login",
        secondaryText: "Calculate Staff Fee",
        secondaryLink: "/page/pricing",
        imageUrl: "/src/assets/images/hero_edo_digital_gov_1796745599517.jpg",
      },
    },
    {
      id: "blk-stats",
      type: "stats_counter",
      props: {
        title: "Statewide Compliance Momentum",
        items: [
          { label: "Onboarded Organisations", dynamicKey: "total_orgs", suffix: "" },
          { label: "Policies Generated", dynamicKey: "total_policies", suffix: "" },
          { label: "Average NDPA Score", dynamicKey: "avg_score", suffix: "%" },
        ],
      },
    },
    {
      id: "blk-steps",
      type: "how_it_works",
      props: {
        title: "Four Steps to Verified NDPA Readiness",
        steps: [
          { step: "01", title: "Profile Your Organisation", desc: "Enter your sector, data categories (BVN, NIN, health, children), cross-border flows, and staff count." },
          { step: "02", title: "Auto-Calculated Staff Fee", desc: "Your compliance fee updates automatically from MCDE-approved staff tiers with instant receipt generation." },
          { step: "03", title: "Generate Tailored Policies", desc: "Create External Privacy Policies and Internal Data Protection Policies grounded directly in NDPA 2023." },
          { step: "04", title: "Audit & One-Click Remediate", desc: "Upload existing PDF/DOCX policies for 12-domain gap scoring, remediation roadmaps, and automated fixes." },
        ],
      },
    },
    {
      id: "blk-features",
      type: "three_col_features",
      props: {
        title: "Built for Every Sector Across Edo State",
        items: [
          { title: "MSMEs & Startups", desc: "Staff-based compliance tiers with ready-to-publish NDPA Section 25 privacy notices.", link: "/page/for-msmes", imageUrl: "/src/assets/images/edo_msme_digital_1796745599428.jpg" },
          { title: "Enterprise & Digital Platforms", desc: "Strict citizen data stewardship, DPIA checklists, and 72-hour breach reporting workflows.", link: "/page/pricing", imageUrl: "/src/assets/images/edo_mda_governance_1796745600838.jpg" },
          { title: "Hospitals, Schools & Fintechs", desc: "Specialised safeguards for children's data, health records, biometrics, BVN, and NIN.", link: "/page/about-ndpa", imageUrl: "/src/assets/images/edo_compliance_workspace_1796745599816.jpg" },
        ],
      },
    },
    {
      id: "blk-cta",
      type: "cta_banner",
      props: {
        variant: "green",
        headline: "Ready to Benchmark Your Organisation Against NDPA 2023?",
        subtext: "An Initiative of Edo State Ministry of Communication and Digital Economy.",
        ctaText: "Access Compliance Portal",
        ctaLink: "/login",
      },
    },
  ];

  const insertPage = db.prepare(
    `INSERT INTO pages (slug, title, seo_title, meta_description, status, show_in_menu, menu_order, blocks_json, published_blocks_json)
     VALUES (?, ?, ?, ?, 'published', ?, ?, ?, ?)`
  );

  insertPage.run("/", "Home", "Data Protection Compliance Co-Pilot â€” Edo State MCDE", "Official NDPA 2023 compliance portal by Edo State Ministry of Communication and Digital Economy.", 1, 1, JSON.stringify(homeBlocks), JSON.stringify(homeBlocks));

  const aboutBlocks = [
    {
      id: "ab-1",
      type: "text_image",
      props: {
        eyebrow: "Regulatory Mandate",
        title: "Understanding NDPA 2023 & NDPC GAID",
        body: "Signed into law in June 2023, the Nigeria Data Protection Act (NDPA) establishes binding obligations for Data Controllers and Processors across Nigeria. Under Section 24 and Section 25, every organisation processing personal data must establish clear lawful bases, publish transparent privacy notices, appoint a Data Protection Officer where required, and report breaches to the NDPC within 72 hours.",
        imageUrl: "/src/assets/images/edo_compliance_workspace_1796745599816.jpg",
      },
    },
    {
      id: "ab-2",
      type: "compliance_score_widget",
      props: { title: "Live Edo State Compliance Benchmark", description: "Real-time aggregate performance across onboarded Edo organisations." },
    },
  ];
  insertPage.run("/about-ndpa", "About NDPA", "About NDPA 2023 â€” Edo State Compliance Co-Pilot", "Overview of Nigeria Data Protection Act 2023 and NDPC GAID requirements.", 1, 2, JSON.stringify(aboutBlocks), JSON.stringify(aboutBlocks));

  const msmeBlocks = [
    {
      id: "msme-1",
      type: "text_image",
      props: {
        eyebrow: "For Micro, Small & Medium Enterprises",
        title: "Practical Compliance Without Legal Overhead",
        body: "Edo State MSMEs automatically match into MCDE's configured staff pricing tiers, unlocking customised customer privacy notices, staff handling rules, and instant audit scorecards.",
        imageUrl: "/src/assets/images/edo_msme_digital_1796745599428.jpg",
      },
    },
    {
      id: "msme-2",
      type: "pricing_table",
      props: { title: "Transparent Staff-Based Compliance Pricing" },
    },
  ];
  insertPage.run("/for-msmes", "For MSMEs", "NDPA Compliance for MSMEs â€” Edo State MCDE", "Tailored data protection tools and pricing for Edo MSMEs.", 1, 3, JSON.stringify(msmeBlocks), JSON.stringify(msmeBlocks));

  const faqBlocks = [
    {
      id: "faq-1",
      type: "faq_accordion",
      props: {
        title: "Frequently Asked Questions",
        items: [
          { q: "Who needs to comply with NDPA 2023 in Edo State?", a: "Every business, fintech, hospital, school, or institution processing personal data of residents in Nigeria must comply with NDPA 2023." },
          { q: "How are compliance fees calculated?", a: "Staff-based fee items automatically match your organisation's reported staff count against MCDE-approved fee tiers configured in the Fee Items & Tiers schedule." },
          { q: "Are generated policies grounded in Nigerian law?", a: "Yes. Every clause is retrieved from the verified NDPA 2023 and NDPC GAID Knowledge Base managed by MCDE / EDODiDA with inline section citations." },
          { q: "What happens if our staff count changes?", a: "Updating your organisation staff count immediately recalculates your applicable fee tier for your next checkout." },
        ],
      },
    },
  ];
  insertPage.run("/faq", "FAQs", "Frequently Asked Questions â€” Edo Compliance Co-Pilot", "Answers on NDPA 2023, pricing tiers, and policy generation.", 1, 4, JSON.stringify(faqBlocks), JSON.stringify(faqBlocks));
}
