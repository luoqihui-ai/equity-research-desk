"""Atomic research decisions and document access, scoped to the signed-in owner."""
from __future__ import annotations

import hashlib
import os
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from . import ingest
from .db import Database, Research, Source, uid
from .schemas import Action, Preview, Project, Rejected, Start

MAX_UPLOAD = 20 * 1024 * 1024
LABELS = {"trend": "归母净利润趋势", "peers": "同行对比", "breakdown": "毛利率拆解"}
ACTIVE = ("pending", "running")


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def activity(text: str) -> dict:
    return {"at": now(), "text": text}


def event(p: Research, text: str):
    p.events = [activity(text), *p.events]


def conflict(message="当前状态无法执行此操作，请刷新后再试。"):
    raise Rejected(409, "state_conflict", message)


def domain_message(error: ValueError) -> str:
    """Only the validation messages written by our domain modules are public."""
    trace = error.__traceback__
    while trace and trace.tb_next:
        trace = trace.tb_next
    if trace and trace.tb_frame.f_globals.get("__name__") in {ingest.__name__, "app.finance"}:
        return str(error)
    return "资料校验失败，请核对字段、期间和单位。"


def project(session: Session, owner: str, key: str) -> Research:
    row = session.scalar(select(Research).filter_by(id=key, owner_id=owner))
    if row is None:
        raise Rejected(404, "not_found", "找不到该研究。")
    return row


def source(session: Session, owner: str, key: str) -> Source:
    row = session.scalar(select(Source).filter_by(id=key, owner_id=owner, revoked=False))
    if row is None:
        raise Rejected(404, "source_unavailable", "资料不可用，请重新选择。")
    return row


def save_upload(db: Database, owner: str, filename: str, content: bytes) -> Preview:
    if (not filename or len(filename) > 255 or filename != Path(filename).name
            or any(ch in filename for ch in ("/", "\\", ":"))
            or not filename.isprintable() or filename.startswith(".")
            or filename.strip() != filename
            or Path(filename).suffix.lower() not in {".csv", ".xlsx"}):
        raise Rejected(422, "invalid_filename", "请选择文件名安全的 CSV 或 XLSX 表格。")
    if len(content) > MAX_UPLOAD:
        raise Rejected(413, "upload_too_large", "文件超过 20 MB。")
    try:
        preview = ingest.preview(filename, content)
    except ValueError as error:
        raise Rejected(422, "invalid_document", domain_message(error)) from None
    info = Preview(id=uid(), **preview)
    src = Source(
        id=info.id, owner_id=owner, filename=filename, created_at=now(),
        field_spec=info.model_dump(include={"headers", "fields"}),
        digest=hashlib.sha256(content).hexdigest(),
    )
    # No user-supplied path ever participates in filesystem access.
    path = db.files / src.id
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(content)
        with db.write() as session:
            session.add(src)
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return info


def verify_mapping(src: Source, mapping: dict[str, str]):
    spec = src.field_spec
    keys = {item["key"] for item in spec["fields"]}
    required = {item["key"] for item in spec["fields"] if item["required"]}
    targets = list(mapping.values())
    if (not required <= mapping.keys() <= keys or not set(targets) <= set(spec["headers"])
            or len(set(targets)) != len(targets)):
        raise Rejected(422, "invalid_mapping", "请逐项匹配必填字段，每列只能使用一次。")


def create(db: Database, owner: str, start: Start) -> Project:
    if not start.confirmed:
        conflict("请先确认资料使用范围、字段与可比口径。")
    mapping = {key: value for key, value in start.mapping.items() if value}
    with db.write() as session:
        if start.import_id:
            verify_mapping(source(session, owner, start.import_id), mapping)
        elif mapping:
            raise Rejected(422, "invalid_mapping", "请先选择映射所用的资料。")
        p = Research(
            owner_id=owner, question=start.question, as_of=start.as_of,
            subject=start.subject, source_id=start.import_id, mapping=mapping,
            created_at=now(), status="pending",
            tasks=[{"key": key, "status": "pending"} for key in ("finance", "industry")],
            events=[activity("已确认资料和口径，发起财务与同行研究")],
        )
        session.add(p)
        session.flush()
        return Project.present(p)


def revoke(session: Session, p: Research):
    affected = [p]
    if p.source_id:
        src = source(session, p.owner_id, p.source_id)
        # Only this owner's current copies belong to this authorization.
        # Keep revoked IDs closed even if a future import has identical bytes.
        copies = (Source.owner_id == p.owner_id, Source.digest == src.digest, Source.revoked.is_(False))
        affected = session.scalars(
            select(Research).where(
                Research.owner_id == p.owner_id,
                Research.source_id.in_(select(Source.id).where(*copies)),
                Research.status != "revoked",
            )
        ).all()
        session.execute(update(Source).where(*copies).values(revoked=True))
    for row in affected:
        row.revision += 1
        row.status = "revoked"
        event(row, "资料权限已撤销，关联成果已停止展示")


def transition(p: Research, state: str):
    # A new generation invalidates any worker which read a previous snapshot.
    p.revision += 1
    p.status, p.error = state, None
    p.tasks = [
        {**item, "status": state} if item["status"] != "completed" else item
        for item in p.tasks
    ]


def act(db: Database, owner: str, key: str, command: Action) -> tuple[Project, bool]:
    """Commit the action and its audit event together; only enqueue after commit."""
    op, value = command.action, command.value
    queue = False
    with db.write() as session:
        p = project(session, owner, key)
        if op == "revoke":
            if not command.confirmed:
                conflict("请先确认撤销资料权限。")
            if p.status != "revoked":
                revoke(session, p)
        elif p.status == "revoked":
            conflict("资料权限已撤销。")
        elif op == "note":
            if not value:
                raise Rejected(422, "empty_note", "请填写笔记。")
            event(p, f"笔记 · {value}")
        elif op in {"save", "unsave"}:
            if (value not in LABELS or not p.analysis or not p.analysis.get(value)
                    or value == "breakdown" and p.suggestion != "accepted"):
                conflict("该成果尚不可用。")
            if op == "save" and value not in p.saved:
                p.saved = [*p.saved, value]
                event(p, f"已保存{LABELS[value]}")
            elif op == "unsave" and value in p.saved:
                p.saved = [item for item in p.saved if item != value]
                event(p, f"已取消保存{LABELS[value]}")
        elif op == "defer":
            if p.suggestion == "pending":
                p.suggestion = "deferred"
                event(p, "已暂缓毛利率拆解，未追加任务")
            elif p.suggestion != "deferred":
                conflict()
        elif op == "accept":
            if p.suggestion in {"pending", "deferred"} and p.status == "completed":
                p.suggestion = "accepted"
                p.tasks = [*p.tasks, {"key": "breakdown", "status": "pending"}]
                transition(p, "pending")
                event(p, "已确认追加毛利率拆解")
                queue = True
            elif p.suggestion != "accepted":
                conflict("没有可追加的建议。")
        elif op == "pause" and p.status in ACTIVE:
            transition(p, "paused")
            event(p, "已暂停，保留已完成的工作")
        elif op == "cancel" and p.status in (*ACTIVE, "paused", "failed"):
            transition(p, "cancelled")
            event(p, "已取消未完成的任务")
        elif ((op == "resume" and p.status == "paused")
              or (op == "retry" and p.status in {"failed", "cancelled"})):
            transition(p, "pending")
            event(p, "已继续未完成的工作")
            queue = True
        else:
            conflict()
        return Project.present(p), queue
