"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "City Council Invoice Verification API"
    app_version: str = "1.0.0"

    # Database: SQLite for local dev, PostgreSQL for production
    database_url: str = "sqlite:///./council_invoices.db"

    # Gemini API (using current Interactions API model; gemini-2.5-flash is deprecated)
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"

    # Storage
    upload_dir: str = "./uploads"
    max_upload_size_mb: int = 20

    # CORS
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Guardrail thresholds
    math_tolerance: float = 0.01
    fuzzy_vendor_threshold: float = 0.82
    fuzzy_date_window_days: int = 14

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def upload_path(self) -> Path:
        path = Path(self.upload_dir)
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_size_mb * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    return Settings()
