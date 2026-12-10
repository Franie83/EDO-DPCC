# Enhancement #6 — UTF-8 Export Sanitization + Gap Layout Fix

**Date:** 2026-12-10
**Status:** ✅ COMPLETE

## Part 1 — UTF-8 Sanitization

### Problem
- PDF and DOCX exports contained mojibake: garbled UTF-8 bytes
- Assessment Report header showed corrupted encoding
- Client-facing exports looked unprofessional

### Solution
- Aggressive `sanitizeText()` in `pdf.ts`:
  - Handles all known mojibake patterns
  - Final fallback: replace ALL remaining non-ASCII with hyphen
  - Cleans up double hyphens
- Added `sanitizeUnicode()` to `gemini.ts` for AI output
- Updated AI prompts to avoid Unicode characters
- Cleaned existing DB titles/content

### Verified
- Policy PDF title: Clean (no mojibake) ✅
- Assessment Report header: Clean ✅
- Assessment Report title: Clean ✅

## Part 2 — Gap Layout Fix

### Problem
- "Identified Compliance Gaps" section rendered at right margin
- Gap text overflowed into narrow right column
- Layout looked unprofessional

### Root Cause
- After the domain score loop, `doc.x` remained at `455` (right side)
- Subsequent `doc.text()` calls used current cursor position

### Solution
- `doc.x = 45;` to reset cursor to left margin
- Explicit `x=45, y=doc.y, width=505` on every gap text call
- Increased gap spacing: `moveDown(0.8)` instead of `0.5`

### Verified
- "Identified Compliance Gaps" header at left margin ✅
- All 12 gaps full-width, proper formatting ✅
- Text wraps within page width ✅

## Files Changed
- `server/pdf.ts` — sanitizeText() + gap layout fix
- `server/gemini.ts` — sanitizeUnicode() + AI prompt update
- DB — cleaned existing corrupted titles

## Related
- Enhancement #1: RAG ingestion (6a4b079)
- Enhancement #2: AI model + DPO contacts (ffed725)
- Enhancement #3+#4: Assessment save + scoring (45dfe99)
- Enhancement #5: Clause comparisons + One-Click Fix (5c8583a)
- Enhancement #6: UTF-8 + layout (this commit)
