import zlib from "node:zlib";
import PDFDocument from "pdfkit";

function sanitizeText(text: string): string {
  if (!text) return "";
  let s = String(text);
  // Aggressively strip any residual mojibake and non-ASCII
  s = s
    .replace(/Â·/g, "-")
    .replace(/Â/g, "")
    .replace(/â€"/g, "-")
    .replace(/â€"/g, "-")
    .replace(/â€™/g, "'")
    .replace(/â€˜/g, "'")
    .replace(/â€œ/g, '"')
    .replace(/â€/g, '"')
    .replace(/â€¦/g, "...")
    .replace(/"/g, "")
    .replace(/[""]/g, "-")
    .replace(/·/g, "-")
    .replace(/\u00A0/g, " ");
  // Final fallback: replace ALL remaining non-ASCII with hyphen
  s = s.replace(/[^\x00-\x7F]/g, "-");
  // Clean up double hyphens and stray characters
  s = s.replace(/-+/g, "-").replace(/-\s/g, "- ").replace(/\s-/g, " -");
  return s;
}

// Original sanitizeTitle calls sanitizeText

// Original sanitizeTitle calls sanitizeText

function sanitizeTitle(title: string): string {
  return sanitizeText(title);
}

import { Document, Packer, Paragraph, HeadingLevel, TextRun } from "docx";

export async function extractTextFromPdfBuffer(buffer: Buffer): Promise<string> {
  // Use Python's PyMuPDF via subprocess — guaranteed to extract page text correctly.
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const execFileAsync = promisify(execFile);

  const tmpPath = path.join(os.tmpdir(), `pdf-extract-${Date.now()}.pdf`);
  fs.writeFileSync(tmpPath, buffer);

  const pyScript = `
import fitz, sys
doc = fitz.open(sys.argv[1])
text = "\\n".join(p.get_text("text") for p in doc)
sys.stdout.buffer.write(text.encode("utf-8"))
doc.close()
`;

  const pythonExe = process.env.PYTHON_EXE
    || "C:\\Users\\EDSG-JOOPSA\\Documents\\edo-state-data-protection-compliance-co-pilot-v2\\backend\\venv\\Scripts\\python.exe";

  try {
    const { stdout } = await execFileAsync(pythonExe, ["-c", pyScript, tmpPath], {
      maxBuffer: 200 * 1024 * 1024,
      encoding: "buffer",
    });
    const text = (stdout as unknown as Buffer).toString("utf-8");
    if (text.length < 100) {
      throw new Error(`Python extraction returned only ${text.length} chars`);
    }
    return text;
  } finally {
    try { fs.unlinkSync(tmpPath); } catch {}
  }
}

function stripHtmlLines(html: string): string[] {
  return (html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|h1|h2|h3|h4|li|tr|div)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}



export function buildPolicyPdfBuffer(title: string, orgName: string, contentHtml: string, version: number): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ margin: 50, size: "A4" });
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));

    doc.rect(0, 0, doc.page.width, 10).fill("#008751");
    doc.rect(0, 10, doc.page.width, 3).fill("#E4002B");

    doc.moveDown(1.5);
    doc.fillColor("#008751").fontSize(9).text("AN INITIATIVE OF EDO STATE MINISTRY OF COMMUNICATION AND DIGITAL ECONOMY");
    doc.moveDown(0.4);
    doc.fillColor("#0A2E1A").fontSize(18).text(`${sanitizeTitle(title)} (v${version})`);
    doc.fillColor("#3B5E4A").fontSize(11).text(`Organisation: ${orgName}`);
    doc.moveDown(1);

    for (const line of stripHtmlLines(contentHtml)) {
      doc.fillColor("#0A2E1A").fontSize(10.5).text(sanitizeText(line), { align: "left", lineGap: 3 });
      doc.moveDown(0.5);
    }

    doc.moveDown(1.5);
    doc.fillColor("#3B5E4A").fontSize(8.5).text("Powered by Edo State Government Â- NDPA 2023 & NDPC GAID Compliance Co-Pilot", { align: "center" });
    doc.end();
  });
}



export async function buildPolicyDocxBuffer(title: string, orgName: string, contentHtml: string, version: number): Promise<Buffer> {
  const lines = stripHtmlLines(contentHtml);
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            children: [new TextRun({ text: "An Initiative of Edo State Ministry of Communication and Digital Economy", bold: true, color: "008751", size: 18 })],
          }),
          new Paragraph({ text: `${sanitizeTitle(title)} — ${orgName} (v${version})`, heading: HeadingLevel.HEADING_1 }),
          ...lines.map((line) => new Paragraph({ text: line, spacing: { after: 140 } })),
          new Paragraph({
            children: [new TextRun({ text: "Powered by Edo State Government", italics: true, color: "3B5E4A", size: 18 })],
          }),
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}



export function buildAssessmentReportPdfBuffer(
  orgName: string,
  assessment: {
    document_name: string;
    overall_score: number;
    grade: string;
    domain_scores: Record<string, number>;
    gaps: Array<{ control: string; status: string; risk: string; ndpa_ref: string; recommended_fix: string }>;
  }
): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ margin: 45, size: "A4" });
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));

    doc.rect(0, 0, doc.page.width, 10).fill("#008751");
    doc.rect(0, 10, doc.page.width, 3).fill("#E4002B");

    doc.moveDown(1.5);
    doc.fillColor("#008751").fontSize(9).text(sanitizeText("EDO STATE MINISTRY OF COMMUNICATION AND DIGITAL ECONOMY - EXECUTIVE COMPLIANCE REPORT"));
    doc.moveDown(0.3);
    doc.fillColor("#0A2E1A").fontSize(18).text(sanitizeText(`NDPA 2023 Assessment - ${orgName}`));
    doc.fillColor("#3B5E4A").fontSize(10).text(`Document Assessed: ${assessment.document_name}`);
    doc.moveDown(1);

    // Executive Score Box
    doc.rect(45, doc.y, 505, 56).fillAndStroke("#F8FFF9", "#008751");
    const boxY = doc.y + 12;
    doc.fillColor("#008751").fontSize(22).text(`${assessment.overall_score}%`, 65, boxY);
    doc.fillColor("#0A2E1A").fontSize(13).text(`Compliance Rating: ${assessment.grade}`, 150, boxY + 4);
    doc.moveDown(2.5);

    doc.fillColor("#0A2E1A").fontSize(13).text("Domain Compliance Breakdown");
    doc.moveDown(0.5);
    for (const [domain, score] of Object.entries(assessment.domain_scores || {})) {
      const y = doc.y;
      doc.fillColor("#0A2E1A").fontSize(9.5).text(domain, 45, y, { width: 150 });
      doc.rect(200, y + 2, 240, 8).fill("#E6F2EB");
      const barColor = score >= 70 ? "#008751" : score >= 50 ? "#B45309" : "#E4002B";
      doc.rect(200, y + 2, Math.max(4, (240 * score) / 100), 8).fill(barColor);
      doc.fillColor("#0A2E1A").fontSize(9.5).text(`${score}%`, 455, y);
      doc.moveDown(0.6);
    }

    // Reset X to left margin (bug fix: score labels leave cursor at right edge)
    doc.x = 45;
    doc.moveDown(1);
    doc.fillColor("#0A2E1A").fontSize(13).text("Identified Compliance Gaps", 45, doc.y, { width: 505 });
    doc.moveDown(0.5);
    for (const gap of assessment.gaps || []) {
      doc.fillColor("#008751").fontSize(10).text(
        sanitizeText(`${gap.control} [${gap.status} - ${gap.risk} Risk - ${gap.ndpa_ref}]`),
        45,
        doc.y,
        { width: 505 }
      );
      doc.fillColor("#0A2E1A").fontSize(9.5).text(
        sanitizeText(`Fix: ${gap.recommended_fix}`),
        45,
        doc.y,
        { width: 505 }
      );
      doc.moveDown(0.8);
    }

    doc.moveDown(1);
    doc.fillColor("#3B5E4A").fontSize(8.5).text(sanitizeText("An Initiative of Edo State Ministry of Communication and Digital Economy | Powered by Edo State Government"), { align: "center" });
    doc.end();
  });
}



export function buildReceiptPdfBuffer(
  orgName: string,
  payment: {
    reference: string;
    tier_snapshot: string;
    staff_count_snapshot: number;
    amount: number;
    vat: number;
    total_amount: number;
    payment_provider: string;
    status: string;
    paid_at?: string | null;
  }
): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ margin: 50, size: "A4" });
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));

    doc.rect(0, 0, doc.page.width, 12).fill("#008751");
    doc.rect(0, 12, doc.page.width, 4).fill("#E4002B");

    doc.moveDown(2);
    doc.fillColor("#008751").fontSize(10).text("EDO STATE MINISTRY OF COMMUNICATION AND DIGITAL ECONOMY (MCDE)");
    doc.fillColor("#0A2E1A").fontSize(19).text("Official Payment Receipt");
    doc.moveDown(1);

    const rows: Array<[string, string]> = [
      ["Organisation", orgName],
      ["Payment Reference", payment.reference],
      ["Staff Count Snapshot", `${payment.staff_count_snapshot} staff`],
      ["Matched Pricing Tier", payment.tier_snapshot],
      ["Base Fee", `NGN ${payment.amount.toLocaleString("en-NG")}`],
      ["VAT (7.5%)", `NGN ${payment.vat.toLocaleString("en-NG")}`],
      ["Total Amount", `NGN ${payment.total_amount.toLocaleString("en-NG")}`],
      ["Provider", payment.payment_provider.toUpperCase()],
      ["Status", payment.status.toUpperCase()],
      ["Date", payment.paid_at || new Date().toISOString()],
    ];

    for (const [k, v] of rows) {
      doc.fillColor("#3B5E4A").fontSize(10).text(`${k}:`, 50, doc.y, { continued: true, width: 180 });
      doc.fillColor("#0A2E1A").fontSize(10).text(`  ${v}`);
      doc.moveDown(0.45);
    }

    doc.moveDown(2);
    doc.fillColor("#3B5E4A").fontSize(8.5).text(sanitizeText("An Initiative of Edo State Ministry of Communication and Digital Economy | Powered by Edo State Government"), { align: "center" });
    doc.end();
  });
}
