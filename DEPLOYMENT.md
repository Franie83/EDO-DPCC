# Deployment Guide — Edo State Data Protection Compliance Co-Pilot

## Stack Topology
- **Frontend**: React (Vite + TypeScript + Tailwind) on **Vercel**
- **Backend (Production Python)**: Flask + Gunicorn (`/backend`) on **Render**
- **Database**: **Neon PostgreSQL** (via `DATABASE_URL`)
- **File & Media Storage**: **Cloudinary** (`CLOUDINARY_URL`)
- **Payments**: **Paystack** (`PAYMENT_MODE=paystack`)

## 1. Neon PostgreSQL
1. Create a Neon project and copy the pooled connection string (`postgresql://...?sslmode=require`).
2. Set `DATABASE_URL` in Render environment variables.

## 2. Backend on Render (`/backend`)
1. Root Directory: `backend`
2. Build Command: `pip install -r requirements.txt`
3. Start Command: `gunicorn run:app --bind 0.0.0.0:$PORT --workers 2`
4. Environment variables: `DATABASE_URL`, `JWT_SECRET_KEY`, `FERNET_ENCRYPTION_KEY`, `CLOUDINARY_URL`, `GEMINI_API_KEY`, `PAYMENT_MODE=paystack`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `CORS_ALLOWED_ORIGINS=https://your-vercel-app.vercel.app`, `DEBUG=False`.

## 3. Frontend on Vercel (`/`)
1. Build Command: `npm run build`
2. Output Directory: `dist`
3. Environment variables: `VITE_API_BASE_URL=https://your-render-backend.onrender.com`, `VITE_PAYSTACK_PUBLIC_KEY=pk_live_...`.
