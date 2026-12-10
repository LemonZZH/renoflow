from io import BytesIO
import re
from zipfile import ZipFile

from docx import Document
from PIL import Image
from pypdf import PdfReader


TYPES = {
    ".txt": "text/plain", ".md": "text/markdown", ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
}
MAX_TEXT = 60000


def _split_markdown_sections(text: str) -> list[dict]:
    segments: list[dict] = []
    current_section = "正文"
    current_lines: list[str] = []
    page = 1
    for line in text.splitlines():
        heading = re.match(r"^(#{1,4})\s+(.+?)\s*$", line)
        if heading:
            if current_lines:
                body = "\n".join(current_lines).strip()
                if body:
                    segments.append({"page_number": page, "section": current_section[:160], "text": body})
                    page += 1
                current_lines = []
            current_section = heading.group(2).strip()
        else:
            current_lines.append(line)
    if current_lines:
        body = "\n".join(current_lines).strip()
        if body:
            segments.append({"page_number": page, "section": current_section[:160], "text": body})
    if not segments and text.strip():
        segments.append({"page_number": 1, "section": "正文", "text": text.strip()})
    return segments


def parse_document_segments(data: bytes, suffix: str) -> tuple[list[dict], str, str | None]:
    """Parse uploaded document into page/section segments plus concatenated plain text."""
    segments: list[dict] = []
    if suffix in {".txt", ".md"}:
        text = data.decode("utf-8-sig")
        if "\x00" in text:
            raise ValueError("请上传 UTF-8 文本文件")
        segments = _split_markdown_sections(text[:MAX_TEXT]) if suffix == ".md" else (
            [{"page_number": 1, "section": "正文", "text": text[:MAX_TEXT].strip()}] if text.strip() else []
        )
    elif suffix == ".pdf":
        if not data.startswith(b"%PDF-"):
            raise ValueError("不是有效 PDF")
        reader = PdfReader(BytesIO(data))
        if reader.is_encrypted or len(reader.pages) > 50:
            raise ValueError("仅支持未加密且不超过 50 页的 PDF")
        page_texts: list[str] = []
        total = 0
        for idx, page in enumerate(reader.pages, 1):
            page_text = (page.extract_text() or "").strip()
            page_texts.append(page_text[:MAX_TEXT])
            if page_text and total < MAX_TEXT:
                remaining = MAX_TEXT - total
                clipped = page_text[:remaining]
                segments.append({"page_number": idx, "section": f"第 {idx} 页", "text": clipped})
                total += len(clipped)
        text = "\n".join(page_texts)
    elif suffix == ".docx":
        with ZipFile(BytesIO(data)) as archive:
            if sum(i.file_size for i in archive.infolist()) > 50 * 1024 * 1024:
                raise ValueError("Word 解压后的内容过大")
        doc = Document(BytesIO(data))
        paras = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        tables = [" | ".join(c.text.strip() for c in row.cells) for table in doc.tables for row in table.rows]
        text = "\n".join(paras + tables)
        if paras:
            segments.append({"page_number": 1, "section": "正文段落", "text": "\n".join(paras)[:MAX_TEXT]})
        if tables:
            segments.append({"page_number": 2 if paras else 1, "section": "附表内容", "text": "\n".join(tables)[:MAX_TEXT]})
    else:
        with Image.open(BytesIO(data)) as img:
            expected = {".jpg": "JPEG", ".jpeg": "JPEG", ".png": "PNG", ".webp": "WEBP"}[suffix]
            if img.format != expected or img.width * img.height > 25_000_000:
                raise ValueError("图片格式不符或超过 2500 万像素")
            img.verify()
        return [], "", "图片需配置视觉模型识别；Mock 模式不会识别图片内容。"
    note = "文本超过 60000 字，已截断，请拆分后重新上传。" if len(text) > MAX_TEXT else None
    if not text.strip():
        note = "没有提取到文字。扫描 PDF/嵌入图片请单独上传图片或补充文字。"
    return segments, text[:MAX_TEXT], note


def parse_document(data: bytes, suffix: str) -> tuple[str, str | None]:
    _, text, note = parse_document_segments(data, suffix)
    return text, note


def chunk_segments(segments: list[dict], *, chunk_size: int = 320, overlap: int = 60) -> list[dict]:
    """Split page/section segments into overlapping chunks while preserving provenance."""
    chunks: list[dict] = []
    idx = 0
    for seg in segments:
        raw = str(seg.get("text") or "").strip()
        if not raw:
            continue
        page_number = int(seg.get("page_number") or 1)
        section = seg.get("section")
        if len(raw) <= chunk_size:
            chunks.append({"chunk_index": idx, "page_number": page_number, "section": section, "content": raw})
            idx += 1
            continue
        start = 0
        while start < len(raw):
            end = min(len(raw), start + chunk_size)
            if end < len(raw):
                window = raw[start:end]
                cut = max(window.rfind("\n"), window.rfind("。"), window.rfind("；"), window.rfind(". "))
                if cut > chunk_size // 2:
                    end = start + cut + 1
            piece = raw[start:end].strip()
            if piece:
                chunks.append({"chunk_index": idx, "page_number": page_number, "section": section, "content": piece})
                idx += 1
            if end >= len(raw):
                break
            start = max(start + 1, end - overlap)
    return chunks
