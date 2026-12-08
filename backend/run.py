from app import create_app
from app.models import db
from seed import seed_demo_data

app = create_app()

if __name__ == "__main__":
    with app.app_context():
        db.create_all()
        seed_demo_data()
    app.run(host="0.0.0.0", port=5000, debug=False)
