from flask import Blueprint, request, jsonify
from app.models import db, Media, User
from app.services.security import require_role, validate_file_upload
from app.services.cloudinary_service import upload_bytes

media_bp = Blueprint("media", __name__, url_prefix="/api/media")


@media_bp.get("/")
@require_role("super_admin")
def list_media(user: User):
    items = Media.query.order_by(Media.created_at.desc()).all()
    return jsonify([{"id": m.id, "filename": m.filename, "secure_url": m.secure_url, "mime_type": m.mime_type} for m in items])


@media_bp.post("/")
@require_role("super_admin")
def upload_media(user: User):
    f = request.files.get("file")
    if not f:
        return jsonify({"error": "Image required"}), 400
    ok, ext, data = validate_file_upload(f, {"png", "jpg", "jpeg", "webp"}, 5 * 1024 * 1024)
    if not ok:
        return jsonify({"error": ext}), 400
    cloud = upload_bytes(data, "copilot/media", resource_type="image", access_type="upload", ext=ext)
    m = Media(filename=f.filename, secure_url=cloud["secure_url"], public_id=cloud["public_id"], mime_type=f.mimetype or f"image/{ext}", size_bytes=len(data))
    db.session.add(m)
    db.session.commit()
    return jsonify({"id": m.id, "secure_url": m.secure_url}), 201
