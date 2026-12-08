from datetime import datetime, timezone
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


def utcnow():
    return datetime.now(timezone.utc)


class User(db.Model):
    __tablename__ = "users"
    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(32), nullable=False, default="org_user")  # super_admin | org_user
    org_id = db.Column(db.Integer, db.ForeignKey("organisations.id", ondelete="SET NULL"), nullable=True)
    is_active = db.Column(db.Boolean, default=True, nullable=False)
    failed_login_attempts = db.Column(db.Integer, default=0, nullable=False)
    locked_until = db.Column(db.DateTime(timezone=True), nullable=True)
    last_login = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)


class Organisation(db.Model):
    __tablename__ = "organisations"
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(255), nullable=False)
    rc_number = db.Column(db.String(64), nullable=True)
    sector = db.Column(db.String(128), nullable=True)
    website = db.Column(db.String(255), nullable=True)
    profile = db.Column(db.JSON, default=dict, nullable=False)
    number_of_staff = db.Column(db.Integer, default=1, nullable=False)
    number_of_data_subjects = db.Column(db.Integer, default=0, nullable=False)
    logo_url = db.Column(db.String(512), nullable=True)
    dpo_contact_encrypted = db.Column(db.Text, nullable=True)
    fee_override_amount = db.Column(db.Integer, nullable=True)
    fee_override_reason = db.Column(db.String(512), nullable=True)
    erasure_requested_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class SourceDocument(db.Model):
    __tablename__ = "source_documents"
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(255), nullable=False)
    doc_type = db.Column(db.String(64), nullable=False)  # NDPA_2023 | NDPC_GAID | GUIDELINE
    cloudinary_url = db.Column(db.String(512), nullable=False)
    public_id = db.Column(db.String(255), nullable=False)
    version = db.Column(db.String(32), nullable=False, default="1.0")
    uploaded_by = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=True)
    is_active = db.Column(db.Boolean, default=True, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)


class DocumentChunk(db.Model):
    __tablename__ = "document_chunks"
    id = db.Column(db.Integer, primary_key=True)
    source_document_id = db.Column(db.Integer, db.ForeignKey("source_documents.id", ondelete="CASCADE"), nullable=False)
    section_ref = db.Column(db.String(128), nullable=False)
    content = db.Column(db.Text, nullable=False)
    embedding = db.Column(db.JSON, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)


class Policy(db.Model):
    __tablename__ = "policies"
    id = db.Column(db.Integer, primary_key=True)
    org_id = db.Column(db.Integer, db.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    policy_type = db.Column(db.String(32), nullable=False)  # external | internal
    title = db.Column(db.String(255), nullable=False)
    content_html = db.Column(db.Text, nullable=False)
    citations = db.Column(db.JSON, default=list)
    version = db.Column(db.Integer, default=1, nullable=False)
    cloudinary_pdf_url = db.Column(db.String(512), nullable=True)
    cloudinary_pdf_public_id = db.Column(db.String(255), nullable=True)
    cloudinary_docx_url = db.Column(db.String(512), nullable=True)
    cloudinary_docx_public_id = db.Column(db.String(255), nullable=True)
    status = db.Column(db.String(32), default="draft", nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)


class Assessment(db.Model):
    __tablename__ = "assessments"
    id = db.Column(db.Integer, primary_key=True)
    org_id = db.Column(db.Integer, db.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    document_name = db.Column(db.String(255), nullable=False)
    policy_type = db.Column(db.String(32), nullable=False)
    source_file_url = db.Column(db.String(512), nullable=True)
    source_public_id = db.Column(db.String(255), nullable=True)
    extracted_text = db.Column(db.Text, nullable=True)
    overall_score = db.Column(db.Integer, nullable=False, default=0)
    grade = db.Column(db.String(64), nullable=False)
    domain_scores = db.Column(db.JSON, default=dict, nullable=False)
    gaps = db.Column(db.JSON, default=list, nullable=False)
    clause_comparisons = db.Column(db.JSON, default=list, nullable=False)
    remediation = db.Column(db.JSON, default=dict, nullable=False)
    report_pdf_url = db.Column(db.String(512), nullable=True)
    fixed_policy_id = db.Column(db.Integer, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)


class Page(db.Model):
    __tablename__ = "pages"
    id = db.Column(db.Integer, primary_key=True)
    slug = db.Column(db.String(128), unique=True, nullable=False, index=True)
    title = db.Column(db.String(255), nullable=False)
    seo_title = db.Column(db.String(255), nullable=True)
    meta_description = db.Column(db.String(512), nullable=True)
    og_image_url = db.Column(db.String(512), nullable=True)
    status = db.Column(db.String(32), default="draft", nullable=False)  # draft | published | scheduled
    scheduled_at = db.Column(db.DateTime(timezone=True), nullable=True)
    show_in_menu = db.Column(db.Boolean, default=True, nullable=False)
    menu_order = db.Column(db.Integer, default=0, nullable=False)
    blocks = db.Column(db.JSON, default=list, nullable=False)
    published_blocks = db.Column(db.JSON, default=list, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class PageVersion(db.Model):
    __tablename__ = "page_versions"
    id = db.Column(db.Integer, primary_key=True)
    page_id = db.Column(db.Integer, db.ForeignKey("pages.id", ondelete="CASCADE"), nullable=False)
    version_number = db.Column(db.Integer, nullable=False)
    blocks = db.Column(db.JSON, nullable=False)
    created_by = db.Column(db.Integer, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)


class Media(db.Model):
    __tablename__ = "media"
    id = db.Column(db.Integer, primary_key=True)
    filename = db.Column(db.String(255), nullable=False)
    secure_url = db.Column(db.String(512), nullable=False)
    public_id = db.Column(db.String(255), nullable=False)
    mime_type = db.Column(db.String(64), nullable=False)
    size_bytes = db.Column(db.Integer, default=0)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)


class FeeItem(db.Model):
    __tablename__ = "fee_items"
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(255), nullable=False)
    description = db.Column(db.Text, nullable=True)
    base_price = db.Column(db.Integer, nullable=False, default=50000)
    pricing_type = db.Column(db.String(32), nullable=False, default="staff_based")  # fixed | staff_based
    is_active = db.Column(db.Boolean, default=True, nullable=False)
    applies_to = db.Column(db.String(64), nullable=False, default="Both")  # Assessment | Policy Generation | Both | Subscription
    created_by = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=True)
    tiers = db.relationship("FeeTier", backref="fee_item", cascade="all, delete-orphan", lazy=True)


class FeeTier(db.Model):
    __tablename__ = "fee_tiers"
    id = db.Column(db.Integer, primary_key=True)
    fee_item_id = db.Column(db.Integer, db.ForeignKey("fee_items.id", ondelete="CASCADE"), nullable=False)
    min_staff = db.Column(db.Integer, nullable=False)
    max_staff = db.Column(db.Integer, nullable=True)  # None = 1000+ open ended
    price = db.Column(db.Integer, nullable=False)
    label = db.Column(db.String(128), nullable=False)


class Payment(db.Model):
    __tablename__ = "payments"
    id = db.Column(db.Integer, primary_key=True)
    org_id = db.Column(db.Integer, db.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    fee_item_id = db.Column(db.Integer, db.ForeignKey("fee_items.id"), nullable=False)
    staff_count_snapshot = db.Column(db.Integer, nullable=False)
    tier_snapshot = db.Column(db.String(128), nullable=False)
    amount = db.Column(db.Integer, nullable=False)
    vat = db.Column(db.Integer, nullable=False, default=0)
    total_amount = db.Column(db.Integer, nullable=False)
    currency = db.Column(db.String(8), default="NGN", nullable=False)
    payment_provider = db.Column(db.String(32), nullable=False)  # mock | paystack
    reference = db.Column(db.String(128), unique=True, nullable=False, index=True)
    status = db.Column(db.String(32), default="pending", nullable=False)  # pending | success | failed | refunded
    paid_at = db.Column(db.DateTime(timezone=True), nullable=True)
    paystack_access_code = db.Column(db.String(128), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)


class Subscription(db.Model):
    __tablename__ = "subscriptions"
    id = db.Column(db.Integer, primary_key=True)
    org_id = db.Column(db.Integer, db.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False)
    plan = db.Column(db.String(128), nullable=False)
    status = db.Column(db.String(32), default="active", nullable=False)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=True)


class AuditLog(db.Model):
    __tablename__ = "audit_logs"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, nullable=True)
    action = db.Column(db.String(128), nullable=False)
    ip_address = db.Column(db.String(64), nullable=True)
    user_agent = db.Column(db.String(512), nullable=True)
    details = db.Column(db.JSON, default=dict)
    timestamp = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
