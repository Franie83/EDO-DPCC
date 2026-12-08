import math
import os
import re
from io import BytesIO

import fitz  # PyMuPDF
from docx import Document
from google import genai

from app.models import db, DocumentChunk, SourceDocument


# ---------- Extraction ----------

def extract_text_from_bytes(data: bytes, ext: str) -> str:
    """Extract text from PDF or DOCX bytes. Raises on garbage input."""
    import tempfile
    ext = (ext or "").lower().strip(".")

    if ext == "pdf":
        # PyMuPDF's stream API is unreliable on some uploaded PDFs.
        # Write to a temp file first, then open from path — this forces
        # a proper structural parse of the PDF and avoids metadata-only
        # extraction.
        tmp = tempfile.NamedTemporaryFile(suffix=".pdf", delete=False)
        try:
            tmp.write(data)
            tmp.close()
            doc = fitz.open(tmp.name)
            try:
                text = "\n".join(page.get_text("text") for page in doc)
            finally:
                doc.close()
        finally:
            try:
                os.unlink(tmp.name)
            except Exception:
                pass
        if len(text.strip()) < 100:
            raise ValueError(
                "PDF appears to be scanned (no text layer). "
                "Please upload a text-based PDF, or run OCR first."
            )
        printable = sum(1 for c in text if c.isprintable() or c in "\n\r\t")
        if printable / max(1, len(text)) < 0.85:
            raise ValueError(
                "PDF text layer is garbled (likely CID fonts). "
                "Please upload a re-exported or OCR'd PDF."
            )
        return text

    if ext == "docx":
        doc = Document(BytesIO(data))
        return "\n".join(p.text for p in doc.paragraphs if p.text.strip())

    return data.decode("utf-8", errors="ignore")


# ---------- Chunking ----------

_HEADING_RE = re.compile(
    r"(?m)^[ \t]*(?:(?:PART|Part)\s+(?:[IVXLCDM]+|\d+)"
    r"|(?:SECTION|Section|§)\s+\d+[A-Za-z]?"
    r"|(?:ARTICLE|Article)\s+(?:\d+|[IVXLCDM]+)"
    r"|(?:CHAPTER|Chapter)\s+\d+"
    r"|\d{1,3}\.\s+[A-Z][a-z])",
    re.UNICODE,
)


def chunk_document_text(text: str, chunk_size: int = 1500) -> list:
    text = text.strip()
    if not text:
        return []

    matches = list(_HEADING_RE.finditer(text))
    segments = []

    if len(matches) >= 3:
        for i, m in enumerate(matches):
            start = m.start()
            end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
            ref = m.group(0).strip()[:120]
            body = text[start:end].strip()
            if body:
                segments.append((ref, body))
    else:
        paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
        if not paragraphs:
            return []
        buffer = []
        buf_len = 0
        for p in paragraphs:
            if buf_len + len(p) > chunk_size and buffer:
                segments.append(("General Clause", "\n\n".join(buffer)))
                buffer = []
                buf_len = 0
            buffer.append(p)
            buf_len += len(p) + 2
        if buffer:
            segments.append(("General Clause", "\n\n".join(buffer)))

    final = []
    for ref, body in segments:
        if len(body) <= chunk_size:
            final.append((ref, body))
        else:
            for i in range(0, len(body), chunk_size):
                final.append((ref, body[i : i + chunk_size]))
    return final


# ---------- Embeddings ----------

def _embed_text(text: str):
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        return None
    try:
        client = genai.Client(api_key=api_key)
        res = client.models.embed_content(
            model="text-embedding-004", contents=text[:2000]
        )
        return list(res.embeddings[0].values)
    except Exception:
        return None


# ---------- Indexing ----------

def index_source_document(source_doc, raw_text: str) -> int:
    DocumentChunk.query.filter_by(source_document_id=source_doc.id).delete()
    chunks = chunk_document_text(raw_text)
    for ref, content in chunks:
        emb = _embed_text(content)
        db.session.add(
            DocumentChunk(
                source_document_id=source_doc.id,
                section_ref=ref,
                content=content,
                embedding=emb,
            )
        )
    db.session.commit()
    return len(chunks)


# ---------- Retrieval ----------

def _cosine_sim(a, b) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def retrieve_ground_truth(query: str, top_k: int = 8) -> list:
    chunks = (
        db.session.query(DocumentChunk, SourceDocument)
        .join(SourceDocument, DocumentChunk.source_document_id == SourceDocument.id)
        .filter(SourceDocument.is_active.is_(True))
        .all()
    )
    if not chunks:
        return []

    q_emb = _embed_text(query)
    q_words = set(re.findall(r"\w+", query.lower()))
    scored = []

    for chunk, src in chunks:
        if q_emb and chunk.embedding:
            score = _cosine_sim(q_emb, chunk.embedding)
        else:
            c_words = set(re.findall(r"\w+", chunk.content.lower()))
            score = len(q_words & c_words) / max(1, len(q_words))
        scored.append((score, chunk, src))

    scored.sort(key=lambda item: item[0], reverse=True)
    return [
        {
            "source": src.title,
            "section_ref": chunk.section_ref,
            "content": chunk.content,
            "score": round(score, 4),
        }
        for score, chunk, src in scored[:top_k]
    ]

