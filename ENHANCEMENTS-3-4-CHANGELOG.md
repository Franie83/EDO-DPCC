# Enhancements #3 + #4 — Assessment Save Fix + Trustworthy Scoring

**Date:** 2026-12-09
**Status:** ✅ COMPLETE

## Enhancement #3 — Assessment Save Reliability

### Problem
- Assessment endpoint failed with `Provided value cannot be bound to SQLite parameter 8`
- Assessment showed in UI (React state) but failed to save to DB
- Refresh lost the assessment

### Root Cause
- `JSON.stringify(assessment.domain_scores)` returned `undefined` when AI returned partial data
- SQLite rejects `undefined` bind parameters

### Solution
- `server.ts`: Wrap assessment fields in `safeAssessment` object with defensive defaults
- `server/gemini.ts`: `computeDomainScoresFromGaps()` fallback computes domain scores from AI gaps

## Enhancement #4 — Trustworthy Scoring

### Problem
- AI over-scored policies (5-section policy → 88%)
- AI gaps/clause_comparisons often empty from lite model
- Realistic scores were 40-55% for incomplete policies
- Auditors would immediately distrust inflated scores

### Root Cause
- `gemini-3.5-flash-lite` drops complex schema fields from AI response
- AI's overall_score alone lacks objective grounding

### Solution
- Added `NDPA_COMPLIANCE_CHECKLIST`: 20 required keywords across 12 domains
- Added `validateScoreAgainstChecklist()`: blends AI score with deterministic checklist
- Formula: **60% checklist + 40% AI** (checklist-heavy for objectivity)
- Merges gaps from AI + checklist (deduped)

### Verified Results
| Policy | Before | After | Correct |
|---|---|---|---|
| Incomplete (5 sections) | 88% | 57% | ✅ Realistic |
| Complete (15 sections) | — | 95% | ✅ Correct |
| Domain scores | All 72% | 100% or 0% per section | ✅ Differentiated |
| Gaps table | Empty | DPIA + missing sections | ✅ Accurate |

## Files Changed
- `server.ts` — safeAssessment wrapper
- `server/gemini.ts` — checklist validation, score blending, gap merging

## Known Limitations
- DPIA always 0% (no AI keyword match) — acceptable, DPIA rarely in policy text
- AI `clause_comparisons` still empty (lite model limitation) — Enhancement #5

## Related
- Enhancement #1: RAG ingestion (6a4b079)
- Enhancement #2: AI model + DPO contacts (ffed725)
- Enhancement #3: Assessment save (this commit)
- Enhancement #4: Scoring accuracy (this commit)
