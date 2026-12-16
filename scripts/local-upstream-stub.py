#!/usr/bin/env python3
"""Local-only fake WeChat and OpenAI-compatible upstream for production smoke tests."""

from __future__ import annotations

import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse


ANALYSIS = {
    "summary": "本地 production smoke 测试需求",
    "lead_profile": {"area": "89平米", "style": "原木风"},
    "requirements": ["厨房增加收纳"],
    "decisions": ["已确认使用本地联调资料"],
    "tasks": [{"title": "核对本地联调需求", "owner_role": "设计师", "due_date": None}],
    "risks": [],
    "questions": ["材料和工期需由工作人员继续确认"],
    "changes": [{"title": "本地联调变更", "description": "用于验证客户确认流程", "impact": "费用和工期待核对"}],
    "confidence": 0.8,
    "requires_human_review": True,
}


class Handler(BaseHTTPRequestHandler):
    def _json(self, status: int, payload: dict) -> None:
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def _sse(self, text: str) -> None:
        chunk1 = json.dumps({"choices": [{"delta": {"content": text}, "finish_reason": None}]}, ensure_ascii=False)
        chunk2 = json.dumps(
            {
                "choices": [{"delta": {}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 120, "completion_tokens": 80, "total_tokens": 200},
            },
            ensure_ascii=False,
        )
        payload = f"data: {chunk1}\n\ndata: {chunk2}\n\ndata: [DONE]\n\n".encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path == "/sns/jscode2session":
            code = parse_qs(parsed.query).get("js_code", [""])[0]
            self._json(200, {"openid": "local-smoke-openid-" + (code or "default")})
            return
        self._json(404, {"detail": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length) or b"{}")
        if urlparse(self.path).path != "/v1/chat/completions":
            self._json(404, {"detail": "not found"})
            return
        messages = body.get("messages", [])
        system = messages[0].get("content", "") if messages else ""
        user_text = ""
        for msg in reversed(messages):
            if msg.get("role") == "user":
                raw = msg.get("content", "")
                user_text = raw if isinstance(raw, str) else json.dumps(raw, ensure_ascii=False)
                break
        if "CopyResult" in system or "文案" in system:
            content = {"title": "本地 production 联调草稿", "body": "基于已确认事实生成的本地联调文案。发布前人工核对。", "tags": ["本地联调"]}
        else:
            snippet = " ".join(user_text.split())[:80]
            content = {
                **ANALYSIS,
                "summary": f"{ANALYSIS['summary']}：{snippet}" if snippet else ANALYSIS["summary"],
            }
        rendered = json.dumps(content, ensure_ascii=False)
        if body.get("stream"):
            self._sse(rendered)
            return
        self._json(
            200,
            {
                "choices": [{"message": {"content": rendered}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 120, "completion_tokens": 80, "total_tokens": 200},
            },
        )

    def log_message(self, *_args) -> None:
        return


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18770)
    args = parser.parse_args()
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"local upstream stub listening on {args.host}:{args.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
