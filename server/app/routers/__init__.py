from . import auth, budget, intakes, knowledge, marketing, mcp, observability, projects, proposals, snags, studio, system

ROUTERS = (
    system.router,
    auth.router,
    intakes.router,
    projects.router,
    budget.router,
    snags.router,
    marketing.router,
    knowledge.router,
    observability.router,
    mcp.router,
    studio.router,
    proposals.router,
)

__all__ = [
    "ROUTERS",
    "system",
    "auth",
    "intakes",
    "projects",
    "budget",
    "snags",
    "marketing",
    "knowledge",
    "observability",
    "mcp",
    "studio",
    "proposals",
]
