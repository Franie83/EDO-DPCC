import hashlib
import hmac
import uuid
import requests
from flask import current_app
from app.models import db, FeeItem, FeeTier, Organisation, Payment, utcnow


def calculate_fee_for_org(org: Organisation, fee_item: FeeItem) -> dict:
    staff = max(1, int(org.number_of_staff or 1))
    tier_matched = "Fixed Rate"
    amount = fee_item.base_price

    if org.fee_override_amount is not None:
        amount = org.fee_override_amount
        tier_matched = f"Admin Override ({org.fee_override_reason or 'Approved'})"
    elif fee_item.pricing_type == "staff_based":
        tiers = sorted(fee_item.tiers, key=lambda t: t.min_staff)
        matched = None
        for t in tiers:
            if t.min_staff <= staff and (t.max_staff is None or staff <= t.max_staff):
                matched = t
                break
        if not matched and tiers:
            matched = tiers[-1]
        if matched:
            amount = matched.price
            tier_matched = matched.label

    vat_enabled = current_app.config.get("ENABLE_VAT", True)
    vat_rate = current_app.config.get("VAT_RATE", 0.075)
    vat = int(round(amount * vat_rate)) if vat_enabled else 0
    total = amount + vat

    return {
        "fee_item_id": fee_item.id,
        "fee_item": fee_item.name,
        "pricing_type": fee_item.pricing_type,
        "staff_count": staff,
        "tier_matched": tier_matched,
        "amount": amount,
        "vat": vat,
        "total_amount": total,
        "currency": "NGN",
        "breakdown": f"Base: NGN {amount:,} ({tier_matched}) + VAT: NGN {vat:,} = Total: NGN {total:,}",
    }


def initialize_payment(org: Organisation, email: str, fee_item: FeeItem, simulate_fail: bool = False) -> dict:
    mode = current_app.config.get("PAYMENT_MODE", "mock")
    calc = calculate_fee_for_org(org, fee_item)

    if mode == "mock":
        ref = f"MOCK-{uuid.uuid4().hex[:8].upper()}"
        status = "failed" if simulate_fail else "success"
        payment = Payment(
            org_id=org.id,
            fee_item_id=fee_item.id,
            staff_count_snapshot=calc["staff_count"],
            tier_snapshot=calc["tier_matched"],
            amount=calc["amount"],
            vat=calc["vat"],
            total_amount=calc["total_amount"],
            currency="NGN",
            payment_provider="mock",
            reference=ref,
            status=status,
            paid_at=utcnow() if status == "success" else None,
        )
        db.session.add(payment)
        db.session.commit()
        return {"mode": "mock", "status": status, "reference": ref, "payment": payment, "breakdown": calc}

    # Paystack Production Flow
    ref = f"EDO-{uuid.uuid4().hex[:10].upper()}"
    secret = current_app.config.get("PAYSTACK_SECRET_KEY", "")
    headers = {"Authorization": f"Bearer {secret}", "Content-Type": "application/json"}
    payload = {
        "email": email,
        "amount": calc["total_amount"] * 100,  # Kobo
        "currency": "NGN",
        "reference": ref,
        "metadata": {
            "org_id": org.id,
            "fee_item_id": fee_item.id,
            "staff_count": calc["staff_count"],
        },
    }
    resp = requests.post("https://api.paystack.co/transaction/initialize", json=payload, headers=headers, timeout=15)
    data = resp.json()
    if not resp.ok or not data.get("status"):
        raise ValueError(data.get("message", "Paystack initialization failed"))

    auth_data = data["data"]
    payment = Payment(
        org_id=org.id,
        fee_item_id=fee_item.id,
        staff_count_snapshot=calc["staff_count"],
        tier_snapshot=calc["tier_matched"],
        amount=calc["amount"],
        vat=calc["vat"],
        total_amount=calc["total_amount"],
        currency="NGN",
        payment_provider="paystack",
        reference=ref,
        status="pending",
        paystack_access_code=auth_data.get("access_code"),
    )
    db.session.add(payment)
    db.session.commit()
    return {
        "mode": "paystack",
        "authorization_url": auth_data.get("authorization_url"),
        "access_code": auth_data.get("access_code"),
        "reference": ref,
        "breakdown": calc,
    }


def verify_paystack_signature(raw_body: bytes, signature: str) -> bool:
    secret = current_app.config.get("PAYSTACK_SECRET_KEY", "").encode("utf-8")
    digest = hmac.new(secret, raw_body, hashlib.sha512).hexdigest()
    return hmac.compare_digest(digest, signature or "")
