import requests
from flask import Blueprint, request, jsonify, current_app, Response
from app.models import db, Payment, FeeItem, Organisation, User, utcnow
from app.services.security import require_role, log_audit
from app.services.payment_service import initialize_payment, verify_paystack_signature
from app.services.pdf_service import generate_receipt_pdf

payments_bp = Blueprint("payments", __name__, url_prefix="/api/payments")


@payments_bp.get("/")
@require_role("super_admin", "org_user")
def list_payments(user: User):
    q = Payment.query if user.role == "super_admin" else Payment.query.filter_by(org_id=user.org_id)
    rows = q.order_by(Payment.created_at.desc()).all()
    return jsonify([
        {
            "id": p.id, "org_id": p.org_id, "fee_item_id": p.fee_item_id,
            "staff_count_snapshot": p.staff_count_snapshot, "tier_snapshot": p.tier_snapshot,
            "amount": p.amount, "vat": p.vat, "total_amount": p.total_amount, "currency": p.currency,
            "payment_provider": p.payment_provider, "reference": p.reference, "status": p.status,
            "paid_at": p.paid_at.isoformat() if p.paid_at else None
        }
        for p in rows
    ])


@payments_bp.post("/initialize")
@require_role("super_admin", "org_user")
def initialize(user: User):
    data = request.get_json() or {}
    org = db.session.get(Organisation, user.org_id)
    fee_item = db.session.get(FeeItem, data.get("fee_item_id"))
    if not org or not fee_item:
        return jsonify({"error": "Organisation and valid Fee Item required."}), 400
    simulate_fail = bool(data.get("simulate_fail", False))
    result = initialize_payment(org, user.email, fee_item, simulate_fail=simulate_fail)
    log_audit("payments.initialize", user.id, {"reference": result["reference"], "mode": result["mode"]})
    return jsonify({k: v for k, v in result.items() if k != "payment"})


@payments_bp.get("/verify/<reference>")
@require_role("super_admin", "org_user")
def verify(user: User, reference: str):
    payment = Payment.query.filter_by(reference=reference).first()
    if not payment or (user.role != "super_admin" and payment.org_id != user.org_id):
        return jsonify({"error": "Payment record not found"}), 404
    if payment.payment_provider == "mock":
        return jsonify({"status": payment.status, "reference": payment.reference})
    if payment.status == "success":
        return jsonify({"status": "success", "reference": payment.reference})

    secret = current_app.config.get("PAYSTACK_SECRET_KEY", "")
    resp = requests.get(
        f"https://api.paystack.co/transaction/verify/{reference}",
        headers={"Authorization": f"Bearer {secret}"},
        timeout=15,
    )
    pdata = resp.json().get("data", {})
    if pdata.get("status") == "success" and int(pdata.get("amount", 0)) == payment.total_amount * 100:
        payment.status = "success"
        payment.paid_at = utcnow()
        db.session.commit()
        log_audit("payments.verify_success", user.id, {"reference": reference})
    return jsonify({"status": payment.status, "reference": payment.reference})


@payments_bp.post("/webhook")
def paystack_webhook():
    sig = request.headers.get("X-Paystack-Signature", "")
    if not verify_paystack_signature(request.get_data(), sig):
        return jsonify({"error": "Invalid signature"}), 401
    event = request.get_json() or {}
    if event.get("event") == "charge.success":
        ref = event["data"]["reference"]
        payment = Payment.query.filter_by(reference=ref).first()
        if payment and payment.status != "success" and int(event["data"]["amount"]) == payment.total_amount * 100:
            payment.status = "success"
            payment.paid_at = utcnow()
            db.session.commit()
    return jsonify({"received": True})


@payments_bp.get("/<reference>/receipt")
@require_role("super_admin", "org_user")
def receipt_pdf(user: User, reference: str):
    payment = Payment.query.filter_by(reference=reference).first()
    if not payment or (user.role != "super_admin" and payment.org_id != user.org_id):
        return jsonify({"error": "Not found"}), 404
    org = db.session.get(Organisation, payment.org_id)
    pdf = generate_receipt_pdf(org.name, {
        "reference": payment.reference, "tier_snapshot": payment.tier_snapshot,
        "staff_count_snapshot": payment.staff_count_snapshot, "amount": payment.amount,
        "vat": payment.vat, "total_amount": payment.total_amount,
        "status": payment.status, "payment_provider": payment.payment_provider
    })
    return Response(pdf, mimetype="application/pdf")
