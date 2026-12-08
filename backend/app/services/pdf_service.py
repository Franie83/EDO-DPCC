from io import BytesIO
import re
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from docx import Document

EDO_GREEN = colors.HexColor("#008751")
EDO_INK = colors.HexColor("#0A2E1A")
EDO_RED = colors.HexColor("#E4002B")


def _strip_html(html: str) -> list[str]:
    text = re.sub(r"<br\s*/?>", "\n", html)
    text = re.sub(r"</(p|h1|h2|h3|h4|li|tr)>", "\n", text)
    text = re.sub(r"<[^>]+>", "", text)
    return [line.strip() for line in text.splitlines() if line.strip()]


def generate_policy_pdf(title: str, org_name: str, html_content: str, version: int) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, topMargin=50, bottomMargin=50)
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("EdoTitle", parent=styles["Heading1"], textColor=EDO_GREEN, fontSize=16)
    sub_style = ParagraphStyle("EdoSub", parent=styles["Normal"], textColor=EDO_INK, fontSize=9)
    body_style = ParagraphStyle("EdoBody", parent=styles["Normal"], textColor=EDO_INK, fontSize=10, leading=14)

    story = [
        Paragraph("EDO STATE MINISTRY OF COMMUNICATION AND DIGITAL ECONOMY", sub_style),
        Spacer(1, 6),
        Paragraph(f"{title} — {org_name} (v{version})", title_style),
        Spacer(1, 12),
    ]
    for para in _strip_html(html_content):
        story.append(Paragraph(para, body_style))
        story.append(Spacer(1, 6))
    story.append(Spacer(1, 18))
    story.append(Paragraph("An Initiative of Edo State Ministry of Communication and Digital Economy | Powered by Edo State Government", sub_style))
    doc.build(story)
    return buf.getvalue()


def generate_policy_docx(title: str, org_name: str, html_content: str, version: int) -> bytes:
    doc = Document()
    doc.add_heading(f"{title} — {org_name} (v{version})", level=1)
    doc.add_paragraph("An Initiative of Edo State Ministry of Communication and Digital Economy")
    for para in _strip_html(html_content):
        doc.add_paragraph(para)
    doc.add_paragraph("Powered by Edo State Government")
    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()


def generate_assessment_report_pdf(org_name: str, assessment: dict) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, topMargin=45, bottomMargin=45)
    styles = getSampleStyleSheet()
    story = [
        Paragraph("EDO STATE DATA PROTECTION COMPLIANCE CO-PILOT", styles["Normal"]),
        Paragraph(f"NDPA 2023 Assessment Report — {org_name}", styles["Heading1"]),
        Paragraph(f"Overall Score: {assessment['overall_score']}% ({assessment['grade']})", styles["Heading2"]),
        Spacer(1, 12),
    ]
    rows = [["Control", "Status", "Risk", "NDPA Ref"]]
    for g in assessment.get("gaps", []):
        rows.append([g.get("control", ""), g.get("status", ""), g.get("risk", ""), g.get("ndpa_ref", "")])
    t = Table(rows, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), EDO_GREEN),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
    ]))
    story.append(t)
    story.append(Spacer(1, 16))
    story.append(Paragraph("An Initiative of Edo State Ministry of Communication and Digital Economy | Powered by Edo State Government", styles["Normal"]))
    doc.build(story)
    return buf.getvalue()


def generate_receipt_pdf(org_name: str, payment: dict) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4)
    styles = getSampleStyleSheet()
    story = [
        Paragraph("EDO STATE MINISTRY OF COMMUNICATION AND DIGITAL ECONOMY", styles["Heading3"]),
        Paragraph("OFFICIAL COMPLIANCE PAYMENT RECEIPT", styles["Heading2"]),
        Spacer(1, 12),
        Paragraph(f"Organisation: {org_name}", styles["Normal"]),
        Paragraph(f"Reference: {payment['reference']}", styles["Normal"]),
        Paragraph(f"Tier Snapshot: {payment['tier_snapshot']} ({payment['staff_count_snapshot']} staff)", styles["Normal"]),
        Paragraph(f"Subtotal: NGN {payment['amount']:,}", styles["Normal"]),
        Paragraph(f"VAT: NGN {payment['vat']:,}", styles["Normal"]),
        Paragraph(f"Total Paid: NGN {payment['total_amount']:,}", styles["Heading3"]),
        Paragraph(f"Status: {payment['status'].upper()} ({payment['payment_provider'].upper()})", styles["Normal"]),
        Spacer(1, 20),
        Paragraph("Powered by Edo State Government", styles["Normal"]),
    ]
    doc.build(story)
    return buf.getvalue()
