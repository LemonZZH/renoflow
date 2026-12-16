"""Streamable HTTP MCP endpoint (/api/v1/mcp) sharing FastAPI JWT + RBAC + X-Trace-Id."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, Depends
from fastapi.responses import JSONResponse, Response
from sqlalchemy.orm import Session

from ..deps import PREFIX, CurrentUser, get_current_user, get_db
from ..services.mcp_server import (
    MCP_PROTOCOL_VERSION,
    MCP_SERVER_INFO,
    _mcp_tool_definitions,
    dispatch_mcp_request,
)

router = APIRouter(prefix=PREFIX, tags=["mcp"])


@router.get("/mcp")
def mcp_info(user: CurrentUser = Depends(get_current_user)):
    """Inspect available MCP protocol version, capabilities, and caller-permitted tools."""
    return {
        "protocol_version": MCP_PROTOCOL_VERSION,
        "server": MCP_SERVER_INFO,
        "transport": "streamable-http",
        "endpoint": PREFIX + "/mcp",
        "viewer_role": user.role,
        "tools": [t["name"] for t in _mcp_tool_definitions(user)],
    }


@router.post("/mcp")
def mcp_rpc(
    payload: dict[str, Any] = Body(...),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Handle JSON-RPC 2.0 MCP requests under the caller's authenticated JWT & RBAC scope."""
    result = dispatch_mcp_request(db, user, payload)
    if result is None:
        return Response(status_code=202)
    return JSONResponse(content=result, headers={"MCP-Protocol-Version": MCP_PROTOCOL_VERSION})
