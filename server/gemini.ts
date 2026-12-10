import { GoogleGenAI, Type } from "@google/genai";
import { db } from "./db.ts";
import { sanitizeHtml, stripPii } from "./security.ts";

function sanitizeUnicode(text: string): string {
  if (!text) return "";
  let s = String(text);
  // Step 1: Fix common mojibake patterns (UTF-8 read as Latin-1)
  s = s
    .replace(/â€"/g, "—")
    .replace(/â€"/g, "–")
    .replace(/â€™/g, "’")
    .replace(/â€˜/g, "‘")
    .replace(/â€œ/g, "\u201C")
    .replace(/â€/g, "\u201D")
    .replace(/â€¦/g, "…")
    .replace(/Â·/g, "·")
    .replace(/Â /g, " ")
    .replace(/Â$/g, "");
  // Step 2: Aggressive fallback — map remaining non-ASCII to ASCII equivalents
  s = s.replace(/[^\x00-\x7F]/g, (ch) => {
    const map: Record<string, string> = {
      "—": "-", "–": "-", "’": "'", "‘": "'",
      "“": '"', "”": '"', "…": "...", "·": "-",
      "•": "*", "€": "EUR", "£": "GBP", "©": "(c)", "®": "(R)",
      "™": "(TM)", "°": " deg", "×": "x", "÷": "/",
      "à": "a", "á": "a", "â": "a", "ã": "a", "ä": "a", "å": "a",
      "è": "e", "é": "e", "ê": "e", "ë": "e",
      "ì": "i", "í": "i", "î": "i", "ï": "i",
      "ò": "o", "ó": "o", "ô": "o", "õ": "o", "ö": "o",
      "ù": "u", "ú": "u", "û": "u", "ü": "u",
      "ñ": "n", "ç": "c", "ß": "ss",
      "À": "A", "Á": "A", "Â": "A", "Ã": "A", "Ä": "A", "Å": "A",
      "È": "E", "É": "E", "Ê": "E", "Ë": "E",
      "Ì": "I", "Í": "I", "Î": "I", "Ï": "I",
      "Ò": "O", "Ó": "O", "Ô": "O", "Õ": "O", "Ö": "O",
      "Ù": "U", "Ú": "U", "Û": "U", "Ü": "U",
      "Ñ": "N", "Ç": "C",
    };
    return map[ch] !== undefined ? map[ch] : "";
  });
  return s;
}

function computeClauseComparisonsFromGaps(gaps: any[]): Array<{ ndpa_requirement: string; your_policy: string; recommendation: string }> {
  if (!Array.isArray(gaps) || gaps.length === 0) return [];
  return gaps.map((g: any) => ({
    ndpa_requirement: `${g?.ndpa_ref || "NDPA 2023"}: ${g?.control || "Requirement"}`,
    your_policy: String(g?.policy_says || "Not explicitly addressed in uploaded policy"),
    recommendation: String(g?.recommended_fix || "Add specific provisions aligned with NDPA 2023 / NDPC GAID."),
  }));
}

interface ChecklistItem {
  domain: string;
  ndpa_section: string;
  keywords: string[];
  weight: number;
}

const NDPA_COMPLIANCE_CHECKLIST: ChecklistItem[] = [
  { domain: "Lawful Basis", ndpa_section: "24(1), 25(1)", keywords: ["lawful basis", "consent", "contractual obligation", "legal obligation", "legitimate interest", "vital interest"], weight: 2 },
  { domain: "Transparency", ndpa_section: "24(1)(a), 25", keywords: ["we will inform", "privacy notice", "purpose", "what we collect", "how we use"], weight: 2 },
  { domain: "Data Minimisation", ndpa_section: "24(1)(c)", keywords: ["minimisation", "adequate, relevant", "limited to what is necessary", "only collect"], weight: 1 },
  { domain: "Accuracy", ndpa_section: "24(1)(e)", keywords: ["accurate", "updated", "correct"], weight: 1 },
  { domain: "Retention", ndpa_section: "24(1)(d)", keywords: ["retention", "how long", "retain for", "retention period"], weight: 2 },
  { domain: "Security", ndpa_section: "24(1)(f), 24(2)", keywords: ["security", "encryption", "access control", "technical and organisational", "firewall"], weight: 2 },
  { domain: "DPO & Governance", ndpa_section: "32", keywords: ["data protection officer", "dpo", "dpo contact"], weight: 2 },
  { domain: "Rights", ndpa_section: "34-38", keywords: ["right of access", "rectification", "erasure", "portability", "right to object", "withdraw consent"], weight: 2 },
  { domain: "Breach", ndpa_section: "40", keywords: ["breach", "72 hour", "72-hour", "notify the commission", "notification"], weight: 2 },
  { domain: "Third-Party", ndpa_section: "29", keywords: ["third party", "third-party", "processor", "data processing agreement", "dpa", "vendor"], weight: 2 },
  { domain: "Cross-Border", ndpa_section: "41-43", keywords: ["cross-border", "transfer", "adequacy", "standard contractual", "scc", "eu cloud"], weight: 2 },
  { domain: "Children", ndpa_section: "31", keywords: ["child", "children", "parental", "guardian", "under 18", "minor"], weight: 2 },
  { domain: "DPIA", ndpa_section: "GAID 12-15, 28", keywords: ["dpia", "data protection impact assessment", "high risk processing"], weight: 1 },
  { domain: "Accountability", ndpa_section: "24(3), 44", keywords: ["accountability", "audit", "record keeping", "compliance officer"], weight: 1 },
  { domain: "Cookies", ndpa_section: "GAID 19", keywords: ["cookies", "tracking", "analytics"], weight: 1 },
  { domain: "Consent Withdrawal", ndpa_section: "25, GAID 17", keywords: ["withdraw consent", "withdraw your consent"], weight: 1 },
  { domain: "Complaint to NDPC", ndpa_section: "34(1)(a)(vi), GAID 39", keywords: ["ndpc", "nigeria data protection commission", "complaint", "lodge a complaint"], weight: 1 },
  { domain: "Automated Decisions", ndpa_section: "37", keywords: ["automated decision", "profiling", "automated processing"], weight: 1 },
  { domain: "Processor Obligations", ndpa_section: "29", keywords: ["processor", "act on instructions", "documented instructions"], weight: 1 },
  { domain: "Data Transfer Risks", ndpa_section: "43", keywords: ["transfer risk", "risk of transfer", "informed of transfer"], weight: 1 },
];

function validateScoreAgainstChecklist(
  aiScore: number,
  policyText: string,
  aiDomains: Record<string, number>
): {
  correctedScore: number;
  correctedDomains: Record<string, number>;
  gaps: Array<{ control: string; policy_says: string; status: "Missing" | "Partial" | "Present" | "Wrong"; risk: "Critical" | "High" | "Low" | "Medium"; ndpa_ref: string; recommended_fix: string }>;
  checklistPresent: number;
  checklistTotal: number;
} {
  const policyLower = (policyText || "").toLowerCase();
  const gaps: Array<{ control: string; policy_says: string; status: "Missing" | "Partial" | "Present" | "Wrong"; risk: "Critical" | "High" | "Low" | "Medium"; ndpa_ref: string; recommended_fix: string }> = [];

  // Aggregate scores per domain (some domains have multiple checklist items)
  const domainAggregate: Record<string, { total: number; matched: number; weight: number }> = {};

  for (const item of NDPA_COMPLIANCE_CHECKLIST) {
    if (!domainAggregate[item.domain]) {
      domainAggregate[item.domain] = { total: 0, matched: 0, weight: 0 };
    }
    domainAggregate[item.domain].total += 1;
    domainAggregate[item.domain].weight += item.weight;

    const matched = item.keywords.some(kw => policyLower.includes(kw.toLowerCase()));
    if (matched) {
      domainAggregate[item.domain].matched += 1;
    } else {
      gaps.push({
        control: `${item.domain} Coverage`,
        policy_says: "Not explicitly addressed in uploaded policy",
        status: "Missing",
        risk: item.weight >= 2 ? "High" : "Medium",
        ndpa_ref: `NDPA Sec ${item.ndpa_section}`,
        recommended_fix: `Add explicit ${item.domain.toLowerCase()} provisions per NDPA Sec ${item.ndpa_section}. Keywords to cover: ${item.keywords.slice(0, 3).join(", ")}.`,
      });
    }
  }

  // Compute per-domain checklist score (0-100)
  const correctedDomains: Record<string, number> = {};
  let totalWeight = 0;
  let weightedScore = 0;

  for (const [domain, agg] of Object.entries(domainAggregate)) {
    const ratio = agg.matched / Math.max(1, agg.total);
    const checklistScore = Math.round(ratio * 100);
    // Blend with AI domain if AI provided one, else use checklist
    const aiDomain = aiDomains[domain];
    let blended: number;
    if (typeof aiDomain === "number" && aiDomain > 0) {
      // 60% checklist + 40% AI (checklist is objective)
      blended = Math.round(0.6 * checklistScore + 0.4 * aiDomain);
    } else {
      blended = checklistScore;
    }
    // Penalize if checklist found 0 matches
    if (agg.matched === 0) blended = Math.min(blended, 25);
    correctedDomains[domain] = Math.max(0, Math.min(100, blended));
    weightedScore += blended * agg.weight;
    totalWeight += agg.weight;
  }

  // Fill missing domains with default
  const allDomains = ["Lawful Basis","Rights","Retention","Security","Breach","Third-Party","Cross-Border","DPO & Governance","DPIA","Children","Transparency","Accountability"];
  for (const d of allDomains) {
    if (typeof correctedDomains[d] !== "number") correctedDomains[d] = 30;
  }

  const checklistScore = totalWeight > 0 ? Math.round(weightedScore / totalWeight) : 0;
  // Overall: 60% checklist + 40% AI
  const correctedScore = Math.round(0.6 * checklistScore + 0.4 * Math.max(0, Math.min(100, aiScore)));
  const totalMatched = Object.values(domainAggregate).reduce((s, a) => s + a.matched, 0);
  const totalItems = Object.values(domainAggregate).reduce((s, a) => s + a.total, 0);

  return { correctedScore, correctedDomains, gaps, checklistPresent: totalMatched, checklistTotal: totalItems };
}

function computeDomainScoresFromGaps(gaps: any[]): Record<string, number> {
  const domains = ["Lawful Basis","Rights","Retention","Security","Breach","Third-Party","Cross-Border","DPO & Governance","DPIA","Children","Transparency","Accountability"];
  const base: Record<string, number> = {};
  domains.forEach(d => (base[d] = 72));
  const map: Record<string, string[]> = {
    "Lawful Basis": ["lawful","consent","legal basis"],
    "Rights": ["right","access","rectification","erasure","portability"],
    "Retention": ["retention","retain","storage"],
    "Security": ["security","encryption","access control"],
    "Breach": ["breach","incident","notification"],
    "Third-Party": ["third party","processor","vendor","paystack","nibss"],
    "Cross-Border": ["cross-border","transfer","aws","ireland","eu cloud"],
    "DPO & Governance": ["dpo","governance","data protection officer"],
    "DPIA": ["dpia","impact assessment"],
    "Children": ["child","children","parental","guardian"],
    "Transparency": ["transparency","notice","inform"],
    "Accountability": ["accountability","audit","compliance"],
  };
  for (const g of gaps || []) {
    const control = String(g?.control || "").toLowerCase();
    const status = String(g?.status || "").toLowerCase();
    for (const [domain, kws] of Object.entries(map)) {
      if (kws.some(k => control.includes(k))) {
        const delta = status === "missing" ? -22 : status === "partial" ? -10 : status === "wrong" ? -18 : 0;
        base[domain] = Math.max(10, Math.min(100, (base[domain] || 72) + delta));
      }
    }
  }
  return base;
}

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
  const content_html = sanitizeHtml(sanitizeUnicode(rawHtml));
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
  const rawAiScore = Math.max(0, Math.min(100, Number(parsed.overall_score || 0)));

  // Run deterministic checklist to validate AI score
  const checklist = validateScoreAgainstChecklist(
    rawAiScore,
    extractedText,
    parsed.domain_scores || {}
  );

  // Merge gaps: AI-detected + checklist-detected (dedupe by control name)
  const aiGaps = Array.isArray(parsed.gaps) ? parsed.gaps : [];
  const checklistGaps = checklist.gaps || [];
  const seenControls = new Set(aiGaps.map((g: any) => String(g?.control || "").toLowerCase()));
  const mergedGaps = [
    ...aiGaps,
    ...checklistGaps.filter((g: any) => !seenControls.has(String(g?.control || "").toLowerCase())),
  ];

  // Use corrected score (blended checklist + AI)
  const finalScore = checklist.correctedScore;

  return {
    overall_score: finalScore,
    grade: computeGrade(finalScore),
    domain_scores: checklist.correctedDomains,
    gaps: mergedGaps,
    clause_comparisons: (Array.isArray(parsed.clause_comparisons) && parsed.clause_comparisons.length > 0) ? parsed.clause_comparisons : computeClauseComparisonsFromGaps(mergedGaps),
    remediation: parsed.remediation || { fix_now_0_7_days: [], fix_soon_7_30_days: [], improve_30_90_days: [] },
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

ORGANISATION: ${stripPii(JSON.stringify(orgProfile), [(orgProfile?.dpo_email as string), (orgProfile?.dpo_phone as string), (orgProfile?.contact_email as string), (orgProfile?.contact_phone as string), (orgProfile?.dpo_name as string), (orgProfile?.contact_name as string), (orgProfile?.website as string)].filter(Boolean))}
GAPS TO REMEDIATE: ${JSON.stringify(gaps)}
GROUND TRUTH: ${context}
ORIGINAL POLICY: ${stripPii(extractedText.slice(0, 15000))}`,
  });

  let rawHtml = (response.text || "").replace(/^```html\s*/i, "").replace(/```\s*$/i, "").trim();
  
  // Defensive: if AI returned empty or minimal HTML, build a fallback remediated policy
  if (!rawHtml || rawHtml.length < 200) {
    console.warn("[applyAssessmentFixesWithRag] AI returned empty HTML, using fallback template");
    const orgName = String(orgProfile?.name || "the Organisation");
    const gapList = Array.isArray(gaps) && gaps.length > 0 ? gaps : [];
    const gapSections = gapList.map((g: any, i: number) => {
      const ref = g?.ndpa_ref || "NDPA 2023";
      const control = g?.control || `Control ${i + 1}`;
      const fix = g?.recommended_fix || "Implement this control per NDPA requirements.";
      return `<h3>${control}</h3>
<p><strong>NDPA Reference:</strong> ${ref}</p>
<p><strong>Remediation:</strong> ${fix}</p>`;
    }).join("\n");
    
    rawHtml = `<h2>Remediated ${policyType === "external" ? "External Privacy Policy" : "Internal Data Protection Policy"} — ${orgName}</h2>
<p><em>This policy has been remediated to address the compliance gaps identified in the assessment.</em></p>
${gapSections}
<h3>Contact the Data Protection Officer</h3>
<p>For questions about this policy or to exercise your data subject rights, contact the DPO at the email and phone listed in the main privacy notice.</p>
<p><em>An Initiative of Edo State Ministry of Communication and Digital Economy — Powered by Edo State Government.</em></p>`;
  }
  
  return sanitizeHtml(sanitizeUnicode(rawHtml));
}
