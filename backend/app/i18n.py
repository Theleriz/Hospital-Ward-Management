"""Language of the messages the API returns: Russian (default) or English.

The frontend sends its interface language in the X-MedBase-Lang header on every
request. LanguageMiddleware keeps it in a context variable for the duration of
the request, and tr() picks the matching text. Without the header (scripts,
tests, older clients) messages stay in Russian, as before.

Stored data (alert descriptions, assignment reasons) is written in Russian and
translated on the client like any other data text.
"""

from contextvars import ContextVar
from typing import Literal

from starlette.types import ASGIApp, Receive, Scope, Send

Lang = Literal["ru", "en"]

HEADER = b"x-medbase-lang"
_lang: ContextVar[Lang] = ContextVar("medbase_lang", default="ru")


def current_lang() -> Lang:
    return _lang.get()


def tr(ru: str, en: str) -> str:
    """The message in the language of the current request."""
    return en if _lang.get() == "en" else ru


def plural_ru(value: int, one: str, few: str, many: str) -> str:
    """Russian word form for a count: 1 попытка, 2 попытки, 5 попыток."""
    if 11 <= value % 100 <= 14:
        return many
    if value % 10 == 1:
        return one
    return few if 2 <= value % 10 <= 4 else many


def plural_en(value: int, one: str, other: str) -> str:
    return one if value == 1 else other


class LanguageMiddleware:
    """Pure ASGI middleware: sets the request language from X-MedBase-Lang."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        lang: Lang = "ru"
        for name, value in scope.get("headers", ()):
            if name == HEADER:
                lang = "en" if value.strip().lower() == b"en" else "ru"
                break
        token = _lang.set(lang)
        try:
            await self.app(scope, receive, send)
        finally:
            _lang.reset(token)
