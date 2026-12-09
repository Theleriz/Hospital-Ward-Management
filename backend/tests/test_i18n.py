"""API messages follow the X-MedBase-Lang header; Russian stays the default."""
import pytest

from app.i18n import current_lang, plural_ru, tr


def test_tr_outside_a_request_is_russian():
    assert current_lang() == "ru"
    assert tr("Палата", "Ward") == "Палата"


@pytest.mark.parametrize(("n", "word"), [(1, "попытка"), (3, "попытки"), (5, "попыток"), (11, "попыток"), (21, "попытка")])
def test_plural_ru(n, word):
    assert plural_ru(n, "попытка", "попытки", "попыток") == word


@pytest.mark.parametrize(
    ("headers", "detail"),
    [
        ({}, "Требуется вход"),
        ({"X-MedBase-Lang": "ru"}, "Требуется вход"),
        ({"X-MedBase-Lang": "en"}, "Sign-in required"),
        ({"X-MedBase-Lang": "EN"}, "Sign-in required"),
        ({"X-MedBase-Lang": "kk"}, "Требуется вход"),  # unknown language: the default
    ],
    ids=["no-header", "ru", "en", "en-upper", "unknown"],
)
def test_error_follows_the_header(client, headers, detail):
    response = client.get("/api/alerts", headers=headers)

    assert response.status_code == 401
    assert response.json() == {"detail": detail}


def test_wrong_pin_in_english(client):
    response = client.post(
        "/api/auth/login",
        json={"badge_id": "BADGE-1001", "pin": "0000"},
        headers={"X-MedBase-Lang": "en"},
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Wrong badge or PIN"


def test_language_does_not_leak_between_requests(client):
    client.get("/api/alerts", headers={"X-MedBase-Lang": "en"})

    assert client.get("/api/alerts").json() == {"detail": "Требуется вход"}
