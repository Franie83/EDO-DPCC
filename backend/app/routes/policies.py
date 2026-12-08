from flask import Blueprint, request, jsonify, Response
from app.models import db, Organisation, Policy, Payment, User
from app.services.security import require_role, sanitize_html, log_audit
from app.services.generator import generate_policy_content
from app.services.pdf_service import generate_policy_pdf, generate_policy_docx
from app.services.cloudinary_service import upload_bytes

policies_bp = Blueprint("policies", __name__, url_prefix="/api/policies")


def _has_paid_access(org_id: int) -> bool:
    return Payment.query.filter_by(org_id=org_id, status="success").first() is not None


@policies_bp.get("/")
@require_role("super_admin", "org_user")
def list_policies(user: User):
    q = Policy.query if user.role == "super_admin" else Policy.query.filter_by(org_id=user.org_id)
    items = q.order_by(Policy.created_at.desc()).all()
    return jsonify([
        {
            "id": p.id, "org_id": p.org_id, "policy_type": p.policy_type, "title": p.title,
            "content_html": p.content_html, "citations": p.citations, "version": p.version,
            "cloudinary_pdf_url": p.cloudinary_pdf_url, "cloudinary_docx_url": p.cloudinary_docx_url,
            "status": p.status, "created_at": p.created_at.isoformat()
        }
        for p in items
    ])


def _generate(user: User, policy_type: str):
    org = db.session.get(Organisation, user.org_id)
    if not org:
        return jsonify({"error": "Complete organisation onboarding first."}), 400
    if user.role != "super_admin" and not _has_paid_access(org.id):
        return jsonify({"error": "Payment required to unlock policy generation."}), 402

    generated = generate_policy_content({
        "name": org.name, "rc_number": org.rc_number, "sector": org.sector,
        "website": org.website, "number_of_staff": org.number_of_staff,
        "number_of_data_subjects": org.number_of_data_subjects, **(org.profile or {})
    }, policy_type)

    latest = Policy.query.filter_by(org_id=org.id, policy_type=policy_type).order_by(Policy.version.desc()).first()
    version = (latest.version + 1) if latest else 1
    title = "External Privacy Policy" if policy_type == "external" else "Internal Data Protection Policy"

    pdf_bytes = generate_policy_pdf(title, org.name, generated["content_html"], version)
    docx_bytes = generate_policy_docx(title, org.name, generated["content_html"], version)
    pdf_cloud = upload_bytes(pdf_bytes, f"copilot/policies/{org.id}", ext="pdf")
    docx_cloud = upload_bytes(docx_bytes, f"copilot/policies/{org.id}", ext="docx")

    policy = Policy(
        org_id=org.id, policy_type=policy_type, title=title,
        content_html=generated["content_html"], citations=generated["citations"], version=version,
        cloudinary_pdf_url=pdf_cloud["secure_url"], cloudinary_pdf_public_id=pdf_cloud["public_id"],
        cloudinary_docx_url=docx_cloud["secure_url"], cloudinary_docx_public_id=docx_cloud["public_id"],
        status="final"
    )
    db.session.add(policy)
    db.session.commit()
    log_audit(f"policy.generate_{policy_type}", user.id, {"policy_id": policy.id, "version": version})
    return jsonify({"id": policy.id, "version": policy.version, "content_html": policy.content_html, "citations": policy.citations}), 201


@policies_bp.post("/generate-external")
@require_role("super_admin", "org_user")
def generate_external(user: User):
    return _generate(user, "external")


@policies_bp.post("/generate-internal")
@require_role("super_admin", "org_user")
def generate_internal(user: User):
    return _generate(user, "internal")


@policies_bp.put("/<int:policy_id>")
@require_role("super_admin", "org_user")
def update_policy(user: User, policy_id: int):
    policy = db.session.get(Policy, policy_id)
    if not policy or (user.role != "super_admin" and policy.org_id != user.org_id):
        return jsonify({"error": "Not found"}), 404
    data = request.get_json() or {}
    policy.content_html = sanitize_html(data.get("content_html", policy.content_html))
    policy.version += 1
    db.session.commit()
    log_audit("policy.edit", user.id, {"policy_id": policy.id, "version": policy.version})
    return jsonify({"id": policy.id, "version": policy.version, "content_html": policy.content_html})


@policies_bp.get("/<int:policy_id>/export/<fmt>")
@require_role("super_admin", "org_user")
def export_policy(user: User, policy_id: int, fmt: str):
    policy = db.session.get(Policy, policy_id)
    if not policy or (user.role != "super_admin" and policy.org_id != user.org_id):
        return jsonify({"error": "Not found"}), 404
    org = db.session.get(Organisation, policy.org_id)
    if fmt == "docx":
        data = generate_policy_docx(policy.title, org.name, policy.content_html, policy.version)
        return Response(data, mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    data = generate_policy_pdf(policy.title, org.name, policy.content_html, policy.version)
    return Response(data, mimetype="application/pdf")
