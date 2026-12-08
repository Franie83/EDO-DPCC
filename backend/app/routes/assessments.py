from flask import Blueprint, request, jsonify, Response
from app.models import db, Assessment, Organisation, Policy, Payment, User
from app.services.security import require_role, validate_file_upload, log_audit
from app.services.cloudinary_service import upload_bytes
from app.services.rag import extract_text_from_bytes
from app.services.assessor import assess_policy_document, rewrite_with_fixes
from app.services.pdf_service import generate_assessment_report_pdf

assessments_bp = Blueprint("assessments", __name__, url_prefix="/api/assessments")


@assessments_bp.get("/")
@require_role("super_admin", "org_user")
def list_assessments(user: User):
    q = Assessment.query if user.role == "super_admin" else Assessment.query.filter_by(org_id=user.org_id)
    items = q.order_by(Assessment.created_at.desc()).all()
    return jsonify([
        {
            "id": a.id, "document_name": a.document_name, "policy_type": a.policy_type,
            "overall_score": a.overall_score, "grade": a.grade, "domain_scores": a.domain_scores,
            "gaps": a.gaps, "clause_comparisons": a.clause_comparisons, "remediation": a.remediation,
            "report_pdf_url": a.report_pdf_url, "created_at": a.created_at.isoformat()
        }
        for a in items
    ])


@assessments_bp.post("/upload")
@require_role("super_admin", "org_user")
def upload_and_assess(user: User):
    org = db.session.get(Organisation, user.org_id)
    if not org:
        return jsonify({"error": "Organisation profile required."}), 400
    if user.role != "super_admin" and not Payment.query.filter_by(org_id=org.id, status="success").first():
        return jsonify({"error": "Payment required to run compliance assessment."}), 402

    f = request.files.get("file")
    if not f:
        return jsonify({"error": "Policy PDF or DOCX file required."}), 400
    ok, ext, data = validate_file_upload(f, {"pdf", "docx"}, 10 * 1024 * 1024)
    if not ok:
        return jsonify({"error": ext}), 400

    policy_type = request.form.get("policy_type", "external")
    cloud = upload_bytes(data, f"copilot/assessments/{org.id}", ext=ext)
    extracted = extract_text_from_bytes(data, ext)
    result = assess_policy_document({"name": org.name, "sector": org.sector, **(org.profile or {})}, extracted, policy_type)

    report_pdf = generate_assessment_report_pdf(org.name, result)
    report_cloud = upload_bytes(report_pdf, f"copilot/reports/{org.id}", ext="pdf")

    assessment = Assessment(
        org_id=org.id, document_name=f.filename, policy_type=policy_type,
        source_file_url=cloud["secure_url"], source_public_id=cloud["public_id"],
        extracted_text=extracted, overall_score=result["overall_score"], grade=result["grade"],
        domain_scores=result.get("domain_scores", {}), gaps=result.get("gaps", []),
        clause_comparisons=result.get("clause_comparisons", []), remediation=result.get("remediation", {}),
        report_pdf_url=report_cloud["secure_url"]
    )
    db.session.add(assessment)
    db.session.commit()
    log_audit("assessment.run", user.id, {"assessment_id": assessment.id, "score": assessment.overall_score})
    return jsonify({"id": assessment.id, "overall_score": assessment.overall_score, "grade": assessment.grade}), 201


@assessments_bp.post("/<int:assessment_id>/apply-fix")
@require_role("super_admin", "org_user")
def apply_fix(user: User, assessment_id: int):
    assessment = db.session.get(Assessment, assessment_id)
    if not assessment or (user.role != "super_admin" and assessment.org_id != user.org_id):
        return jsonify({"error": "Not found"}), 404
    org = db.session.get(Organisation, assessment.org_id)
    fixed_html = rewrite_with_fixes({"name": org.name, **(org.profile or {})}, assessment.extracted_text or "", assessment.gaps, assessment.policy_type)
    policy = Policy(
        org_id=org.id, policy_type=assessment.policy_type,
        title=f"Remediated {assessment.policy_type.title()} Policy",
        content_html=fixed_html, citations=["NDPA 2023", "NDPC GAID"], version=1, status="final"
    )
    db.session.add(policy)
    db.session.flush()
    assessment.fixed_policy_id = policy.id
    db.session.commit()
    log_audit("assessment.apply_fix", user.id, {"assessment_id": assessment.id, "policy_id": policy.id})
    return jsonify({"policy_id": policy.id, "content_html": fixed_html})


@assessments_bp.get("/<int:assessment_id>/report")
@require_role("super_admin", "org_user")
def download_report(user: User, assessment_id: int):
    assessment = db.session.get(Assessment, assessment_id)
    if not assessment or (user.role != "super_admin" and assessment.org_id != user.org_id):
        return jsonify({"error": "Not found"}), 404
    org = db.session.get(Organisation, assessment.org_id)
    pdf_bytes = generate_assessment_report_pdf(org.name, {
        "overall_score": assessment.overall_score, "grade": assessment.grade, "gaps": assessment.gaps
    })
    return Response(pdf_bytes, mimetype="application/pdf")
