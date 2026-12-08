from flask import Blueprint, request, jsonify
from app.models import db, FeeItem, FeeTier, Organisation, User
from app.services.security import require_role, log_audit
from app.services.payment_service import calculate_fee_for_org

pricing_bp = Blueprint("pricing", __name__, url_prefix="/api/pricing")


@pricing_bp.get("/fee-items")
def list_fee_items():
    items = FeeItem.query.filter_by(is_active=True).all()
    return jsonify([
        {
            "id": f.id, "name": f.name, "description": f.description, "base_price": f.base_price,
            "pricing_type": f.pricing_type, "applies_to": f.applies_to, "is_active": f.is_active,
            "tiers": [
                {"id": t.id, "min_staff": t.min_staff, "max_staff": t.max_staff, "price": t.price, "label": t.label}
                for t in sorted(f.tiers, key=lambda x: x.min_staff)
            ]
        }
        for f in items
    ])


@pricing_bp.post("/fee-items")
@require_role("super_admin")
def create_fee_item(user: User):
    data = request.get_json() or {}
    tiers_data = sorted(data.get("tiers", []), key=lambda t: int(t["min_staff"]))
    for i in range(len(tiers_data) - 1):
        curr_max = tiers_data[i].get("max_staff")
        if curr_max is None or int(curr_max) >= int(tiers_data[i + 1]["min_staff"]):
            return jsonify({"error": "Staff pricing tiers must not overlap."}), 400

    item = FeeItem(
        name=data["name"], description=data.get("description", ""),
        base_price=int(data.get("base_price", 50000)),
        pricing_type=data.get("pricing_type", "staff_based"),
        applies_to=data.get("applies_to", "Both"),
        is_active=bool(data.get("is_active", True)),
        created_by=user.id
    )
    db.session.add(item)
    db.session.flush()
    for t in tiers_data:
        db.session.add(FeeTier(
            fee_item_id=item.id, min_staff=int(t["min_staff"]),
            max_staff=int(t["max_staff"]) if t.get("max_staff") is not None else None,
            price=int(t["price"]), label=t["label"]
        ))
    db.session.commit()
    log_audit("pricing.create_fee_item", user.id, {"fee_item_id": item.id})
    return jsonify({"id": item.id, "name": item.name}), 201


@pricing_bp.post("/calculate")
def calculate_price():
    data = request.get_json() or {}
    fee_item = db.session.get(FeeItem, data.get("fee_item_id"))
    if not fee_item:
        return jsonify({"error": "Fee item not found"}), 404

    if data.get("org_id"):
        org = db.session.get(Organisation, data["org_id"])
        if not org:
            return jsonify({"error": "Organisation not found"}), 404
    else:
        org = Organisation(name="Estimator", number_of_staff=max(1, int(data.get("staff_count", 1))))

    return jsonify(calculate_fee_for_org(org, fee_item))
