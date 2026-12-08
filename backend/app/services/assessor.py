import json
import os
from google import genai
from app.services.rag import retrieve_ground_truth
from app.services.security import sanitize_html, strip_pii


def compute_grade(score: int) -> str:
    if score >= 90:
        return "Compliant"
    if score >= 70:
        return "Substantially Compliant"
    if score >= 50:
        return "Partially Compliant"
    if score >= 30:
        return "Non-Compliant"
    return "Critically Non-Compliant"


def assess_policy_document(org_profile: dict, extracted_text: str, policy_type: str) -> dict:
    ground_truth = retrieve_ground_truth(f"NDPA 2023 GAID assessment controls {policy_type}", top_k=10)
    context = "\n\n".join(f"[{c['source']} - {c['section_ref']}]\n{c['content']}" for c in ground_truth)
    safe_text = strip_pii(extracted_text[:18000])
    safe_profile = json.loads(strip_pii(json.dumps(org_profile)))

    prompt = f"""Perform a rigorous clause-by-clause NDPA 2023 & NDPC GAID compliance assessment of the uploaded {policy_type} policy.
Return strict JSON with keys:
- overall_score (0-100 integer)
- domain_scores (object with exact keys: Lawful Basis, Rights, Retention, Security, Breach, Third-Party, Cross-Border, DPO & Governance, DPIA, Children, Transparency, Accountability)
- gaps (array of objects: control, policy_says, status [Present|Partial|Missing|Wrong], risk [Critical|High|Medium|Low], ndpa_ref, recommended_fix)
- clause_comparisons (array of objects: ndpa_requirement, your_policy, recommendation)
- remediation (object with keys: fix_now_0_7_days, fix_soon_7_30_days, improve_30_90_days — arrays of {{task, owner [DPO|Legal|IT|HR], ndpa_ref}})

Organisation: {json.dumps(safe_profile)}
Ground Truth: {context}
Policy Text: {safe_text}
"""
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured.")
    client = genai.Client(api_key=api_key)
    res = client.models.generate_content(
        model="gemini-4-hydrogen",
        contents=prompt,
        config={"response_mime_type": "application/json"},
    )
    parsed = json.loads(res.text or "{}")
    score = max(0, min(100, int(parsed.get("overall_score", 0))))
    parsed["overall_score"] = score
    parsed["grade"] = compute_grade(score)
    return parsed


def rewrite_with_fixes(org_profile: dict, extracted_text: str, gaps: list[dict], policy_type: str) -> str:
    ground_truth = retrieve_ground_truth("NDPA 2023 compliance clauses", top_k=8)
    context = "\n".join(f"[{c['section_ref']}] {c['content']}" for c in ground_truth)
    prompt = f"""Rewrite this {policy_type} policy to close ALL identified NDPA 2023 & NDPC GAID gaps.
Output clean semantic HTML with inline citations.
Organisation: {json.dumps(org_profile)}
Gaps to Fix: {json.dumps(gaps)}
Ground Truth: {context}
Original Text: {strip_pii(extracted_text[:15000])}
"""
    client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))
    res = client.models.generate_content(model="gemini-4-hydrogen", contents=prompt)
    return sanitize_html(res.text or "")
