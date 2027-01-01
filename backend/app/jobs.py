"""Small durable worker. All calculations are local and safe to replay."""
import hashlib
from concurrent.futures import ThreadPoolExecutor

from pydantic import ValidationError
from sqlalchemy import select

from . import finance, ingest, store
from .db import Database, Research
from .schemas import Analysis, Rejected


def sample(detail: bool = False) -> Analysis:
    analysis = finance.analyze(finance.sample_rows(), "2026-04-01", "")
    return Analysis.model_validate(analysis if detail else {**analysis, "breakdown": []})


class Jobs:
    def __init__(self, db: Database):
        self.db = db
        self.executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="analysis")

    def start(self):
        with self.db.write() as session:
            pending = session.scalars(select(Research).where(Research.status.in_(store.ACTIVE))).all()
            keys = [row.id for row in pending]
            for row in pending:
                if row.status == "running":
                    store.transition(row, "pending")
                    store.event(row, "服务恢复，继续核对未完成的任务")
        for key in keys:
            self.submit(key)

    def submit(self, key: str):
        self.executor.submit(self._run, key)

    def close(self):
        self.executor.shutdown(wait=True, cancel_futures=True)

    def _run(self, key: str):
        # Never hold a transaction open while parsing a user document.
        with self.db.write() as session:
            row = session.get(Research, key)
            if row is None or row.status != "pending":
                return
            store.transition(row, "running")
            revision = row.revision
        result, error = None, None
        try:
            if row.source_id:
                with self.db.read() as session:
                    src = store.source(session, row.owner_id, row.source_id)
                content = (self.db.files / src.id).read_bytes()
                if hashlib.sha256(content).hexdigest() != src.digest:
                    raise Rejected(409, "different_version", "资料版本已变化，请重新导入并确认。")
                rows = ingest.parse(src.filename, content, row.mapping)
            else:
                rows = finance.sample_rows()
            data = finance.analyze(rows, row.as_of, row.subject)
            if row.suggestion != "accepted":
                data = {**data, "breakdown": []}
            elif not data.get("breakdown"):
                raise Rejected(409, "incomplete", "已核对来源，但拆解所需的分项数据仍不足。")
            result = Analysis.model_validate(data).model_dump(mode="json")
        except Rejected as exc:
            error = exc.problem.message
        except ValidationError:
            error = "资料或结果校验失败，请核对来源后重试。"
        except ValueError as exc:
            error = store.domain_message(exc)
        except Exception:
            error = "分析暂时不可用，请核对资料后重试。"
        with self.db.write() as session:
            p = session.get(Research, key)
            if p is None or p.status != "running" or p.revision != revision:
                return
            if error is not None or result is None:
                store.transition(p, "failed")
                p.error = error or "未能生成分析。"
                store.event(p, "核对失败，已保留此前的成果")
            else:
                store.transition(p, "completed")
                p.analysis = result
                if p.suggestion == "accepted":
                    store.event(p, "财务分析已提交毛利率拆解")
                else:
                    p.suggestion = "pending" if result["can_suggest"] else "none"
                    store.event(p, "财务分析已核对报表")
                    store.event(p, "行业研究已核对可比范围")
