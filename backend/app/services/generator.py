import json
import os
from google import genai
from app.services.rag import retrieve_ground_truth
from app.services.security import sanitize_html, strip_pii


def generate_policy_content(org_profile: dict, policy_type: str) -> dict:
    query = f"NDPA 2023 NDPC GAID {policy_type} privacy policy obligations lawful basis retention rights breach DPO"
    ground_truth = retrieve_ground_truth(query, top_k=10)
    context = "\n\n".join(f"[{c['source']} - {c['section_ref']}]\n{c['content']}" for c in ground_truth)

    safe_profile = json.loads(strip_pii(json.dumps(org_profile)))
    prompt = f"""You are a Nigerian Data Protection Compliance specialist for Edo State Ministry of Communication and Digital Economy.
Using ONLY the Ground Truth legal extracts below, generate a complete, tailored {policy_type.upper()} policy in clean semantic HTML (<h2>, <h3>, <p>, <ul>, <li>, <table>) for:
Organisation Profile: {json.dumps(safe_profile)}

Cite specific NDPA 2023 and NDPC GAID sections inline like [NDPA Sec 25(1)], [NDPA Sec 24], [NDPA Sec 43].
Include footer branding: "An Initiative of Edo State Ministry of Communication and Digital Economy — Powered by Edo State Government".

GROUND TRUTH CONTEXT:
{context}
"""
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured.")
    client = genai.Client(api_key=api_key)
    res = client.models.generate_content(model="gemini-4-hydrogen", contents=prompt)
    clean_html = sanitize_html(res.text or "")
    citations = sorted({c["section_ref"] for c in ground_truth})
    return {"content_html": clean_html, "citations": citations}
