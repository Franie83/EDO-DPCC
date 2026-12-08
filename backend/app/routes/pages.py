from flask import Blueprint, request, jsonify
from app.models import db, Page, PageVersion, Organisation, Policy, Assessment, User
from app.services.security import require_role, log_audit

pages_bp = Blueprint("pages", __name__, url_prefix="/api/pages")


@pages_bp.get("/stats")
def public_stats():
    total_orgs = Organisation.query.count()
    total_policies = Policy.query.count()
    assessments = Assessment.query.all()
    avg_score = round(sum(a.overall_score for a in assessments) / len(assessments), 1) if assessments else 84
    return jsonify({"total_orgs": total_orgs, "total_policies": total_policies, "avg_score": avg_score})


@pages_bp.get("/")
def list_pages():
    pages = Page.query.order_by(Page.menu_order.asc()).all()
    return jsonify([
        {"id": p.id, "slug": p.slug, "title": p.title, "status": p.status, "show_in_menu": p.show_in_menu, "menu_order": p.menu_order}
        for p in pages
    ])


@pages_bp.get("/<path:slug>")
def get_page(slug: str):
    clean_slug = "/" + slug.lstrip("/")
    page = Page.query.filter_by(slug=clean_slug).first()
    if not page:
        return jsonify({"error": "Page not found"}), 404
    return jsonify({
        "id": page.id, "slug": page.slug, "title": page.title,
        "seo_title": page.seo_title, "meta_description": page.meta_description,
        "og_image_url": page.og_image_url, "status": page.status,
        "blocks": page.published_blocks if page.status == "published" else page.blocks,
        "draft_blocks": page.blocks,
    })


@pages_bp.post("/")
@require_role("super_admin")
def save_page(user: User):
    data = request.get_json() or {}
    slug = "/" + (data.get("slug") or "").lstrip("/")
    page = Page.query.filter_by(slug=slug).first() or Page(slug=slug)
    page.title = data.get("title", "Untitled Page")
    page.seo_title = data.get("seo_title")
    page.meta_description = data.get("meta_description")
    page.og_image_url = data.get("og_image_url")
    page.show_in_menu = bool(data.get("show_in_menu", True))
    page.menu_order = int(data.get("menu_order", 0))
    page.blocks = data.get("blocks", [])
    if data.get("publish"):
        page.status = "published"
        page.published_blocks = page.blocks
    db.session.add(page)
    db.session.flush()

    ver_num = PageVersion.query.filter_by(page_id=page.id).count() + 1
    db.session.add(PageVersion(page_id=page.id, version_number=ver_num, blocks=page.blocks, created_by=user.id))
    db.session.commit()
    log_audit("pages.save", user.id, {"slug": page.slug, "status": page.status})
    return jsonify({"id": page.id, "slug": page.slug, "status": page.status})
