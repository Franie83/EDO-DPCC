from flask import Flask, jsonify
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from flask_migrate import Migrate
from app.config import Config
from app.models import db
from app.services.security import apply_security_headers
from app.routes.auth import auth_bp
from app.routes.admin import admin_bp
from app.routes.policies import policies_bp
from app.routes.assessments import assessments_bp
from app.routes.pages import pages_bp
from app.routes.media import media_bp
from app.routes.pricing import pricing_bp
from app.routes.payments import payments_bp


def create_app() -> Flask:
    app = Flask(__name__)
    app.config.from_object(Config)

    db.init_app(app)
    Migrate(app, db)
    JWTManager(app)
    CORS(app, origins=app.config["CORS_ALLOWED_ORIGINS"], supports_credentials=True)
    Limiter(get_remote_address, app=app, default_limits=["100 per minute"])

    app.register_blueprint(auth_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(policies_bp)
    app.register_blueprint(assessments_bp)
    app.register_blueprint(pages_bp)
    app.register_blueprint(media_bp)
    app.register_blueprint(pricing_bp)
    app.register_blueprint(payments_bp)

    @app.after_request
    def _headers(resp):
        return apply_security_headers(resp)

    @app.get("/api/health")
    def health():
        return jsonify({"status": "ok", "service": "Edo State Data Protection Compliance Co-Pilot"})

    return app
