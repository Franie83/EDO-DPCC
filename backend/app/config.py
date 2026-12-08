import os
from datetime import timedelta
from dotenv import load_dotenv

load_dotenv()


def _normalize_db_url(url: str) -> str:
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql://", 1)
    return url


class Config:
    DEBUG = os.getenv("DEBUG", "False").lower() == "true"
    SECRET_KEY = os.getenv("SECRET_KEY", os.urandom(32).hex())
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", os.urandom(32).hex())

    raw_db = os.getenv("DATABASE_URL", "sqlite:///copilot.db")
    SQLALCHEMY_DATABASE_URI = _normalize_db_url(raw_db)
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
        "pool_recycle": 300,
    }

    # JWT Configuration (15 min access, 7 day httpOnly refresh cookie)
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(minutes=15)
    JWT_REFRESH_TOKEN_EXPIRES = timedelta(days=7)
    JWT_TOKEN_LOCATION = ["headers", "cookies"]
    JWT_COOKIE_SECURE = not DEBUG
    JWT_COOKIE_HTTPONLY = True
    JWT_COOKIE_SAMESITE = "Strict" if not DEBUG else "Lax"
    JWT_COOKIE_CSRF_PROTECT = True

    # CORS Allowlist
    CORS_ALLOWED_ORIGINS = [
        o.strip()
        for o in os.getenv("CORS_ALLOWED_ORIGINS", "http://localhost:3000").split(",")
        if o.strip()
    ]

    # Cloudinary
    CLOUDINARY_URL = os.getenv("CLOUDINARY_URL", "")

    # Payment
    PAYMENT_MODE = os.getenv("PAYMENT_MODE", "mock").lower()
    PAYSTACK_PUBLIC_KEY = os.getenv("PAYSTACK_PUBLIC_KEY", "")
    PAYSTACK_SECRET_KEY = os.getenv("PAYSTACK_SECRET_KEY", "")
    ENABLE_VAT = os.getenv("ENABLE_VAT", "true").lower() == "true"
    VAT_RATE = float(os.getenv("VAT_RATE", "0.075"))

    # File limits
    MAX_CONTENT_LENGTH = 10 * 1024 * 1024  # 10 MB hard cap
    FERNET_ENCRYPTION_KEY = os.getenv("FERNET_ENCRYPTION_KEY", "")
