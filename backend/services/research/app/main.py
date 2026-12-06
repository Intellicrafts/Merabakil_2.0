"""Research Service ASGI application."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.case_extraction import extraction_router
from app.api.routes import router
from app.api.voice_live import voice_router
from app.config import get_settings
from app.infrastructure.container import get_container, init_container
from legalos_common.api import (
    RequestContextMiddleware,
    build_health_router,
    register_exception_handlers,
)
from legalos_common.logging import configure_logging
from legalos_common.telemetry import setup_telemetry

settings = get_settings()
configure_logging(settings.service_name, settings.log_level)
init_container(settings)


@asynccontextmanager
async def lifespan(_: FastAPI):
    container = get_container()
    await container.startup()
    yield
    await container.shutdown()


app = FastAPI(
    title="AI Legal OS - Research Service",
    version="0.1.0",
    description=(
        "Grounded legal research orchestrating intent, jurisdiction, retrieval and reasoning."
    ),
    lifespan=lifespan,
)

app.add_middleware(RequestContextMiddleware)
_origins = {settings.frontend_url.rstrip("/"), "https://bolovakil.com", "https://www.bolovakil.com"}
if settings.environment.lower() != "production":
    _origins |= {"http://localhost:3000", "http://127.0.0.1:3000"}
app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(_origins),
    allow_credentials=False,  # bearer tokens, no cookies
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Guest-Remaining", "Retry-After"],
)

register_exception_handlers(app)
setup_telemetry(app, settings)

app.include_router(build_health_router(settings.service_name))
app.include_router(router)
app.include_router(voice_router)
app.include_router(extraction_router)
