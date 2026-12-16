from . import auth, intakes, knowledge, marketing, mcp, observability, projects, studio, system

ROUTERS = (
    system.router,
    auth.router,
    intakes.router,
    projects.router,
    marketing.router,
    knowledge.router,
    observability.router,
    mcp.router,
    studio.router,
)

__all__ = [
    "ROUTERS",
    "system",
    "auth",
    "intakes",
    "projects",
    "marketing",
    "knowledge",
    "observability",
    "mcp",
    "studio",
]
