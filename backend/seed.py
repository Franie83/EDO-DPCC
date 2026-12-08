from app.models import db, User, Organisation, FeeItem, FeeTier, SourceDocument, DocumentChunk, Payment, Page, utcnow
from app.services.security import hash_password


def seed_demo_data():
    if FeeItem.query.first():
        return

    org = Organisation(
        name="Benin Digital Ventures Ltd", rc_number="RC-1849201", sector="Fintech & Digital Services",
        website="https://benindigital.ng", number_of_staff=35, number_of_data_subjects=42000,
        profile={
            "controller_type": "Both",
            "data_collected": ["Name", "Email", "Phone", "BVN", "NIN", "Financial"],
            "storage_location": "Nigeria & EU Cloud",
            "cross_border": True,
            "dpo_name": "Osagie Ighodaro",
            "dpo_email": "dpo@benintech.ng"
        }
    )
    db.session.add(org)
    db.session.flush()

    db.session.add(User(email="admin@edodida.edo.gov.ng", password_hash=hash_password("EdoAdmin!2026"), role="super_admin"))
    db.session.add(User(email="dpo@benintech.ng", password_hash=hash_password("BeninDpo!2026"), role="org_user", org_id=org.id))

    default_tiers = [
        (1, 10, 50000, "1 - 10 staff (Micro)"),
        (11, 50, 100000, "11 - 50 staff (Small)"),
        (51, 200, 250000, "51 - 200 staff (Medium)"),
        (201, 500, 500000, "201 - 500 staff (Mid-Large)"),
        (501, 1000, 1000000, "501 - 1000 staff (Enterprise)"),
        (1001, None, 1500000, "1000+ staff (Large / MDA)"),
    ]

    full_pack = FeeItem(name="Full Compliance Pack", description="External Privacy Policy + Internal Policy + NDPA Assessment", base_price=50000, pricing_type="staff_based", applies_to="Both")
    assessment_fee = FeeItem(name="NDPA Compliance Assessment", description="Clause-by-clause NDPA 2023 & NDPC GAID audit", base_price=50000, pricing_type="staff_based", applies_to="Assessment")
    ext_policy_fee = FeeItem(name="External Privacy Policy Generation", description="Tailored NDPA Sec 25 public privacy notice", base_price=50000, pricing_type="fixed", applies_to="Policy Generation")
    db.session.add_all([full_pack, assessment_fee, ext_policy_fee])
    db.session.flush()

    for item in [full_pack, assessment_fee]:
        for mn, mx, price, label in default_tiers:
            db.session.add(FeeTier(fee_item_id=item.id, min_staff=mn, max_staff=mx, price=price, label=label))

    db.session.add(Payment(
        org_id=org.id, fee_item_id=full_pack.id, staff_count_snapshot=35, tier_snapshot="11 - 50 staff (Small)",
        amount=100000, vat=7500, total_amount=107500, currency="NGN", payment_provider="mock",
        reference="MOCK-SEED01", status="success", paid_at=utcnow()
    ))

    ndpa = SourceDocument(title="Nigeria Data Protection Act (NDPA) 2023", doc_type="NDPA_2023", cloudinary_url="https://res.cloudinary.com/edo-mcde-demo/raw/upload/ndpa_2023.pdf", public_id="copilot/source_docs/ndpa_2023", version="2023.1")
    db.session.add(ndpa)
    db.session.flush()
    db.session.add(DocumentChunk(source_document_id=ndpa.id, section_ref="NDPA Section 24", content="Data controllers and processors shall process personal data fairly, lawfully, transparently, for specified explicit purposes, and with data minimisation and retention limits."))
    db.session.add(DocumentChunk(source_document_id=ndpa.id, section_ref="NDPA Section 25", content="Before collecting personal data directly, the controller shall inform the data subject of identity, DPO contact, purpose, lawful basis, recipients, retention period, and rights including complaint to NDPC."))
    db.session.add(DocumentChunk(source_document_id=ndpa.id, section_ref="NDPA Section 40", content="Personal data breaches likely to result in risk to rights and freedoms must be notified to the Nigeria Data Protection Commission within 72 hours."))
    db.session.add(DocumentChunk(source_document_id=ndpa.id, section_ref="NDPA Section 43", content="Cross-border transfers require adequacy determination, standard contractual clauses, or binding corporate rules approved by NDPC."))

    db.session.commit()
