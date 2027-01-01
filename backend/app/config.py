from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "SahelMarket AI API"
    environment: str = "development"
    database_url: str = "postgresql://postgres:postgres@localhost:5432/sahelmarket"
    db_pool_min_size: int = 1
    db_pool_max_size: int = 10
    supabase_url: str = ""
    supabase_jwt_secret: str = ""
    allowed_origins: str = "http://localhost:5173"
    default_timezone: str = "Africa/Douala"
    low_margin_warning_percent: int = 10

    # Hybrid AI (free-friendly): deterministic local parser -> primary LLM -> fallback LLM
    ai_enable_local_parser: bool = True
    ai_rate_limit_per_minute: int = 20
    ai_proposal_ttl_minutes: int = 30
    ai_timeout_seconds: float = 20.0

    ai_api_url: str = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
    ai_api_key: str = ""
    ai_model: str = "gemini-3.5-flash-lite"

    ai_fallback_api_url: str = "https://api.groq.com/openai/v1/chat/completions"
    ai_fallback_api_key: str = ""
    ai_fallback_model: str = "openai/gpt-oss-20b"

    model_config = SettingsConfigDict(env_file=".env", case_sensitive=False, extra="ignore")

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]

    @property
    def has_ai_llm(self) -> bool:
        return bool(self.ai_api_key.strip() or self.ai_fallback_api_key.strip() or "localhost" in self.ai_api_url)


@lru_cache
def get_settings() -> Settings:
    return Settings()
