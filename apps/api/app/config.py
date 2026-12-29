from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

_RESOLVED_PARENTS = Path(__file__).resolve().parents
ROOT_ENV_PATH = (_RESOLVED_PARENTS[3] / ".env") if len(_RESOLVED_PARENTS) > 3 else Path("/app/.env")
API_ENV_PATH = (_RESOLVED_PARENTS[1] / ".env") if len(_RESOLVED_PARENTS) > 1 else Path("/app/.env")


class Settings(BaseSettings):
    app_env: str = "development"
    log_level: str = "INFO"
    default_timezone: str = "Asia/Kolkata"

    secret_key: str = "dev-only-insecure-secret-change-in-production-32chars"
    access_token_expire_minutes: int = 1440
    cors_origins: str = "http://localhost:3000"

    database_url: str = "postgresql+psycopg://lifeos:lifeos_dev_password@localhost:5432/lifeos"
    redis_url: str = "redis://localhost:6379/0"
    celery_broker_url: str = "redis://localhost:6379/0"
    celery_result_backend: str = "redis://localhost:6379/1"
    celery_task_always_eager: bool = False

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"

    elevenlabs_api_key: str = ""
    elevenlabs_stt_model: str = "scribe_v3"
    elevenlabs_tts_model: str = "eleven_flash_v2_5"
    elevenlabs_voice_id: str = "JBFqnCBsd6RMkjVDRZzb"

    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:8000/api/v1/integrations/google-calendar/callback"
    token_encryption_key: str = ""
    frontend_url: str = "http://localhost:3000"

    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:admin@example.com"

    fcm_enabled: bool = False
    firebase_credentials_path: str = ""
    firebase_service_account_json: str = ""

    wispr_flow_api_key: str = ""
    wispr_flow_base_url: str = ""

    max_transcript_chars: int = 100_000
    voice_max_audio_mb: int = 10
    voice_max_duration_seconds: int = 180
    rate_limit_auth_per_minute: int = 30
    rate_limit_extract_per_minute: int = 20
    rate_limit_voice_per_minute: int = 30

    model_config = SettingsConfigDict(
        env_file=(str(ROOT_ENV_PATH), str(API_ENV_PATH)),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> List[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
