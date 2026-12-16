from . import auth, intakes, knowledge, marketing, observability, projects, system

ROUTERS = (
    system.router,
    auth.router,
    intakes.router,
    projects.router,
    marketing.router,
    knowledge.router,
    observability.router,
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
]
