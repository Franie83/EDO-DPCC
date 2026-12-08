# Security Architecture & Controls
**Data Protection Compliance Co-Pilot — Edo State Ministry of Communication and Digital Economy (MCDE / EDODiDA)**

## 1. Authentication & Access Control
- **Password Hashing**: `bcrypt` with 12 salt rounds on all user credentials.
- **Password Complexity**: Minimum 8 characters requiring uppercase, lowercase, numeric digit, and special symbol.
- **Session & Token Lifecycle**: Short-lived 15-minute JWT access tokens paired with 7-day `HttpOnly` refresh cookies (`SameSite=Strict` in production, `SameSite=None; Secure; Partitioned` in embedded preview).
- **Brute-Force Protection**: Account lockout for 15 minutes after 5 consecutive failed login attempts; rate limiting at 10 req/min on login and 100 req/min on general routes.
- **Role-Based Access Control & IDOR Prevention**: Every protected route verifies role (`super_admin` vs `org_user`) and enforces `current_user.org_id == resource.org_id` ownership checks.

## 2. Input Validation, Database & XSS Defense
- **Parameterized ORM / SQL**: Zero string-concatenated SQL; SQLAlchemy ORM in Flask and prepared `node:sqlite` statements in the Express runtime.
- **HTML Sanitization**: All generated or edited policy HTML and custom content passes through Bleach (Flask) / DOMPurify allowlist sanitization before persistence and rendering.
- **No Dynamic Code Execution**: Zero `eval`, `exec`, `pickle`, or `shell: true` subprocess invocations.
- **SSRF Protection**: Outbound calls restricted to HTTPS allowlisted hosts (`api.paystack.co`, `api.cloudinary.com`, `generativelanguage.googleapis.com`), blocking private/loopback/metadata IP ranges.

## 3. File Upload & Media Security
- **Allowed Types & Size Limits**: Strictly PDF/DOCX up to 10 MB for policies/source docs, and PNG/JPG/WEBP up to 5 MB for media assets.
- **Magic-Byte Verification & Traversal Defense**: Validates magic bytes (`%PDF-`, `PK\x03\x04`, PNG/JPEG/RIFF headers), rejects executable headers (`MZ`, `\x7fELF`), strips directory traversal (`../`), and assigns random UUID `public_id` values.
- **Cloudinary Delivery**: Private generated policies use `authenticated` delivery type; Cloudinary API secrets remain strictly server-side.

## 4. Payment & Fee Integrity
- **Backend Fee Recalculation**: Checkout never trusts client-supplied totals. All amounts are recalculated server-side from `FeeItem`, `FeeTier`, `org.number_of_staff`, admin override rules, and configured VAT.
- **Paystack Webhook & Verification**: Verifies `X-Paystack-Signature` using HMAC-SHA512 over raw request payload and verifies `amount == expected_total * 100` idempotently by unique reference.
- **Mode Separation**: Mock payments (`MOCK-XXXXXX`) are tagged `payment_provider=mock` and segregated from Paystack production revenue totals.

## 5. Data Protection & NDPA Alignment
- **Encryption at Rest**: Sensitive DPO contact and identifier fields encrypted with Fernet AES-256 (`FERNET_ENCRYPTION_KEY`).
- **PII Stripping Before AI**: Email addresses, Nigerian phone numbers, and 11-digit BVN/NIN patterns are redacted before invoking Gemini models.
- **Audit Logging & Right to Erasure**: Every security, payment, override, policy, and assessment action logs IP address, user-agent, and timestamp. `DELETE /api/org/me` executes full erasure across database records and Cloudinary assets.
- **Security Headers**: Enforces `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` (in standalone production), `Strict-Transport-Security`, `Referrer-Policy`, and suppresses `Server` header.
