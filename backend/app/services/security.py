import os
import re
import ipaddress
from urllib.parse import urlparse
from functools import wraps
import bcrypt
import bleach
from cryptography.fernet import Fernet
from flask import request, jsonify, current_app
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request
from app.models import db, AuditLog, User

ALLOWED_HTML_TAGS = [
    "h1", "h2", "h3", "h4", "p", "ul", "ol", "li", "strong", "em",
    "blockquote", "table", "thead", "tbody", "tr", "th", "td", "br", "hr", "span", "div"
]
ALLOWED_HTML_ATTRS = {"*": ["class"], "span": ["data-citation"]}

MAGIC_SIGNATURES = {
    "pdf": [b"%PDF-"],
    "docx": [b"PK\x03\x04"],
    "png": [b"\x89PNG\r\n\x1a\n"],
    "jpg": [b"\xff\xd8\xff"],
    "webp": [b"RIFF"],
}

ALLOWED_OUTBOUND_HOSTS = {"api.paystack.co", "api.cloudinary.com", "generativelanguage.googleapis.com"}


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))


def validate_password_strength(password: str) -> tuple[bool, str]:
    if len(password) < 8:
        return False, "Password must be at least 8 characters."
    if not re.search(r"[A-Z]", password):
        return False, "Password must include an uppercase letter."
    if not re.search(r"[a-z]", password):
        return False, "Password must include a lowercase letter."
    if not re.search(r"\d", password):
        return False, "Password must include a number."
    if not re.search(r"[^A-Za-z0-9]", password):
        return False, "Password must include a special symbol."
    return True, "OK"


def sanitize_html(raw_html: str) -> str:
    return bleach.clean(raw_html or "", tags=ALLOWED_HTML_TAGS, attributes=ALLOWED_HTML_ATTRS, strip=True)


def _get_fernet() -> Fernet | None:
    key = current_app.config.get("FERNET_ENCRYPTION_KEY") or os.getenv("FERNET_ENCRYPTION_KEY")
    if not key:
        return None
    return Fernet(key.encode("utf-8") if isinstance(key, str) else key)


def encrypt_sensitive(value: str) -> str:
    f = _get_fernet()
    if not f or not value:
        return value
    return f.encrypt(value.encode("utf-8")).decode("utf-8")


def decrypt_sensitive(token: str) -> str:
    f = _get_fernet()
    if not f or not token:
        return token
    return f.decrypt(token.encode("utf-8")).decode("utf-8")


def strip_pii(text: str) -> str:
    text = re.sub(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", "[EMAIL_REDACTED]", text)
    text = re.sub(r"\b(\+?234|0)[789][01]\d{8}\b", "[PHONE_REDACTED]", text)
    text = re.sub(r"\b\d{11}\b", "[ID_NUMBER_REDACTED]", text)
    return text


def validate_file_upload(file_storage, allowed_exts: set[str], max_bytes: int) -> tuple[bool, str, bytes]:
    filename = os.path.basename(file_storage.filename or "")
    if ".." in filename or "/" in filename or "\\" in filename:
        return False, "Invalid filename.", b""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in allowed_exts:
        return False, f"File extension .{ext} not permitted.", b""
    data = file_storage.read()
    if len(data) > max_bytes:
        return False, "File exceeds maximum allowed size.", b""
    signatures = MAGIC_SIGNATURES.get(ext, [])
    if signatures and not any(data.startswith(sig) for sig in signatures):
        return False, "File signature does not match declared file type.", b""
    if b"MZ" == data[:2] or b"\x7fELF" == data[:4]:
        return False, "Executable payloads are strictly prohibited.", b""
    return True, ext, data


def validate_outbound_url(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme != "https":
        return False
    if parsed.hostname not in ALLOWED_OUTBOUND_HOSTS:
        return False
    try:
        ip = ipaddress.ip_address(parsed.hostname)
        if ip.is_private or ip.is_loopback or ip.is_link_local:
            return False
    except ValueError:
        pass
    return True


def log_audit(action: str, user_id: int | None = None, details: dict | None = None):
    entry = AuditLog(
        user_id=user_id,
        action=action,
        ip_address=request.headers.get("X-Forwarded-For", request.remote_addr),
        user_agent=(request.headers.get("User-Agent") or "")[:500],
        details=details or {},
    )
    db.session.add(entry)
    db.session.commit()


def require_role(*roles: str):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            verify_jwt_in_request()
            uid = int(get_jwt_identity())
            user = db.session.get(User, uid)
            if not user or not user.is_active:
                return jsonify({"error": "Authentication required."}), 401
            if roles and user.role not in roles:
                return jsonify({"error": "Insufficient permissions."}), 403
            return fn(user, *args, **kwargs)
        return wrapper
    return decorator


def apply_security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' https://res.cloudinary.com data:; "
        "script-src 'self' https://js.paystack.co; style-src 'self' 'unsafe-inline'; "
        "connect-src 'self' https://api.paystack.co;"
    )
    response.headers.pop("Server", None)
    return response
