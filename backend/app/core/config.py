"""Application settings, read from environment variables or a local .env file."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_JWT_SECRET = "dev-only-insecure-secret-change-me-before-deploying"
# PINs that are public (the old default and the demo logins), so never valid for a public admin.
UNSAFE_ADMIN_PINS = frozenset({"1234", "0000", "2222", "3331", "3332", "3333", "4444"})


class Settings(BaseSettings):
    """Runtime configuration. Secrets come from `.env`, never from code."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # "production" turns on the safety checks below; anything else is local development.
    app_env: str = "development"
    # Folder with the built frontend (index.html). Empty means the API serves no pages.
    frontend_dist: str = ""

    jwt_secret: str = DEFAULT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 720
    database_url: str = "sqlite:///./auction.db"
    cors_origins: str = "http://localhost:5173"

    admin_username: str = "admin"
    admin_pin: str = "1234"
    admin_display_name: str = "Admin"

    # Anyone can create a spectator profile (email or Google) unless this is false.
    allow_signup: bool = True
    # The OAuth client id from Google Cloud Console. Empty hides "Sign in with Google".
    google_client_id: str = ""

    login_max_failures: int = 5
    login_lockout_seconds: int = 300

    def production_problems(self) -> list[str]:
        """Return the settings that make a public deployment unsafe (empty when fine)."""
        if self.app_env.lower() != "production":
            return []
        problems = []
        if self.jwt_secret == DEFAULT_JWT_SECRET or len(self.jwt_secret) < 32:
            problems.append("JWT_SECRET must be set to a random value of at least 32 characters")
        if self.admin_pin in UNSAFE_ADMIN_PINS:
            problems.append("ADMIN_PIN must be set to a private PIN, not a default or demo one")
        return problems

    @property
    def cors_origin_list(self) -> list[str]:
        """Return CORS origins as a list."""
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return the cached settings instance."""
    return Settings()
