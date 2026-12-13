"""Вход по паролю из APP_PASSWORD. Сессия — подписанная cookie."""

from __future__ import annotations

import hmac
import time
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Request, Response
from itsdangerous import BadSignature, SignatureExpired, TimestampSigner
from pydantic import BaseModel

from ..config import get_settings

COOKIE = "moat_session"
router = APIRouter(prefix="/api/auth", tags=["auth"])
_fails: dict[str, deque] = defaultdict(deque)
MAX_FAILS, WINDOW = 5, 600


def _signer() -> TimestampSigner:
    return TimestampSigner(get_settings().secret_key, salt="moat-session")


def auth_required() -> bool:
    return bool(get_settings().app_password)


def is_authenticated(request: Request) -> bool:
    if not auth_required():
        return True
    token = request.cookies.get(COOKIE)
    if not token:
        return False
    try:
        _signer().unsign(token, max_age=get_settings().session_days * 86400)
        return True
    except (BadSignature, SignatureExpired):
        return False


class LoginIn(BaseModel):
    password: str


@router.get("/me")
def me(request: Request):
    return {"auth_required": auth_required(), "authenticated": is_authenticated(request)}


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response):
    st = get_settings()
    ip = request.client.host if request.client else "?"
    q = _fails[ip]
    now = time.time()
    while q and now - q[0] > WINDOW:
        q.popleft()
    if len(q) >= MAX_FAILS:
        raise HTTPException(429, "Слишком много попыток. Попробуйте через 10 минут.")
    if not st.app_password or not hmac.compare_digest(body.password.encode(), st.app_password.encode()):
        q.append(now)
        raise HTTPException(401, "Неверный пароль")
    q.clear()
    token = _signer().sign(b"owner").decode()
    response.set_cookie(
        COOKIE,
        token,
        max_age=st.session_days * 86400,
        httponly=True,
        samesite="lax",
        secure=request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https",
    )
    return {"ok": True}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE)
    return {"ok": True}
