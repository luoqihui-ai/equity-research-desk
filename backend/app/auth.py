"""Opaque, rolling sessions for independent local browser workspaces."""
import hashlib
import secrets
import time

from fastapi import Request, Response
from sqlalchemy import delete

from .db import Login, Owner
from .schemas import Rejected, SessionInfo

COOKIE = "research_session"
LIFETIME = 365 * 24 * 3600


def fingerprint(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def current(request: Request) -> str | None:
    raw = request.cookies.get(COOKIE)
    if not raw:
        return None
    with request.app.state.db.read() as session:
        login = session.get(Login, fingerprint(raw))
        if login is not None and login.expires > time.time():
            return login.owner_id
    return None


def require_owner(request: Request) -> str:
    owner = current(request)
    if owner is None:
        raise Rejected(401, "sign_in_required", "当前会话已失效，请重新打开工作台。")
    return owner


def open_workspace(request: Request, response: Response) -> SessionInfo:
    token = request.cookies.get(COOKIE)
    with request.app.state.db.write() as session:
        prior = session.get(Login, fingerprint(token)) if token else None
        now = time.time()
        if prior is not None and prior.expires > now:
            prior.expires = now + LIFETIME
        else:
            # Keep the legacy non-null column opaque. It is never used for access.
            owner = Owner(invite_hash=secrets.token_hex(32))
            session.add(owner)
            session.flush()
            token = secrets.token_urlsafe(32)
            session.add(Login(digest=fingerprint(token), owner_id=owner.id, expires=now + LIFETIME))
    response.set_cookie(
        COOKIE, token, httponly=True, samesite="strict", secure=request.url.scheme == "https",
        max_age=LIFETIME, path="/api/v1",
    )
    return SessionInfo(authenticated=True)


def logout(request: Request, response: Response) -> SessionInfo:
    raw = request.cookies.get(COOKIE)
    if raw:
        with request.app.state.db.write() as session:
            session.execute(delete(Login).where(Login.digest == fingerprint(raw)))
    response.delete_cookie(COOKIE, path="/api/v1", httponly=True, samesite="strict")
    return SessionInfo(authenticated=False)
