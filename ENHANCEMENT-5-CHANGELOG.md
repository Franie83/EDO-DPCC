# Enhancement #5 — Clause Comparisons + One-Click Fix & Rewrite

**Date:** 2026-12-09
**Status:** ✅ COMPLETE

## Enhancement #5A — Clause Comparisons Fallback

### Problem
- AI `clause_comparisons` field empty from lite model
- UI showed "Clause-by-Clause Comparison" header with no content

### Solution
- Added `computeClauseComparisonsFromGaps()`: derives comparison rows from gaps
- Each gap → 3-column row: NDPA Requirement | Your Policy Says | Recommendation
- Fallback triggers when AI returns empty comparisons

## Enhancement #5B — One-Click Fix & Rewrite

### Problem
- Policy Assessment gap table identified issues but no fix mechanism
- Users had to manually rewrite policies

### Solution
- Existing route `/api/assessments/:id/apply-fix` verified working
- `applyAssessmentFixesWithRag()` generates fully remediated HTML
- New policy version created with all gaps closed

### Verified
- 57% incomplete policy → One-Click Fix → v8 generated
- All 12 missing sections added:
  Transparency, Data Minimisation, Accuracy, Retention, Security,
  Breach, Children, DPIA, Accountability, Cookies, Automated Decisions,
  Cross-Border Transfers

## Bonus Fix — DPO Contact Preservation

### Problem
- Remediated policies showed `[EMAIL_REDACTED]` / `[PHONE_REDACTED]`

### Solution
- Added preserve[] list to `applyAssessmentFixesWithRag`
- Whitelists: dpo_email, dpo_phone, contact_email, contact_phone, dpo_name, contact_name, website

### Verified
- v8 shows real `dpo@benintech.ng` and `+2348030001122`
- Not `[EMAIL_REDACTED]` / `[PHONE_REDACTED]`

## Files Changed
- `server/gemini.ts` — clause comparisons fallback + DPO preserve list

## Related
- Enhancement #1: RAG ingestion (6a4b079)
- Enhancement #2: AI model + DPO contacts (ffed725)
- Enhancement #3+#4: Assessment save + scoring (45dfe99)
- Enhancement #5: Clause comparisons + One-Click Fix (5c8583a)
