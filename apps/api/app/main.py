from __future__ import annotations

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routers import auth, calendar, conversations, google_calendar, dashboard, health, integrations, notifications, proposals, tasks, voice

settings = get_settings()

logging.basicConfig(level=getattr(logging, settings.log_level.upper(), logging.INFO))


def create_app() -> FastAPI:
    app = FastAPI(
        title="LifeOS API",
        version="0.1.0",
        description="Conversation intelligence, evidence-backed proposal review, and task execution.",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(conversations.router)
    app.include_router(proposals.router)
    app.include_router(tasks.router)
    app.include_router(dashboard.router)
    app.include_router(integrations.router)
    app.include_router(google_calendar.router)
    app.include_router(calendar.router)
    app.include_router(notifications.router)
    app.include_router(voice.router)

    return app


app = create_app()
