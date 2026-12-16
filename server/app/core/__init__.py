"""Foundational core infrastructure layer for RenoFlow.

Exposes configuration, database/session management, JWT + RBAC security, and
request-scoped tracing/error classification as a single cohesive core package
while preserving all existing ``app.config``, ``app.db``, ``app.security``,
and ``app.tracing`` module imports.
"""
from __future__ import annotations

from .. import config, db, security, tracing
from ..config import Settings, get_settings, settings
from ..db import (
    Base,
    IS_POSTGRES,
    IS_SQLITE,
    SessionLocal,
    engine,
    ensure_compat_schema,
    get_db,
    has_pgvector,
)
from ..security import (
    ALL_ROLES,
    ROLE_LABELS,
    ROLE_PERMISSION_ITEMS,
    STAFF_ROLES,
    CurrentUser,
    can_view_profile,
    create_token,
    get_current_user,
    require_company_admin,
    require_staff,
    serialize_user_for_viewer,
)
from ..tracing import (
    classify_error,
    get_trace_id,
    reset_trace_id,
    resolve_trace_id,
    set_trace_id,
)

__all__ = [
    "config",
    "db",
    "security",
    "tracing",
    "Settings",
    "get_settings",
    "settings",
    "Base",
    "IS_POSTGRES",
    "IS_SQLITE",
    "SessionLocal",
    "engine",
    "ensure_compat_schema",
    "get_db",
    "has_pgvector",
    "ALL_ROLES",
    "STAFF_ROLES",
    "ROLE_LABELS",
    "ROLE_PERMISSION_ITEMS",
    "CurrentUser",
    "create_token",
    "get_current_user",
    "require_staff",
    "require_company_admin",
    "can_view_profile",
    "serialize_user_for_viewer",
    "get_trace_id",
    "set_trace_id",
    "reset_trace_id",
    "resolve_trace_id",
    "classify_error",
]
