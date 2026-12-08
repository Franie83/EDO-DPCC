from datetime import datetime, timedelta, timezone
from flask import Blueprint, request, jsonify
from flask_jwt_extended import (
    create_access_token, create_refresh_token, get_jwt_identity,
    jwt_required, set_refresh_cookies, unset_jwt_cookies
)
from app.models import db, User, Organisation
from app.services.security import (
    hash_password, verify_password, validate_password_strength, log_audit, require_role
)

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


@auth_bp.post("/register")
def register():
    data = request.get_json() or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    org_name = (data.get("org_name") or "").strip()
    staff = max(1, int(data.get("number_of_staff") or 1))

    if not email or not org_name:
        return jsonify({"error": "Email and organisation name are required."}), 400
    ok, msg = validate_password_strength(password)
    if not ok:
        return jsonify({"error": msg}), 400
    if User.query.filter_by(email=email).first():
        return jsonify({"error": "An account with this email already exists."}), 409

    org = Organisation(name=org_name, number_of_staff=staff, profile={"contact_email": email})
    db.session.add(org)
    db.session.flush()

    user = User(email=email, password_hash=hash_password(password), role="org_user", org_id=org.id)
    db.session.add(user)
    db.session.commit()
    log_audit("auth.register", user.id, {"org_id": org.id})

    access_token = create_access_token(identity=str(user.id))
    refresh_token = create_refresh_token(identity=str(user.id))
    resp = jsonify({"access_token": access_token, "user": {"id": user.id, "email": user.email, "role": user.role, "org_id": user.org_id}})
    set_refresh_cookies(resp, refresh_token)
    return resp, 201


@auth_bp.post("/login")
def login():
    data = request.get_json() or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    user = User.query.filter_by(email=email).first()
    now = datetime.now(timezone.utc)

    if user and user.locked_until and user.locked_until > now:
        return jsonify({"error": "Account temporarily locked due to failed attempts. Try again in 15 minutes."}), 429

    if not user or not verify_password(password, user.password_hash):
        if user:
            user.failed_login_attempts += 1
            if user.failed_login_attempts >= 5:
                user.locked_until = now + timedelta(minutes=15)
            db.session.commit()
        log_audit("auth.login_failed", user.id if user else None, {"email": email})
        return jsonify({"error": "Invalid email or password."}), 401

    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login = now
    db.session.commit()
    log_audit("auth.login_success", user.id)

    access_token = create_access_token(identity=str(user.id))
    refresh_token = create_refresh_token(identity=str(user.id))
    resp = jsonify({"access_token": access_token, "user": {"id": user.id, "email": user.email, "role": user.role, "org_id": user.org_id}})
    set_refresh_cookies(resp, refresh_token)
    return resp


@auth_bp.post("/refresh")
@jwt_required(refresh=True)
def refresh():
    uid = get_jwt_identity()
    access_token = create_access_token(identity=str(uid))
    refresh_token = create_refresh_token(identity=str(uid))
    resp = jsonify({"access_token": access_token})
    set_refresh_cookies(resp, refresh_token)
    return resp


@auth_bp.post("/logout")
def logout():
    resp = jsonify({"message": "Logged out"})
    unset_jwt_cookies(resp)
    return resp


@auth_bp.get("/me")
@require_role("super_admin", "org_user")
def me(user: User):
    return jsonify({"id": user.id, "email": user.email, "role": user.role, "org_id": user.org_id})
