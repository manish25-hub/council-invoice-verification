"""FastAPI entrypoint for the City Council AI Invoice Verification backend."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.database import init_db
from app.routers import audit, history, invoices

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Ensure database schema exists starting with empty tables (clean cold-start)
    init_db()
    settings.upload_path  # Ensure uploads directory exists
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "AI-assisted invoice verification pipeline for municipal accounts payable teams, "
        "combining SHA-256 deduplication, Gemini structured extraction, pure-Python "
        "deterministic guardrails, and immutable audit logging."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(invoices.router)
app.include_router(history.router)
app.include_router(audit.router)


@app.get("/", tags=["system"])
def root():
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "docs": "/docs",
        "health": "/health",
        "frontend": "http://localhost:3000",
    }


@app.get("/health", tags=["system"])
def health_check():
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "gemini_model": settings.gemini_model,
        "gemini_configured": bool(settings.gemini_api_key),
    }
