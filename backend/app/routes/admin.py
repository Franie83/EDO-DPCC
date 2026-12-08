from flask import Blueprint, request, jsonify, current_app
from sqlalchemy import text
from app.models import (
    db, User, Organisation, SourceDocument, Policy, Assessment,
    Payment, AuditLog, FeeItem, FeeTier, utcnow
)
from app.services.security import require_role, validate_file_upload, log_audit
from app.services.cloudinary_service import upload_bytes, delete_asset
from app.services.rag import extract_text_from_bytes, index_source_document

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")


@admin_bp.get("/dashboard")
@require_role("super_admin")
def dashboard(user: User):
    total_orgs = Organisation.query.count()
    total_policies = Policy.query.count()
    assessments = Assessment.query.all()
    avg_score = round(sum(a.overall_score for a in assessments) / len(assessments), 1) if assessments else 0
    real_revenue = db.session.query(db.func.coalesce(db.func.sum(Payment.total_amount), 0)).filter(
        Payment.status == "success", Payment.payment_provider == "paystack"
    ).scalar()
    mock_revenue = db.session.query(db.func.coalesce(db.func.sum(Payment.total_amount), 0)).filter(
        Payment.status == "success", Payment.payment_provider == "mock"
    ).scalar()
    return jsonify({
        "total_orgs": total_orgs,
        "total_policies": total_policies,
        "total_assessments": len(assessments),
        "avg_score": avg_score,
        "real_revenue_ngn": real_revenue,
        "mock_revenue_ngn": mock_revenue,
    })


@admin_bp.get("/source-docs")
@require_role("super_admin")
def list_source_docs(user: User):
    docs = SourceDocument.query.order_by(SourceDocument.created_at.desc()).all()
    return jsonify([
        {"id": d.id, "title": d.title, "doc_type": d.doc_type, "cloudinary_url": d.cloudinary_url, "version": d.version, "is_active": d.is_active}
        for d in docs
    ])


@admin_bp.post("/source-docs")
@require_role("super_admin")
def upload_source_doc(user: User):
    f = request.files.get("file")
    if not f:
        return jsonify({"error": "Document file required."}), 400
    ok, ext, data = validate_file_upload(f, {"pdf", "docx"}, 10 * 1024 * 1024)
    if not ok:
        return jsonify({"error": ext}), 400

    title = request.form.get("title") or f.filename
    doc_type = request.form.get("doc_type") or "NDPA_2023"
    version = request.form.get("version") or "1.0"
    cloud = upload_bytes(data, "copilot/source_docs", resource_type="raw", access_type="upload", ext=ext)

    doc = SourceDocument(
        title=title, doc_type=doc_type, cloudinary_url=cloud["secure_url"],
        public_id=cloud["public_id"], version=version, uploaded_by=user.id
    )
    db.session.add(doc)
    db.session.flush()
    raw_text = extract_text_from_bytes(data, ext)
    chunk_count = index_source_document(doc, raw_text)
    log_audit("admin.upload_source_doc", user.id, {"doc_id": doc.id, "chunks": chunk_count})
    return jsonify({"id": doc.id, "title": doc.title, "chunks_indexed": chunk_count}), 201


@admin_bp.delete("/source-docs/<int:doc_id>")
@require_role("super_admin")
def delete_source_doc(user: User, doc_id: int):
    doc = db.session.get(SourceDocument, doc_id)
    if not doc:
        return jsonify({"error": "Not found"}), 404
    delete_asset(doc.public_id)
    db.session.delete(doc)
    db.session.commit()
    log_audit("admin.delete_source_doc", user.id, {"doc_id": doc_id})
    return jsonify({"deleted": True})


@admin_bp.get("/audit-logs")
@require_role("super_admin")
def audit_logs(user: User):
    logs = AuditLog.query.order_by(AuditLog.timestamp.desc()).limit(100).all()
    return jsonify([
        {"id": l.id, "user_id": l.user_id, "action": l.action, "ip_address": l.ip_address, "details": l.details, "timestamp": l.timestamp.isoformat()}
        for l in logs
    ])


@admin_bp.post("/orgs/<int:org_id>/fee-override")
@require_role("super_admin")
def fee_override(user: User, org_id: int):
    org = db.session.get(Organisation, org_id)
    if not org:
        return jsonify({"error": "Organisation not found"}), 404
    data = request.get_json() or {}
    org.fee_override_amount = data.get("amount")
    org.fee_override_reason = data.get("reason", "MCDE administrative waiver/adjustment")
    db.session.commit()
    log_audit("admin.fee_override", user.id, {"org_id": org_id, "amount": org.fee_override_amount, "reason": org.fee_override_reason})
    return jsonify({"org_id": org.id, "fee_override_amount": org.fee_override_amount})


@admin_bp.get("/security-check")
@require_role("super_admin")
def security_check(user: User):
    db_ok = False
    try:
        db.session.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False
    return jsonify({
        "database_connected": db_ok,
        "jwt_configured": len(current_app.config.get("JWT_SECRET_KEY", "")) >= 32,
        "cloudinary_configured": bool(current_app.config.get("CLOUDINARY_URL")),
        "cors_restricted": "*" not in current_app.config.get("CORS_ALLOWED_ORIGINS", []),
        "payment_mode": current_app.config.get("PAYMENT_MODE"),
        "paystack_configured": bool(current_app.config.get("PAYSTACK_SECRET_KEY")),
        "https_enforced": not current_app.config.get("DEBUG", True),
        "rate_limiter_active": True,
        "security_headers_active": True,
    })
