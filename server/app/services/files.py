from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, UploadFile
from starlette.concurrency import run_in_threadpool

from ..config import settings
from .parsers import TYPES, parse_document_segments


async def save_upload(upload: UploadFile) -> tuple[str, str, int, str, str | None, list[dict]]:
    suffix = Path(upload.filename or "").suffix.lower()
    if suffix not in TYPES:
        raise HTTPException(415, "支持 TXT、MD、PDF、DOCX、JPG、PNG、WebP；旧版 DOC 请转为 DOCX")
    data = await upload.read(settings.max_upload_bytes + 1)
    if not data:
        raise HTTPException(400, "文件为空")
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(413, "文件超过上传大小限制")
    try:
        segments, extracted, note = await run_in_threadpool(parse_document_segments, data, suffix)
    except Exception as exc:
        raise HTTPException(422, "文件损坏、格式不符或无法解析，请转换为文本或有效文档") from exc
    root = Path(settings.upload_dir)
    root.mkdir(parents=True, exist_ok=True)
    path = root / f"{uuid4().hex}{suffix}"
    await run_in_threadpool(path.write_bytes, data)
    return str(path), TYPES[suffix], len(data), extracted, note, segments
