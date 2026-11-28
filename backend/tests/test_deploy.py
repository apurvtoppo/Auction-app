"""Deployment settings: production safety checks and serving the built frontend."""

from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import DEFAULT_JWT_SECRET, Settings
from app.main import mount_frontend
from app.routers import health

GOOD_SECRET = "x" * 40


def test_development_has_no_production_problems() -> None:
    assert Settings(app_env="development", admin_pin="1234").production_problems() == []


@pytest.mark.parametrize("pin", ["1234", "2222", "3331", "4444"])
def test_production_rejects_default_and_demo_admin_pins(pin: str) -> None:
    problems = Settings(app_env="production", jwt_secret=GOOD_SECRET, admin_pin=pin)
    assert any("ADMIN_PIN" in p for p in problems.production_problems())


@pytest.mark.parametrize("secret", [DEFAULT_JWT_SECRET, "short"])
def test_production_rejects_default_or_short_jwt_secret(secret: str) -> None:
    settings = Settings(app_env="production", jwt_secret=secret, admin_pin="859301")
    assert any("JWT_SECRET" in p for p in settings.production_problems())


def test_production_accepts_private_values() -> None:
    settings = Settings(app_env="production", jwt_secret=GOOD_SECRET, admin_pin="859301")
    assert settings.production_problems() == []


@pytest.fixture()
def spa_client(tmp_path: Path) -> TestClient:
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "main.js").write_text("console.log(1)")
    (tmp_path.parent / "secret.txt").write_text("nope")
    app = FastAPI()
    app.include_router(health.router, prefix="/api/v1")
    mount_frontend(app, tmp_path)
    return TestClient(app)


def test_frontend_serves_files_and_falls_back_to_index(spa_client: TestClient) -> None:
    assert spa_client.get("/assets/main.js").text == "console.log(1)"
    assert spa_client.get("/").text == "<html>app</html>"
    assert spa_client.get("/bidder/3").text == "<html>app</html>"


def test_frontend_never_shadows_api_or_leaves_its_folder(spa_client: TestClient) -> None:
    assert spa_client.get("/api/v1/health").json() == {"status": "ok"}
    assert spa_client.get("/api/v1/nope").status_code == 404
    assert spa_client.get("/../secret.txt").text == "<html>app</html>"
    assert spa_client.get("/%2e%2e/secret.txt").text != "nope"
