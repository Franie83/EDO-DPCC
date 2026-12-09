# Enhancement #2 — AI Model Fix + DPO Contact Preservation

**Date:** 2026-12-09
**Status:** ✅ COMPLETE
**Commit:** `ffed725`

## Root Causes (4 bugs fixed)

1. **Invalid model `gemini-4-hydrogen`** — did not exist, caused 503 on every generation
2. **Deprecated `gemini-2.5-flash`** — Google removed for new API keys, caused 404
3. **`stripPii()` redacted DPO contacts** — policies showed `[EMAIL_REDACTED]` instead of real DPO email/phone
4. **Misleading error message** — said "Complete organisation profile" when real issue was missing org_id

## Files Modified
- `server/gemini.ts` — 4 model names → `gemini-3.5-flash-lite`; preserve[] added to policy generation
- `server/security.ts` — `stripPii()` now accepts `preserve[]` whitelist
- `server.ts` — Better error message on missing org_id

## Verified Working
- External Privacy Policy generated with real NDPA + GAID citations
- Internal Data Protection Policy generated (12 governance sections)
- Real DPO contact preserved: `dpo@benintech.ng`, `+2348030001122`
- No more `[EMAIL_REDACTED]` in new policies

## Known Limitations (deferred to Enhancement #3+)
- GAID chunker produces 17 chunks (should be 100+)
- NDPA OCR has minor artifacts (`PART Il` instead of `PART II`)
- No re-index button in admin UI
- Policy assessment feature untested end-to-end
