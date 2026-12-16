from contextlib import asynccontextmanager
import json
import logging
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from . import models as m
from .config import settings
from .db import Base, SessionLocal, engine, ensure_compat_schema
from .deps import PREFIX, _demo_rate_buckets
from .routers import ROUTERS
from .routers.auth import bootstrap_staff
from .services.wechat import exchange_code
from .tracing import reset_trace_id, resolve_trace_id, set_trace_id

http_logger = logging.getLogger("renoflow.http")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if settings.app_env != "development":
        if settings.secret_key in {"local-development-key", "change-me-in-production"} or len(settings.secret_key) < 32:
            raise RuntimeError("请配置至少 32 个字符的独立 SECRET_KEY 后运行非开发环境")
        if not settings.demo_mode and (not settings.wechat_app_id or not settings.wechat_app_secret):
            raise RuntimeError("非开发环境必须配置 WECHAT_APP_ID 和 WECHAT_APP_SECRET")
    Base.metadata.create_all(engine)
    ensure_compat_schema()
    with SessionLocal() as db:
        if not db.get(m.Organization, "default"):
            db.add(m.Organization(id="default", name="RenoFlow 家装工作室"))
            db.commit()
        bootstrap_staff(db)
    yield


app = FastAPI(title="RenoFlow Mini", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins.split(","),
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Trace-Id"],
    expose_headers=["X-Trace-Id"],
)


@app.middleware("http")
async def trace_middleware(request: Request, call_next):
    tid = resolve_trace_id(request.headers.get("X-Trace-Id"))
    token = set_trace_id(tid)
    started = time.perf_counter()
    try:
        response = await call_next(request)
    finally:
        reset_trace_id(token)
    response.headers["X-Trace-Id"] = tid
    if request.url.path.startswith(PREFIX):
        http_logger.info(json.dumps({
            "event": "http_request",
            "trace_id": tid,
            "method": request.method,
            "path": request.url.path,
            "status_code": response.status_code,
            "latency_ms": round((time.perf_counter() - started) * 1000),
        }, ensure_ascii=False))
    return response


for _router in ROUTERS:
    app.include_router(_router)

__all__ = [
    "app",
    "PREFIX",
    "_demo_rate_buckets",
    "bootstrap_staff",
    "exchange_code",
    "http_logger",
    "lifespan",
    "trace_middleware",
]
