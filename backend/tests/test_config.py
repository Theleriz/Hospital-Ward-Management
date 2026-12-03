import os

import pytest
from pydantic import ValidationError

from app.config import Settings


@pytest.fixture(autouse=True)
def isolated_settings_environment(monkeypatch, tmp_path):
    for name in tuple(os.environ):
        if name.upper().startswith("MEDBASE_"):
            monkeypatch.delenv(name)
    monkeypatch.chdir(tmp_path)


def test_defaults_without_local_env():
    settings = Settings()

    assert settings.session_secret == "dev-only-session-secret-change-me"
    assert settings.session_https_only is False
    assert settings.session_max_age_seconds == 43200
    assert settings.login_max_failures == 5
    assert settings.login_lockout_seconds == 300
    assert settings.demo_badge_login is False
    assert settings.simulator_enabled is True
    assert settings.escalation_enabled is True
    assert settings.board_allowed_networks == "127.0.0.0/8,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
    assert settings.board_trusted_proxies == "127.0.0.0/8,::1/128,172.16.0.0/12"
    assert settings.board_screen_tokens == ""


def test_settings_read_environment_overrides(monkeypatch):
    overrides = {
        "session_secret": "test-session-marker",
        "session_max_age_seconds": "3600",
        "login_max_failures": "3",
        "login_lockout_seconds": "90",
        "board_allowed_networks": "192.0.2.0/24,::1/128",
        "board_trusted_proxies": "",
        "board_screen_tokens": "first-test-screen,second-test-screen",
    }
    for name, value in overrides.items():
        monkeypatch.setenv(f"MEDBASE_{name.upper()}", value)

    settings = Settings()

    assert settings.session_secret == overrides["session_secret"]
    assert settings.session_max_age_seconds == 3600
    assert settings.login_max_failures == 3
    assert settings.login_lockout_seconds == 90
    assert settings.board_allowed_networks == overrides["board_allowed_networks"]
    assert settings.board_trusted_proxies == ""
    assert settings.board_screen_tokens == overrides["board_screen_tokens"]
    assert overrides["session_secret"] not in repr(settings)
    assert overrides["board_screen_tokens"] not in repr(settings)


def test_dotenv_is_loaded_by_compose_not_backend(tmp_path):
    (tmp_path / ".env").write_text("MEDBASE_SESSION_HTTPS_ONLY=true\n", encoding="utf-8")

    assert Settings().session_https_only is False


@pytest.mark.parametrize(
    ("field", "enabled", "disabled"),
    [
        ("session_https_only", "true", "false"),
        ("demo_badge_login", "ON", "off"),
        ("simulator_enabled", "yes", "no"),
        ("escalation_enabled", "1", "0"),
    ],
)
def test_boolean_settings(monkeypatch, field, enabled, disabled):
    variable = f"MEDBASE_{field.upper()}"
    monkeypatch.setenv(variable, enabled)
    assert getattr(Settings(), field) is True

    monkeypatch.setenv(variable, disabled)
    assert getattr(Settings(), field) is False


@pytest.mark.parametrize(
    ("field", "value", "error_type"),
    [
        ("session_secret", "", "string_too_short"),
        ("session_https_only", "invalid-test-marker", "bool_parsing"),
        ("demo_badge_login", "maybe", "bool_parsing"),
        ("simulator_enabled", "maybe", "bool_parsing"),
        ("escalation_enabled", "maybe", "bool_parsing"),
        ("session_max_age_seconds", "0", "greater_than_equal"),
        ("session_max_age_seconds", "one-hour", "int_parsing"),
        ("login_max_failures", "0", "greater_than_equal"),
        ("login_max_failures", "1001", "less_than_equal"),
        ("login_lockout_seconds", "0", "greater_than_equal"),
        ("login_lockout_seconds", "86401", "less_than_equal"),
    ],
)
def test_invalid_settings_are_rejected(monkeypatch, field, value, error_type):
    monkeypatch.setenv(f"MEDBASE_{field.upper()}", value)

    with pytest.raises(ValidationError) as error:
        Settings()

    [detail] = error.value.errors(include_input=False)
    assert detail["loc"] == (field,)
    assert detail["type"] == error_type
    assert "input_value=" not in str(error.value)
