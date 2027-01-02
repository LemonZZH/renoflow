from collections import Counter

from fastapi.routing import APIRoute

from app import deps, main
from app.routers import ROUTERS


def _collect_route_pairs(fastapi_app) -> list[tuple[str, str]]:
    pairs: list[tuple[str, str]] = []

    def walk(routes) -> None:
        for route in routes:
            if isinstance(route, APIRoute):
                for method in sorted((route.methods or set()) - {"HEAD", "OPTIONS"}):
                    pairs.append((method, route.path))
            elif hasattr(route, "effective_route_contexts"):
                for ctx in route.effective_route_contexts():
                    path = getattr(ctx, "path", None)
                    methods = getattr(ctx, "methods", None) or set()
                    if path:
                        for method in sorted(set(methods) - {"HEAD", "OPTIONS"}):
                            pairs.append((method, path))
            elif hasattr(route, "routes"):
                walk(route.routes)

    walk(fastapi_app.routes)
    return pairs


EXPECTED_DOMAIN_ROUTES: dict[str, set[tuple[str, str]]] = {
    "system": {
        ("GET", "/healthz"),
        ("GET", "/api/v1/agent/tools"),
        ("DELETE", "/api/v1/me/data"),
    },
    "auth": {
        ("POST", "/api/v1/auth/demo-login"),
        ("POST", "/api/v1/auth/password-login"),
        ("POST", "/api/v1/auth/wechat-login"),
        ("GET", "/api/v1/auth/me"),
        ("GET", "/api/v1/directory"),
        ("GET", "/api/v1/users/{target_id}/profile"),
        ("GET", "/api/v1/staff"),
        ("POST", "/api/v1/staff"),
        ("PATCH", "/api/v1/staff/{staff_id}/password"),
        ("PATCH", "/api/v1/staff/{staff_id}/status"),
    },
    "intakes": {
        ("POST", "/api/v1/assets"),
        ("GET", "/api/v1/assets/{asset_id}/download"),
        ("POST", "/api/v1/intakes"),
        ("GET", "/api/v1/me/intakes"),
        ("GET", "/api/v1/intakes/{intake_id}"),
        ("POST", "/api/v1/intakes/{intake_id}/analyze"),
        ("POST", "/api/v1/intakes/{intake_id}/analyze/stream"),
        ("GET", "/api/v1/leads"),
        ("GET", "/api/v1/leads/{lead_id}"),
        ("POST", "/api/v1/analyses/{run_id}/approve"),
    },
    "projects": {
        ("POST", "/api/v1/leads/{lead_id}/convert-project"),
        ("POST", "/api/v1/projects/seed-showcase"),
        ("GET", "/api/v1/projects"),
        ("GET", "/api/v1/projects/details"),
        ("GET", "/api/v1/projects/{project_id}"),
        ("PATCH", "/api/v1/projects/{project_id}"),
        ("POST", "/api/v1/projects/{project_id}/analyze"),
        ("PATCH", "/api/v1/tasks/{task_id}"),
        ("POST", "/api/v1/projects/{project_id}/change-requests"),
        ("POST", "/api/v1/change-requests/{change_id}"),
        ("PATCH", "/api/v1/change-requests/{change_id}"),
        ("POST", "/api/v1/projects/{project_id}/client-updates"),
        ("PATCH", "/api/v1/client-updates/{update_id}"),
        ("GET", "/api/v1/spatial/templates"),
        ("GET", "/api/v1/projects/{project_id}/spatial-plan"),
        ("PUT", "/api/v1/projects/{project_id}/spatial-plan"),
        ("POST", "/api/v1/projects/{project_id}/spatial-plan/apply-template"),
        ("POST", "/api/v1/projects/{project_id}/spatial-plan/validate"),
        ("POST", "/api/v1/projects/{project_id}/spatial-plan/ai-command"),
        ("POST", "/api/v1/projects/{project_id}/spatial-plan/import-floorplan"),
        ("GET", "/api/v1/projects/{project_id}/handover-dossier"),
    },
    "budget": {
        ("GET", "/api/v1/projects/{project_id}/budget"),
        ("POST", "/api/v1/projects/{project_id}/budget/contract"),
        ("PATCH", "/api/v1/projects/{project_id}/budget/contract"),
        ("POST", "/api/v1/projects/{project_id}/budget/milestones"),
        ("POST", "/api/v1/budget/milestones/{milestone_id}"),
        ("PATCH", "/api/v1/budget/milestones/{milestone_id}"),
    },
    "snags": {
        ("GET", "/api/v1/projects/{project_id}/snags"),
        ("POST", "/api/v1/projects/{project_id}/snags"),
        ("POST", "/api/v1/snags/{snag_id}"),
        ("PATCH", "/api/v1/snags/{snag_id}"),
    },
    "marketing": {
        ("POST", "/api/v1/leads/{lead_id}/consent"),
        ("PATCH", "/api/v1/leads/{lead_id}/consent"),
        ("POST", "/api/v1/projects/{project_id}/marketing-drafts"),
        ("GET", "/api/v1/marketing-drafts"),
        ("PATCH", "/api/v1/marketing-drafts/{draft_id}"),
    },
    "knowledge": {
        ("POST", "/api/v1/knowledge/documents"),
        ("POST", "/api/v1/knowledge/documents/upload"),
        ("DELETE", "/api/v1/knowledge/documents/{doc_id}"),
        ("GET", "/api/v1/knowledge/documents"),
        ("POST", "/api/v1/knowledge/seed"),
        ("GET", "/api/v1/knowledge/sessions"),
        ("GET", "/api/v1/knowledge/sessions/{session_id}"),
        ("DELETE", "/api/v1/knowledge/sessions/{session_id}"),
        ("POST", "/api/v1/knowledge/query"),
        ("POST", "/api/v1/knowledge/query/stream"),
    },
    "observability": {
        ("GET", "/api/v1/audit-events"),
        ("GET", "/api/v1/observability/summary"),
        ("GET", "/api/v1/observability/traces/{trace_id}"),
    },
    "mcp": {
        ("GET", "/api/v1/mcp"),
        ("POST", "/api/v1/mcp"),
    },
    "studio": {
        ("POST", "/api/v1/audio/transcriptions"),
        ("GET", "/api/v1/catalog/items"),
        ("GET", "/api/v1/projects/{project_id}/service-package"),
        ("PATCH", "/api/v1/projects/{project_id}/service-package"),
        ("GET", "/api/v1/projects/{project_id}/renders"),
        ("POST", "/api/v1/projects/{project_id}/renders/generate"),
        ("POST", "/api/v1/projects/{project_id}/renders/upload"),
        ("POST", "/api/v1/renders/{render_id}"),
        ("PATCH", "/api/v1/renders/{render_id}"),
        ("GET", "/api/v1/renders/{render_id}/image"),
        ("GET", "/api/v1/projects/{project_id}/inspections"),
        ("POST", "/api/v1/projects/{project_id}/inspections"),
        ("PATCH", "/api/v1/inspections/{inspection_id}"),
    },
    "proposals": {
        ("GET", "/api/v1/company/pricing-policy"),
        ("PUT", "/api/v1/company/pricing-policy"),
        ("GET", "/api/v1/company/capabilities"),
        ("POST", "/api/v1/projects/{project_id}/proposals/analyze-reference"),
        ("POST", "/api/v1/projects/{project_id}/proposals/generate"),
        ("GET", "/api/v1/projects/{project_id}/proposals"),
        ("POST", "/api/v1/projects/{project_id}/proposals/{proposal_id}/approve-and-apply"),
        ("POST", "/api/v1/projects/{project_id}/proposals/{proposal_id}/release-price"),
        ("POST", "/api/v1/projects/{project_id}/renders/{render_id}/audit"),
    },
}


def test_no_duplicate_method_path_routes():
    pairs = _collect_route_pairs(main.app)
    counts = Counter(pairs)
    duplicates = {f"{method} {path}": count for (method, path), count in counts.items() if count > 1}
    assert duplicates == {}, f"Duplicate (method, path) routes detected: {duplicates}"

    openapi_pairs = {
        (method.upper(), path)
        for path, ops in main.app.openapi()["paths"].items()
        for method in ops
        if method.lower() in {"get", "post", "put", "patch", "delete"}
    }
    assert set(pairs) == openapi_pairs


def test_all_domain_router_groups_mounted_and_complete():
    mounted_tags = {tag for router in ROUTERS for tag in router.tags}
    assert mounted_tags == set(EXPECTED_DOMAIN_ROUTES.keys())

    actual_pairs = set(_collect_route_pairs(main.app))
    expected_all = set().union(*EXPECTED_DOMAIN_ROUTES.values())
    missing = sorted(expected_all - actual_pairs)
    extra = sorted(actual_pairs - expected_all)
    assert missing == [], f"Missing expected routes: {missing}"
    assert extra == [], f"Unexpected unregistered-contract routes: {extra}"
    assert len(actual_pairs) == 96


def test_main_exports_backward_compatible_symbols():
    assert main.PREFIX == deps.PREFIX == "/api/v1"
    assert main._demo_rate_buckets is deps._demo_rate_buckets
    assert callable(main.exchange_code)
