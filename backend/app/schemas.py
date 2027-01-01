from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, StringConstraints, field_validator

Identifier = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{32}$")]
Status = Literal["pending", "running", "completed", "paused", "failed", "cancelled", "revoked"]
ResultKey = Literal["trend", "peers", "breakdown"]
NormalText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class SessionInfo(BaseModel):
    authenticated: bool


class Health(BaseModel):
    status: Literal["ok"] = "ok"


class FieldInfo(BaseModel):
    key: str
    label: str
    required: bool


class Preview(BaseModel):
    id: Identifier
    headers: list[str]
    sample: list[list[str]]
    mapping: dict[str, str]
    row_count: int
    fields: list[FieldInfo]


class Start(Input):
    question: str = Field(min_length=1, max_length=500)
    as_of: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    subject: str = Field(default="", max_length=100)
    import_id: Identifier | None = None
    mapping: dict[NormalText, str] = Field(default_factory=dict, max_length=100)
    confirmed: bool = Field(strict=True)

    @field_validator("as_of")
    @classmethod
    def calendar_date(cls, value: str):
        date.fromisoformat(value)
        return value


class Action(Input):
    action: Literal[
        "defer", "accept", "save", "unsave", "pause", "resume", "cancel", "retry", "revoke", "note"
    ]
    value: str | None = Field(default=None, max_length=1000)
    confirmed: bool = Field(default=False, strict=True)


class Citation(BaseModel):
    title: str
    location: str
    value: str
    url: str | None


class Evidence(BaseModel):
    title: str
    formula: str
    detail: str
    sources: list[Citation]


class Trend(BaseModel):
    year: int
    profit: FiniteFloat | None
    margin: FiniteFloat | None
    profit_evidence: Evidence | None
    margin_evidence: Evidence | None


class Peer(BaseModel):
    company: str
    code: str
    margin: FiniteFloat | None
    prior_margin: FiniteFloat | None
    delta: FiniteFloat | None
    product_margin: FiniteFloat | None
    product_status: Literal["可用", "待核", "排除"]
    reason: str
    evidence: Evidence | None
    product_evidence: Evidence | None


class Signal(BaseModel):
    label: str
    delta: FiniteFloat | None
    evidence: Evidence


class Contribution(BaseModel):
    label: str
    mix: FiniteFloat
    within: FiniteFloat
    total: FiniteFloat
    evidence: Evidence


class Analysis(BaseModel):
    company: str
    code: str
    year: int
    prior_year: int
    source_count: int
    trend: list[Trend]
    peers: list[Peer]
    signals: list[Signal]
    breakdown: list[Contribution]
    can_suggest: bool
    warnings: list[str]


class Task(BaseModel):
    key: Literal["finance", "industry", "breakdown"]
    status: Status


class Event(BaseModel):
    at: str
    text: str


class Project(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: Identifier
    question: str
    as_of: str
    created_at: str
    status: Status
    is_sample: bool
    suggestion: Literal["none", "pending", "deferred", "accepted"]
    tasks: list[Task]
    analysis: Analysis | None
    saved: list[ResultKey]
    events: list[Event]
    error: str | None

    @classmethod
    def present(cls, row):
        # Revocation denies access without destroying the user's annotations or
        # the original audit history. Do not hydrate content from a revoked row.
        if row.status == "revoked":
            return cls(
                id=row.id, as_of=row.as_of, created_at=row.created_at, status=row.status,
                is_sample=row.is_sample, question="已撤销资料权限", suggestion="none",
                tasks=[], saved=[], analysis=None, error=None, events=row.events[:1],
            )
        return cls.model_validate(row)


class Problem(BaseModel):
    code: str
    message: str


class Failure(BaseModel):
    error: Problem


class Rejected(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(code)
        self.status = status
        self.problem = Problem(code=code, message=message)
