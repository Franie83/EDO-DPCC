import { GoogleGenAI, Type } from "@google/genai";
import { db } from "./db.ts";
import { sanitizeHtml, stripPii } from "./security.ts";

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error("GEMINI_API_KEY is not configured in Settings > Secrets.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export interface GroundTruthChunk {
  source: string;
  section_ref: string;
  content: string;
  score: number;
}

export function retrieveGroundTruth(query: string, topK = 10): GroundTruthChunk[] {
  const rows = db
    .prepare(
      `SELECT dc.section_ref, dc.content, sd.title as source
       FROM document_chunks dc
       JOIN source_documents sd ON dc.source_document_id = sd.id
       WHERE sd.is_active = 1`
    )
    .all() as Array<{ section_ref: string; content: string; source: string }>;

  const qTerms = new Set((query.toLowerCase().match(/\w+/g) || []).filter((w) => w.length > 2));
  const scored = rows.map((row) => {
    const textTerms = new Set(row.content.toLowerCase().match(/\w+/g) || []);
    let overlap = 0;
    qTerms.forEach((t) => {
      if (textTerms.has(t)) overlap += 1;
    });
    return {
      ...row,
      score: qTerms.size ? overlap / qTerms.size : 0,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

export async function extractTextWithGeminiPdf(pdfBuffer: Buffer): Promise<string> {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: "application/pdf",
            data: pdfBuffer.toString("base64"),
          },
        },
        {
          text: "Extract the full plain text of this document verbatim, preserving section headings and clause numbers.",
        },
      ],
    },
  });
  return response.text || "";
}

export async function generatePolicyWithRag(
  orgProfile: Record<string, unknown>,
  policyType: "external" | "internal"
): Promise<{ content_html: string; citations: string[] }> {
  const ai = getGeminiClient();
  const query =
    policyType === "external"
      ? "NDPA Section 24 25 27 31 34 38 40 41 43 external privacy notice lawful basis cookies children rights NDPC complaint"
      : "NDPA Section 24 28 29 32 40 GAID DPIA DSAR 30 days 72 hour breach processor contracts internal data protection policy";

  const chunks = retrieveGroundTruth(query, 12);
  const context = chunks.map((c) => `[${c.source} | ${c.section_ref}]\n${c.content}`).join("\n\n");
  const safeProfile = stripPii(
    JSON.stringify(orgProfile, null, 2),
    [
      orgProfile?.dpo_email,
      orgProfile?.dpo_phone,
      orgProfile?.contact_email,
      orgProfile?.contact_phone,
      orgProfile?.dpo_name,
      orgProfile?.contact_name,
      orgProfile?.website,
    ].filter(Boolean) as string[]
  );

  const requiredSections =
    policyType === "external"
      ? `Cover ALL mandatory sections:
1. Who We Are (customised to the organisation's exact name, RC number, sector, address, controller/processor role)
2. Data Protection Officer (DPO) Contact
3. Personal Data We Collect & Why [NDPA Sec 25 / Sec 27] (tailored to their exact selected data categories)
4. How Personal Data Is Collected
5. Lawful Bases for Processing [NDPA Sec 25(1)]
6. Data Sharing & Third-Party Disclosures
7. Cross-Border Transfers [NDPA Sec 41-43] (tailored to their storage location & cross-border status)
8. Data Retention & Disposal
9. Data Subject Rights (access, rectification, erasure, objection, portability, withdraw consent, complain to NDPC) [NDPA Sec 34-38]
10. How to Exercise Rights & 30-Day Response Timeline
11. Cookies & Tracking Technologies
12. Children's Personal Data [NDPA Sec 31]
13. Security Safeguards [NDPA Sec 24(1)(f)]
14. Data Breach Notification [NDPA Sec 40]
15. Changes to This Policy & NDPC Regulatory Contact`
      : `Cover ALL mandatory internal governance sections:
1. Purpose & Scope (customised to organisation staff size & sector)
2. Governance Roles (Board, Management, DPO, Department Heads, All Staff) [NDPA Sec 32]
3. NDPA Data Protection Principles [NDPA Sec 24]
4. Lawful Bases & Consent Management [NDPA Sec 25]
5. Data Minimisation, Accuracy, Retention & Secure Disposal
6. Employee Obligations & Confidentiality
7. DSAR Standard Operating Procedure (30-day statutory SLA) [NDPC GAID Art 27]
8. Personal Data Breach Response SOP (Detect, Contain, Assess, Notify NDPC within 72 hours) [NDPA Sec 40]
9. Data Protection Impact Assessment (DPIA) Triggers & Template Checklist [NDPC GAID Art 12-15]
10. Third-Party & Processor Mandatory Contract Clauses [NDPA Sec 29]
11. Cross-Border Transfer Checklist [NDPA Sec 41-43]
12. Staff Training, CCTV, Direct Marketing, Disciplinary Measures & Annual Audit Schedule (CAR)`;

  const prompt = `You are the Edo State Data Protection Compliance Co-Pilot legal drafting engine.
Using ONLY the Ground Truth NDPA 2023 & NDPC GAID context below and the Organisation Profile, generate a complete, publication-grade ${policyType === "external" ? "External Privacy Policy" : "Internal Data Protection Policy"}.

Requirements:
- Output clean semantic HTML using ONLY <h2>, <h3>, <p>, <ul>, <li>, <strong>, <table>, <thead>, <tbody>, <tr>, <th>, <td>. Do NOT wrap in markdown code fences.
- Personalise every section to the Organisation Profile (no generic placeholders like [Company Name]).
- Cite exact NDPA/GAID sections inline in brackets, e.g., [NDPA Sec 25(1)], [NDPA Sec 40], [NDPA Sec 43].
- Include a closing governance notice: "An Initiative of Edo State Ministry of Communication and Digital Economy â€” Powered by Edo State Government."

${requiredSections}

ORGANISATION PROFILE (redacted PII):
${safeProfile}

GROUND TRUTH KNOWLEDGE BASE:
${context}`;

  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: prompt,
  });

  const rawHtml = (response.text || "").replace(/^```html\s*/i, "").replace(/```\s*$/i, "").trim();
  const content_html = sanitizeHtml(rawHtml);
  const citations = Array.from(new Set(chunks.map((c) => c.section_ref)));
  return { content_html, citations };
}

export function computeGrade(score: number): string {
  if (score >= 90) return "Compliant";
  if (score >= 70) return "Substantially Compliant";
  if (score >= 50) return "Partially Compliant";
  if (score >= 30) return "Non-Compliant";
  return "Critically Non-Compliant";
}

export interface AssessmentOutput {
  overall_score: number;
  grade: string;
  domain_scores: Record<string, number>;
  gaps: Array<{
    control: string;
    policy_says: string;
    status: "Present" | "Partial" | "Missing" | "Wrong";
    risk: "Critical" | "High" | "Medium" | "Low";
    ndpa_ref: string;
    recommended_fix: string;
  }>;
  clause_comparisons: Array<{
    ndpa_requirement: string;
    your_policy: string;
    recommendation: string;
  }>;
  remediation: {
    fix_now_0_7_days: Array<{ task: string; owner: string; ndpa_ref: string }>;
    fix_soon_7_30_days: Array<{ task: string; owner: string; ndpa_ref: string }>;
    improve_30_90_days: Array<{ task: string; owner: string; ndpa_ref: string }>;
  };
}

export async function assessPolicyWithRag(
  orgProfile: Record<string, unknown>,
  extractedText: string,
  policyType: string
): Promise<AssessmentOutput> {
  const ai = getGeminiClient();
  const chunks = retrieveGroundTruth(`NDPA 2023 GAID controls ${policyType} assessment`, 12);
  const context = chunks.map((c) => `[${c.source} | ${c.section_ref}]\n${c.content}`).join("\n\n");
  const safeText = stripPii(extractedText.slice(0, 20000));
  const safeProfile = stripPii(
    JSON.stringify(orgProfile),
    [
      orgProfile?.dpo_email,
      orgProfile?.dpo_phone,
      orgProfile?.contact_email,
      orgProfile?.contact_phone,
    ].filter(Boolean) as string[]
  );

  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: `Assess the uploaded ${policyType} policy clause-by-clause strictly against the NDPA 2023 & NDPC GAID Ground Truth context below.
Return realistic, rigorous domain scores (0-100) for all 12 NDPA domains, specific gap findings quoting the uploaded policy text, clause comparisons, and a 3-horizon remediation roadmap.

ORGANISATION PROFILE: ${safeProfile}
GROUND TRUTH: ${context}
UPLOADED POLICY TEXT: ${safeText}`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          overall_score: { type: Type.INTEGER },
          domain_scores: {
            type: Type.OBJECT,
            properties: {
              "Lawful Basis": { type: Type.INTEGER },
              Rights: { type: Type.INTEGER },
              Retention: { type: Type.INTEGER },
              Security: { type: Type.INTEGER },
              Breach: { type: Type.INTEGER },
              "Third-Party": { type: Type.INTEGER },
              "Cross-Border": { type: Type.INTEGER },
              "DPO & Governance": { type: Type.INTEGER },
              DPIA: { type: Type.INTEGER },
              Children: { type: Type.INTEGER },
              Transparency: { type: Type.INTEGER },
              Accountability: { type: Type.INTEGER },
            },
          },
          gaps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                control: { type: Type.STRING },
                policy_says: { type: Type.STRING },
                status: { type: Type.STRING },
                risk: { type: Type.STRING },
                ndpa_ref: { type: Type.STRING },
                recommended_fix: { type: Type.STRING },
              },
            },
          },
          clause_comparisons: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                ndpa_requirement: { type: Type.STRING },
                your_policy: { type: Type.STRING },
                recommendation: { type: Type.STRING },
              },
            },
          },
          remediation: {
            type: Type.OBJECT,
            properties: {
              fix_now_0_7_days: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    task: { type: Type.STRING },
                    owner: { type: Type.STRING },
                    ndpa_ref: { type: Type.STRING },
                  },
                },
              },
              fix_soon_7_30_days: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    task: { type: Type.STRING },
                    owner: { type: Type.STRING },
                    ndpa_ref: { type: Type.STRING },
                  },
                },
              },
              improve_30_90_days: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    task: { type: Type.STRING },
                    owner: { type: Type.STRING },
                    ndpa_ref: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  const parsed = JSON.parse(response.text || "{}") as AssessmentOutput;
  const overall_score = Math.max(0, Math.min(100, Number(parsed.overall_score || 0)));
  return {
    ...parsed,
    overall_score,
    grade: computeGrade(overall_score),
  };
}

export async function applyAssessmentFixesWithRag(
  orgProfile: Record<string, unknown>,
  extractedText: string,
  gaps: unknown[],
  policyType: string
): Promise<string> {
  const ai = getGeminiClient();
  const chunks = retrieveGroundTruth("NDPA 2023 GAID mandatory clauses", 10);
  const context = chunks.map((c) => `[${c.section_ref}] ${c.content}`).join("\n\n");

  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: `Rewrite the uploaded ${policyType} policy into clean semantic HTML (<h2>, <h3>, <p>, <ul>, <li>) closing EVERY identified NDPA 2023 / NDPC GAID gap below, tailored to the organisation profile. Include inline [NDPA Sec ...] citations and Edo State MCDE footer attribution.

ORGANISATION: ${stripPii(JSON.stringify(orgProfile))}
GAPS TO REMEDIATE: ${JSON.stringify(gaps)}
GROUND TRUTH: ${context}
ORIGINAL POLICY: ${stripPii(extractedText.slice(0, 15000))}`,
  });

  const rawHtml = (response.text || "").replace(/^```html\s*/i, "").replace(/```\s*$/i, "").trim();
  return sanitizeHtml(rawHtml);
}
