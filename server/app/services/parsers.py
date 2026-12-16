import base64
from io import BytesIO
from pathlib import Path
import re
from typing import Any
from zipfile import ZipFile

from docx import Document
from PIL import Image, ImageOps
from pypdf import PdfReader

from ..config import settings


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
        note = (
            "图片已校验，分析时将自动压缩并交由视觉模型识别（精确尺寸与价格仍须人工核对）。"
            if settings.ai_vision
            else "图片需配置视觉模型识别；当前未启用 AI_VISION（或 Mock 模式）不会识别图片内容。"
        )
        return [], "", note
    note = "文本超过 60000 字，已截断，请拆分后重新上传。" if len(text) > MAX_TEXT else None
    if not text.strip():
        note = "没有提取到文字。扫描 PDF/嵌入图片请单独上传图片或补充文字。"
    return segments, text[:MAX_TEXT], note


def prepare_image_for_vision(
    path: str | Path,
    *,
    max_edge: int = 1280,
    max_bytes: int = 450_000,
    jpeg_quality: int = 82,
) -> tuple[str, str, dict[str, Any]]:
    """Safely validate, orient, downscale, and compress an image into an OpenAI data URL."""
    img_path = Path(path)
    raw = img_path.read_bytes()
    orig_bytes = len(raw)
    if orig_bytes == 0:
        raise ValueError("图片文件为空")

    with Image.open(BytesIO(raw)) as opened:
        orig_format = (opened.format or "").upper()
        if orig_format not in {"JPEG", "PNG", "WEBP"}:
            raise ValueError(f"不支持的图片格式：{orig_format or 'unknown'}")
        if opened.width * opened.height > 25_000_000:
            raise ValueError("图片像素超过 2500 万上限")
        orig_w, orig_h = opened.width, opened.height
        orientation = opened.getexif().get(274, 1)
        exif_changed = orientation not in {1, None}
        img = ImageOps.exif_transpose(opened).copy() if exif_changed else opened.copy()

    safe_edge = max(256, int(max_edge))
    safe_bytes = max(32_000, int(max_bytes))
    safe_quality = max(40, min(95, int(jpeg_quality)))
    needs_resize = max(img.width, img.height) > safe_edge

    # Fast path: already compact, valid format, no EXIF orientation fix or resize needed
    if not needs_resize and not exif_changed and orig_bytes <= safe_bytes:
        mime = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}[orig_format]
        b64 = base64.b64encode(raw).decode("ascii")
        return f"data:{mime};base64,{b64}", mime, {
            "orig_bytes": orig_bytes,
            "sent_bytes": orig_bytes,
            "orig_dimensions": [orig_w, orig_h],
            "sent_dimensions": [img.width, img.height],
            "compressed": False,
            "mime_type": mime,
        }

    if needs_resize:
        img.thumbnail((safe_edge, safe_edge), Image.Resampling.LANCZOS)

    # Flatten alpha onto white canvas before JPEG compression
    if img.mode in {"RGBA", "LA", "P"}:
        rgba = img.convert("RGBA")
        bg = Image.new("RGB", rgba.size, (255, 255, 255))
        bg.paste(rgba, mask=rgba.split()[-1])
        img = bg
    elif img.mode != "RGB":
        img = img.convert("RGB")

    encoded = b""
    cur_img = img
    for edge_cap in (safe_edge, min(safe_edge, 960), min(safe_edge, 768)):
        if max(cur_img.width, cur_img.height) > edge_cap:
            cur_img = cur_img.copy()
            cur_img.thumbnail((edge_cap, edge_cap), Image.Resampling.LANCZOS)
        for q in (safe_quality, max(55, safe_quality - 14), 50):
            buf = BytesIO()
            cur_img.save(buf, format="JPEG", quality=q, optimize=True)
            encoded = buf.getvalue()
            if len(encoded) <= safe_bytes:
                break
        if len(encoded) <= safe_bytes:
            break

    b64 = base64.b64encode(encoded).decode("ascii")
    mime = "image/jpeg"
    return f"data:{mime};base64,{b64}", mime, {
        "orig_bytes": orig_bytes,
        "sent_bytes": len(encoded),
        "orig_dimensions": [orig_w, orig_h],
        "sent_dimensions": [cur_img.width, cur_img.height],
        "compressed": True,
        "mime_type": mime,
    }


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
