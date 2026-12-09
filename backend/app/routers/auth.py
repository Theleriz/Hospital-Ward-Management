"""Login, logout and the current user (UC-6, Lab 05: badge with PIN)."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field, field_validator
from psycopg import Error as DatabaseError
from psycopg_pool import PoolTimeout

from app.auth import SESSION_KEY, User, authenticate, current_user
from app.config import settings
from app.i18n import current_lang, plural_en, plural_ru, tr

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginRequest(BaseModel):
    # The badge reader types the badge ID like a keyboard
    badge_id: str = Field(min_length=1, max_length=32)
    # None only in the demo badge-only mode (MEDBASE_DEMO_BADGE_LOGIN)
    pin: str | None = Field(default=None, pattern=r"^[0-9]{4,8}$")

    @field_validator('badge_id')
    @classmethod
    def badge_is_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError(tr('Бейдж не должен быть пустым', 'The badge must not be empty'))
        return value


def _lockout_message(retry_after: int) -> str:
    attempts = settings.login_max_failures
    if current_lang() == "en":
        if retry_after < 60:
            remaining = f"{retry_after} {plural_en(retry_after, 'second', 'seconds')}"
        else:
            minutes = (retry_after + 59) // 60
            remaining = f"{minutes} {plural_en(minutes, 'minute', 'minutes')}"
        return f"{attempts} failed sign-in {plural_en(attempts, 'attempt', 'attempts')}! Try again in {remaining}."
    attempt_word = plural_ru(attempts, "неудачная попытка", "неудачные попытки", "неудачных попыток")
    if retry_after < 60:
        remaining = f"{retry_after} {plural_ru(retry_after, 'секунду', 'секунды', 'секунд')}"
    else:
        minutes = (retry_after + 59) // 60
        remaining = f"{minutes} {plural_ru(minutes, 'минуту', 'минуты', 'минут')}"
    return f"У вас {attempts} {attempt_word} входа! Повторите попытку через {remaining}."


@router.post("/login")
def login(body: LoginRequest, request: Request) -> User:
    badge_id = body.badge_id.strip()
    if body.pin is None and not settings.demo_badge_login:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, tr("Введите PIN", "Enter your PIN"))

    try:
        with request.app.state.pool.connection() as conn:
            result = authenticate(conn, badge_id, body.pin)
        # The context above committed the failed-attempt counter too.
    except (DatabaseError, PoolTimeout):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, tr('Вход временно недоступен', 'Sign-in is temporarily unavailable')) from None

    if result.retry_after:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            _lockout_message(result.retry_after),
            headers={"Retry-After": str(result.retry_after)},
        )

    if result.user is None:
        # Same answer for an unknown badge and a wrong PIN
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, tr("Неверный бейдж или PIN", "Wrong badge or PIN"))

    request.session.clear()
    request.session[SESSION_KEY] = result.user.model_dump(mode="json")
    return result.user


class LoginOptions(BaseModel):
    # Demo: the badge alone logs in, the login screen does not ask for the PIN
    badge_only: bool


@router.get("/options")
def options() -> LoginOptions:
    """How the login screen should ask: with or without the PIN."""
    return LoginOptions(badge_only=settings.demo_badge_login)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request) -> Response:
    request.session.clear()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me")
def me(user: User = Depends(current_user)) -> User:
    return user
