# Edo State Data Protection Compliance Co-Pilot

A React/TypeScript and Express application intended to help organisations manage data-protection compliance activities in Edo State.

> **Project status (12 December 2026):** Milestones 7C and 8A have been completed, tested locally, committed and pushed to `main`. Milestone 8B is implemented locally and undergoing final verification. The application has **not** been deployed to production. This README records the current state and the remaining work; it is not a production-readiness declaration.

## Table of contents

- [Product scope](#product-scope)
- [Technology and architecture](#technology-and-architecture)
- [Run locally](#run-locally)
- [Environment and secrets](#environment-and-secrets)
- [Completed work](#completed-work)
- [Current work: Milestone 8B](#current-work-milestone-8b)
- [Outstanding work](#outstanding-work)
- [Verification commands](#verification-commands)
- [Development and Git workflow](#development-and-git-workflow)
- [Important implementation notes](#important-implementation-notes)

## Product scope

The intended compliance workflow is:

**Upload → Assess → Identify gaps → Auto-remediate → Validate → Generate → Monitor**

The application includes organisation-facing compliance functionality and a Super Admin area for platform administration. Its broader features include policy management and assessment, RAG-backed document and clause ingestion, remediation drafts, reassessment, billing and receipts, and administrative management.

### Workflow boundary

There is no DPO approval, DPO review, manual DPO editing, or mandatory DPO role in the product workflow. An organisation's `dpo_email` is contact/profile information only; it must not be turned into an approval workflow.

## Technology and architecture

- React and TypeScript frontend.
- Express and TypeScript backend (`server.ts`).
- SQLite database using Node's synchronous SQLite API (`DatabaseSync`).
- Vite for frontend development and production builds.
- Authentication, organisation-scoped API access, payment integration and RAG-related policy/document workflows.

The backend currently listens on port `3000` (`server.ts`). The package scripts currently include:

| Command | Purpose |
|---|---|
| `npm run dev` | Start the local Express/TypeScript application |
| `npm run start` | Start the application |
| `npm run lint` | Run TypeScript checking (`tsc --noEmit`) |
| `npm run build` | Build the frontend with Vite |
| `npm run preview` | Preview the Vite build |

## Run locally

**Prerequisites:** Node.js and npm.

1. Clone the repository and enter its directory.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Create/configure the local environment file using `.env.example` as the reference. Do not commit `.env` or other files containing credentials.
4. Start the application:

   ```bash
   npm run dev
   ```

5. Open `http://localhost:3000`.

The exact environment variables required depend on the enabled integrations and features. Keep local secrets in `.env`, not in source code or this README.

## Environment and secrets

- `JWT_SECRET_KEY` must be configured with a strong secret. The application now fails closed rather than silently generating an insecure fallback.
- `FERNET_ENCRYPTION_KEY` must be configured. Existing encrypted organisation contact data depends on the current encryption key and key-derivation scheme.
- `PAYSTACK_SECRET_KEY` and the public key are used for Paystack integration as applicable.
- `PAYSTACK_WEBHOOK_SECRET` is the separate signing secret required for Paystack's current `Paystack-Signature` webhook format. It is not interchangeable with `PAYSTACK_SECRET_KEY`.
- Frontend-exposed variables (for example, `VITE_*`) are public to the browser and must never contain private credentials.

### Secret rotation

Before production:
- Rotate the development JWT secret and any provider/API credentials that may have been exposed during development.
- Do **not** simply replace `FERNET_ENCRYPTION_KEY` while encrypted records exist. Changing it without a controlled decrypt/re-encrypt migration can make existing encrypted data unreadable.
- Configure the Paystack webhook signing secret in the deployment environment and verify it with a real, valid signed test webhook before enabling production payment events.

Never paste secret values, passwords, session cookies, API keys or bearer tokens into issue reports, chat, logs or commits.

## Completed work

### Milestone 7C — Super Admin platform management

**Status: completed, locally tested, committed and pushed.**

Commit: `a6ca933` — `Complete super admin platform management`

The work covered Super Admin management workflows including cross-organisation assessment inspection and administration, source document management and clause indexing, media library protections, CMS page archive/restore, pricing content management, and audit-log access.

The user manually tested the delivered administrative workflows and confirmed they behaved as expected.

### Milestone 8A — Authentication and sensitive organisation data

**Status: completed, locally tested, committed and pushed.**

Commit: `1d33bb3` — `Harden authentication and sensitive organisation data`

The work included:
- Removing insecure random fallback secrets and requiring configured security secrets.
- Adding AES-GCM decryption support for protected data.
- Moving the organisation DPO contact email out of plaintext profile JSON into an encrypted database field, with migration and controlled API decryption.
- Updating Super Admin organisation-profile editing to use the organisation-specific admin route.
- Updating navigation/profile handling accordingly.

Migration checks confirmed that migrated profiles no longer contained the DPO email in plaintext and that encrypted contact values had the expected format. Organisation profile save/reload and Super Admin editing were tested successfully.

### Milestone 8B — Payment, audit, refund and tenant-isolation hardening

**Status: implemented locally; final verification incomplete; not yet committed or pushed.**

The local work currently includes:

- **8B.1 — Payment verification:** provider/reference/amount/currency validation and conditional, idempotent payment status updates.
- **8B.2 — Webhook and audit hardening:** signature length checks for the legacy webhook path, payment event validation, conditional updates, and use of Express `req.ip` for IP attribution.
- **8B.3 — Organisation isolation checks:** two organisation accounts authenticated successfully; list endpoints returned organisation-scoped records; tested cross-organisation report, receipt and payment verification access returned `404`.
- **8B.4 — Paystack refunds:** a refund-attempt table and provider-backed refund request flow; mock and non-successful payments are rejected; local payment status is only marked refunded after a provider `processed` status or corresponding processed event. Ambiguous network outcomes are recorded as unknown rather than blindly retried.
- **8B.5 — Current Paystack webhook signature format and refund reconciliation:** support for timestamped `Paystack-Signature` verification with a five-minute tolerance, exact raw-body HMAC validation, legacy signature compatibility, stricter refund-event matching, and a GET-based reconciliation endpoint that checks transaction reference, amount and currency.

### Milestone 8B verification results so far

| Check | Result |
|---|---|
| `npm run lint` | Passed after replacing an unsupported `DatabaseSync.transaction()` call with native SQLite transaction commands |
| `npm run build` | Passed |
| `git diff --check` | Passed; Git emitted LF/CRLF conversion warnings |
| 8B.1 / 8B.2 malformed legacy webhook signatures | Empty, short, invalid-hex and incorrect-but-correct-length signatures returned `401` |
| 8B.3 tenant isolation | 20 passed, 0 failed, 4 skipped; skipped tests lacked suitable records in one or both organisations |
| 8B.4 refund static/database/access checks | 25 passed, 0 failed, 0 skipped |
| 8B.5 static source checks | 12 passed |
| Reconciliation unauthenticated access | Returned `401` |
| 8B.5 current signature runtime checks | **Pending:** local `PAYSTACK_WEBHOOK_SECRET` is not yet configured |

The two 8B.5 requests using the new `Paystack-Signature` header returned `503` because the signing secret is not configured locally. This is expected fail-closed behaviour, not a successful signature-validation test. The missing-signature and malformed legacy-signature tests returned `401`.

## Outstanding work

The following work remains before Milestone 8B can be closed and the application can be considered for production-readiness review.

### Required to finish Milestone 8B

1. **Configure `PAYSTACK_WEBHOOK_SECRET` locally.** Obtain the dedicated signing secret from the Paystack webhook configuration. Do not substitute `PAYSTACK_SECRET_KEY`.
2. **Restart the local server and repeat 8B.5 runtime tests.** Confirm missing, malformed, expired and incorrect signatures are rejected with `401`; also test a valid signature using a controlled test fixture or provider-supported test event. Do not expose the signing secret.
3. **Exercise refund reconciliation safely.** Verify reconciliation against a known provider response or controlled fixture, including pending, processing, needs-attention, failed and processed outcomes. Do not initiate a real refund merely to test the code.
4. **Complete the skipped tenant-isolation tests.** Create or identify suitable policy, assessment and payment records for both test organisations, then run the direct cross-organisation access checks in both directions.
5. **Review the complete local diff.** Confirm the final changes contain only intended Milestone 8B work and no secrets, generated build output, local data, or backup files.
6. **Run final checks:** `npm run lint`, `npm run build`, and `git diff --check`.
7. **Commit and push the reviewed Milestone 8B changes to `main`** only after local verification and explicit release approval.

### Production-readiness work still outstanding

- Rotate development JWT and provider/API secrets before production.
- Configure and verify production Paystack credentials and webhook signing secret.
- Plan a safe encryption-key rotation/re-encryption procedure before any FERNET key change.
- Perform a broader security review of authentication, authorization, organisation scoping, rate limits, audit events, file handling, payment lifecycle and error handling.
- Verify backup, restore, database migration and recovery procedures.
- Review deployment configuration, HTTPS, trusted proxy configuration, cookie settings, CORS, security headers, logging and monitoring.
- Complete end-to-end and regression testing with representative organisation data.
- Review file-storage behaviour. In particular, source-document ingestion currently extracts and stores text/metadata and indexed clauses in the database; do not assume that the original uploaded source file is persisted to Cloudinary merely because a Cloudinary-style URL/public ID is constructed.
- Review and improve frontend bundle splitting if appropriate. The current Vite build reports a chunk-size advisory above 500 kB.
- Resolve the Vite native config-loader advisory about `__dirname` when convenient; it is currently a warning, not a build failure.
- Production deployment has not yet occurred.

## Verification commands

Run from the project root:

```bash
npm run lint
npm run build
git diff --check
git status --short
git diff --stat
```

Review the diff before staging. Do not stage all files indiscriminately if local scripts, backups, database files, environment files or other untracked work are present.

## Development and Git workflow

The agreed workflow is:

1. Inspect the current source on GitHub `main`.
2. Prepare implementation instructions/scripts based on that inspection.
3. Apply changes in the local working copy.
4. Run local tests and review the results.
5. Review the final diff.
6. Commit and push to `main` only after the user explicitly authorizes the push.

No feature branches or pull requests are part of the current agreed workflow. Preserve local backup and untracked files; do not delete them as cleanup unless explicitly requested.

## Important implementation notes

- The app is not deployed to production.
- Milestone 8B is not fully closed while the current Paystack signature runtime tests and skipped tenant-isolation tests remain outstanding.
- No real refund has been initiated as part of the described verification.
- A Paystack refund is not considered complete locally until the provider reports `processed`.
- An ambiguous refund request outcome must not be retried blindly; reconcile the existing attempt first.
- The current 8B.5 webhook implementation supports the current timestamped signature header and retains legacy signature compatibility. Validate the configured signing-secret/key-rotation arrangement against the current Paystack account configuration before production.
- Do not introduce a DPO approval/review workflow. The DPO email remains contact information only.
