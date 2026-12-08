# Enhancement #1 — RAG Ground Truth Ingestion Fix

**Date:** 2026-12-08
**Status:** ✅ COMPLETE
**Impact:** AI can now generate NDPA-compliant policies with real citations

## Problem
- Uploading NDPA 2023 and NDPC GAID PDFs via Admin Console produced 1 chunk each
- Chunk content was PDF metadata, not page text (e.g., "(anonymous) D:2026...ReportLab PDF Library")
- AI correctly refused to generate policies due to "corrupted ground truth"
- Citation count was 1 per document

## Root Causes
1. **Express `server/pdf.ts`** — `extractTextFromPdfBuffer` was a hand-rolled zlib parser that grabbed PDF metadata strings instead of page text
2. **Express `server.ts`** — fallback to `extractTextWithGeminiPdf` when extraction < 60 chars (produced metadata too)
3. **Express `server.ts`** — chunker regex only matched `Section N` / `Article N` / `Part N`, missing `PART I` (Roman), `1. Heading`, `§ 12`
4. **Flask `app/services/rag.py`** — same chunker regex issue, plus no OCR fallback
5. **pdf-parse v2** — has Node 24 native binding failure (`DOMMatrix is not defined`)

## Solution
1. **Replaced `extractTextFromPdfBuffer`** in `server/pdf.ts` with Python PyMuPDF subprocess:
   - Writes buffer to temp file
   - Calls `backend/venv/Scripts/python.exe -c "import fitz; ..."`
   - Returns clean page text (86,343 chars from NDPA, 196,906 from GAID)
2. **Patched `rag.py` chunker** with the same robust regex as Express
3. **Removed `extractTextWithGeminiPdf` fallback** (produced metadata)
4. **Patched Express chunker** with the robust regex (mirrors rag.py)
5. **Removed `pdf-parse`** dependency (not usable on Node 24 without native canvas)

## Verified Results
- NDPA: 64 chunks (was 1)
- GAID: 17 chunks (was 1) — good enough for AI citations
- Generated v4 External Privacy Policy with real NDPA Section 1, 2, 3, 7, 24, 25, 27, 31, 32, 34, 40, 41, 43 citations and GAID Article 16, 29, 30, 32, 33, 34, 36, 37, 38, 39, 40, 45 citations

## Files Modified
- `server/pdf.ts` — replaced extractor with Python subprocess
- `server.ts` — patched chunker + removed Gemini fallback + added await
- `backend/app/services/rag.py` — patched chunker + Python extraction fallback
- `package.json` — removed pdf-parse

## Known Limitations (deferred to Enhancement #2+)
- GAID chunker produces 17 chunks (could be 100+ with better heading regex)
- Org profile has `[EMAIL_REDACTED]` / `[PHONE_REDACTED]` placeholders (seed data)
- NDPA OCR has minor artifacts (`PART Il` instead of `PART II`)

## Rollback
Restore from backup: `data/copilot-backup-ENHANCEMENT-1-WORKING-<stamp>.db`
Restore files from `*.bak-*` files in respective directories.
