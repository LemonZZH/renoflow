from io import BytesIO
from pathlib import Path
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


def parse_document(data: bytes, suffix: str) -> tuple[str, str | None]:
    if suffix in {".txt", ".md"}:
        text = data.decode("utf-8-sig")
        if "\x00" in text:
            raise ValueError("请上传 UTF-8 文本文件")
    elif suffix == ".pdf":
        if not data.startswith(b"%PDF-"):
            raise ValueError("不是有效 PDF")
        reader = PdfReader(BytesIO(data))
        if reader.is_encrypted or len(reader.pages) > 50:
            raise ValueError("仅支持未加密且不超过 50 页的 PDF")
        text = "\n".join((p.extract_text() or "")[:MAX_TEXT] for p in reader.pages)
    elif suffix == ".docx":
        with ZipFile(BytesIO(data)) as archive:
            if sum(i.file_size for i in archive.infolist()) > 50 * 1024 * 1024:
                raise ValueError("Word 解压后的内容过大")
        doc = Document(BytesIO(data))
        text = "\n".join([p.text for p in doc.paragraphs] + [
            " | ".join(c.text for c in row.cells) for table in doc.tables for row in table.rows
        ])
    else:
        with Image.open(BytesIO(data)) as img:
            expected = {".jpg": "JPEG", ".jpeg": "JPEG", ".png": "PNG", ".webp": "WEBP"}[suffix]
            if img.format != expected or img.width * img.height > 25_000_000:
                raise ValueError("图片格式不符或超过 2500 万像素")
            img.verify()
        return "", "图片需配置视觉模型识别；Mock 模式不会识别图片内容。"
    note = "文本超过 60000 字，已截断，请拆分后重新上传。" if len(text) > MAX_TEXT else None
    if not text.strip():
        note = "没有提取到文字。扫描 PDF/嵌入图片请单独上传图片或补充文字。"
    return text[:MAX_TEXT], note
