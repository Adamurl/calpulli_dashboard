from typing import Literal
from uuid import UUID

from pydantic import AnyHttpUrl, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url

from app.core.email_address import valid_recipient


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    app_env: Literal["development", "test", "production"] = "development"
    database_url: SecretStr
    supabase_url: AnyHttpUrl | None = None
    supabase_publishable_key: SecretStr | None = Field(default=None, min_length=1)
    supabase_storage_key: SecretStr | None = Field(default=None, min_length=1)
    staff_user_ids: frozenset[UUID] = frozenset()
    wix_webhook_token: SecretStr | None = Field(default=None, min_length=32)
    wix_form_id: str | None = Field(default=None, min_length=1, max_length=200)
    wix_contact_webhook_token: SecretStr | None = Field(default=None, min_length=32)
    wix_contact_form_id: str | None = Field(default=None, min_length=1, max_length=200)
    email_provider: Literal["mock", "gmail", "microsoft"] = "mock"
    email_test_mode: bool = True
    email_allow_custom_test_recipients: bool = False
    email_test_recipient: str | None = None
    email_send_again_token: SecretStr | None = Field(default=None, min_length=32)
    booking_code_secret: SecretStr | None = Field(default=None, min_length=32)
    booking_public_origin: str | None = None
    resend_api_key: SecretStr | None = Field(default=None, min_length=1)
    resend_verification_sender: str | None = None
    resend_booking_test_recipient: str | None = None
    google_client_id: str | None = None
    google_client_secret: SecretStr | None = None
    google_redirect_uri: str | None = None
    google_refresh_token: SecretStr | None = None
    gmail_admin_user_ids: frozenset[UUID] = frozenset()
    gmail_token_encryption_key: SecretStr | None = None
    gmail_sender_email: str | None = None
    gmail_sender_name: str = "Calpulli Tonalehqueh"
    microsoft_tenant_id: UUID | None = None
    microsoft_client_id: UUID | None = None
    microsoft_client_secret: SecretStr | None = Field(default=None, min_length=1)
    microsoft_mailbox: str | None = Field(default=None, max_length=320)
    docs_enabled: bool | None = None
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    cors_origins: list[str] = []
    db_pool_size: int = Field(default=5, ge=1, le=50)
    db_max_overflow: int = Field(default=5, ge=0, le=50)
    db_pool_timeout: int = Field(default=5, ge=1, le=60)
    db_connect_timeout: int = Field(default=3, ge=1, le=30)
    db_statement_timeout_ms: int = Field(default=3000, ge=1, le=60000)

    @field_validator("google_redirect_uri", "gmail_token_encryption_key", mode="before")
    @classmethod
    def blank_google_setting(cls, value: object) -> object:
        return None if value == "" else value

    @field_validator("gmail_token_encryption_key")
    @classmethod
    def gmail_key(cls, value: SecretStr | None) -> SecretStr | None:
        if value is not None:
            from cryptography.fernet import Fernet

            try:
                Fernet(value.get_secret_value().encode("ascii"))
            except (ValueError, UnicodeError):
                raise ValueError("Use a Fernet encryption key") from None
        return value

    @field_validator("google_redirect_uri")
    @classmethod
    def gmail_redirect(cls, value: str | None) -> str | None:
        from urllib.parse import urlsplit

        if value is not None:
            parsed = urlsplit(value)
            if (
                not parsed.hostname
                or parsed.username
                or parsed.password
                or parsed.query
                or parsed.fragment
                or parsed.path != "/api/gmail/callback"
                or not (
                    parsed.scheme == "https"
                    or (parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"})
                )
            ):
                raise ValueError("Use HTTPS (or local HTTP) with /api/gmail/callback")
        return value

    @field_validator("microsoft_mailbox")
    @classmethod
    def graph_mailbox(cls, value: str | None) -> str | None:
        if value is not None and not valid_recipient(value):
            try:
                return str(UUID(value))
            except ValueError:
                raise ValueError("Use an Exchange mailbox UPN or Entra object ID") from None
        return value

    @field_validator("supabase_url")
    @classmethod
    def supabase_origin(cls, value: AnyHttpUrl | None) -> AnyHttpUrl | None:
        if value is not None and (
            value.scheme != "https"
            or value.username
            or value.password
            or value.path not in {None, "/"}
            or value.query
            or value.fragment
        ):
            raise ValueError("SUPABASE_URL must be an HTTPS origin without credentials or a path")
        return value

    @field_validator("database_url")
    @classmethod
    def postgres_url(cls, value: SecretStr) -> SecretStr:
        try:
            url = make_url(value.get_secret_value())
            valid = url.drivername == "postgresql+psycopg" and bool(url.host and url.database)
        except Exception:
            valid = False
        if not valid:
            raise ValueError("DATABASE_URL must be a PostgreSQL psycopg URL with host and database")
        return value

    @field_validator("cors_origins")
    @classmethod
    def explicit_origins(cls, origins: list[str]) -> list[str]:
        from urllib.parse import urlsplit

        for origin in origins:
            parsed = urlsplit(origin)
            if (
                parsed.scheme not in {"http", "https"}
                or not parsed.netloc
                or parsed.path
                or parsed.query
                or parsed.fragment
                or parsed.username
                or "*" in origin
            ):
                raise ValueError("CORS origins must be explicit HTTP(S) origins without paths")
        return origins

    @model_validator(mode="after")
    def production_credentials(self) -> "Settings":
        if self.app_env == "production":
            url = make_url(self.database_url.get_secret_value())
            if not url.password or url.password == "calpulli_dev_only":
                raise ValueError("Production requires externally supplied database credentials")
        return self

    @property
    def expose_docs(self) -> bool:
        return self.docs_enabled if self.docs_enabled is not None else self.app_env == "development"
