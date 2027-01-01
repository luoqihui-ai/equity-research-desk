from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, FastAPI, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import select
from starlette.datastructures import Headers, UploadFile
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Receive, Scope, Send

from . import auth, jobs, store
from .db import Database, Research, data_path
from .schemas import (
    Action, Analysis, Failure, Health, Identifier, Input, Preview, Project, Rejected, SessionInfo, Start,
)

PREFIX = "/api/v1"
ORIGINS = {
    f"http://{host}:{port}" for host in ("localhost", "127.0.0.1", "[::1]") for port in (3216, 8216)
}
Current = Annotated[str, Depends(auth.require_owner)]
router = APIRouter(
    prefix=PREFIX,
    responses={n: {"model": Failure} for n in (400, 401, 403, 404, 409, 413, 422, 500)},
)


def failure(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


class LocalRequests:
    """Reject untrusted browser origins and cap uploads, even with chunked transport."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = Headers(scope=scope)
        origin = headers.get("origin")
        host = headers.get("host", "").split(":", 1)[0]
        permitted = host in {"127.0.0.1", "localhost", "testserver"} or headers.get("host", "").startswith("[::1]")
        if not permitted or (origin and origin not in ORIGINS) or headers.get("sec-fetch-site") == "cross-site":
            return await failure(403, "origin", "仅限本地工作台访问。")(scope, receive, send)
        limit = store.MAX_UPLOAD + 64 * 1024 if scope["path"] == PREFIX + "/imports" else 64 * 1024
        length = headers.get("content-length", "0")
        if not length.isdecimal() or len(length) > 12 or int(length) > limit:
            return await failure(413, "too_large", "请求过大，单个表格最多 20 MB。")(scope, receive, send)
        received = 0
        started = False

        async def limited_receive():
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > limit:
                raise HTTPException(413)
            return message

        async def no_store(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                message["headers"].append((b"cache-control", b"private, no-store"))
            await send(message)

        try:
            await self.app(scope, limited_receive, no_store)
        except Exception:
            # Keep framework validation traces, SQL arguments and submitted data private.
            if not started:
                await failure(500, "internal", "暂时无法处理此操作，请稍后重试。")(scope, receive, send)
            else:
                raise


@router.get("/health")
def health() -> Health:
    return Health()


@router.get("/session")
def session(request: Request) -> SessionInfo:
    return SessionInfo(authenticated=auth.current(request) is not None)


@router.post("/session")
def open_session(request: Request, response: Response, payload: Input = Input()) -> SessionInfo:
    return auth.open_workspace(request, response)


@router.post("/logout")
def sign_out(request: Request, response: Response) -> SessionInfo:
    return auth.logout(request, response)


@router.get("/sample")
def public_sample(detail: bool = False) -> Analysis:
    """The public example reads only bundled inputs, never signed-in research."""
    return jobs.sample(detail)


@router.post("/imports", openapi_extra={
    "requestBody": {"required": True, "content": {"multipart/form-data": {"schema": {
        "type": "object", "required": ["file"], "properties": {"file": {"type": "string", "format": "binary"}}
    }}}}
})
async def upload(request: Request, owner: Current) -> Preview:
    async with request.form(max_files=1, max_fields=0) as form:
        file = form.get("file")
        if not isinstance(file, UploadFile):
            raise Rejected(422, "missing_file", "请选择一份表格。")
        content = await file.read(store.MAX_UPLOAD + 1)
        return await run_in_threadpool(
            store.save_upload, request.app.state.db, owner, file.filename or "", content
        )


@router.get("/projects")
def list_projects(request: Request, owner: Current) -> list[Project]:
    with request.app.state.db.read() as session:
        items = session.scalars(
            select(Research).filter_by(owner_id=owner).order_by(Research.created_at.desc(), Research.id.desc())
        )
        return [Project.present(p) for p in items]


@router.post("/projects")
def start(request: Request, owner: Current, payload: Start) -> Project:
    item = store.create(request.app.state.db, owner, payload)
    request.app.state.jobs.submit(item.id)
    return item


@router.get("/projects/{key}")
def detail(request: Request, owner: Current, key: Identifier) -> Project:
    with request.app.state.db.read() as session:
        return Project.present(store.project(session, owner, key))


@router.post("/projects/{key}/actions")
def action(request: Request, owner: Current, key: Identifier, payload: Action) -> Project:
    item, queue = store.act(request.app.state.db, owner, key, payload)
    if queue:
        request.app.state.jobs.submit(item.id)
    return item


def create_app(path: Path | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifecycle(app: FastAPI):
        db = app.state.db = Database(path or data_path())
        runner = app.state.jobs = jobs.Jobs(db)
        try:
            db.migrate()
            runner.start()
            yield
        finally:
            runner.close()
            db.engine.dispose()

    instance = FastAPI(title="金融投研工作台", version="1.0", lifespan=lifecycle, docs_url=None, redoc_url=None)
    instance.add_middleware(LocalRequests)
    instance.include_router(router)

    @instance.exception_handler(Rejected)
    async def rejected(_: Request, exc: Rejected):
        return JSONResponse(Failure(error=exc.problem).model_dump(), status_code=exc.status)

    @instance.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError):
        return failure(422, "invalid_input", "参数不完整或格式不正确，请检查输入。")

    @instance.exception_handler(HTTPException)
    async def http_error(_: Request, exc: HTTPException):
        messages = {404: "请求的资源不存在。", 405: "该操作不受支持。", 413: "请求超过大小限制。"}
        return failure(exc.status_code, "http_error", messages.get(exc.status_code, "请求格式不正确。"))

    return instance


app = create_app()
