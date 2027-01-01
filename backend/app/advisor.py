"""Optional interpretation of reviewed, fixed public cases. No document input."""

import json
import os
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from dotenv import dotenv_values
from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator

_APP = Path(__file__).resolve().parent
_ENV = _APP.parent / ".env"
PROMPT = _APP / "prompts" / "advisor-v1.txt"

# Approved corpus is deliberately separate from user workspaces. The source
# references refer to docs/PRD/产品设计/02-专业投研分析方法与估值模型.md §§ 1–3.
_EVIDENCE = {
    "E1": "宁德时代合并毛利率增加 1.828 个百分点。2025 年报第 116 页。",
    "E2": "动力和储能系统毛利率分别下降约 0.10、0.13 个百分点。宁德时代 2024 年报第 20 页、2025 年报第 24～25 页。",
    "E3": "合并扣除动力和储能后，其余业务组内影响 +1.969，占比影响 −0.901，合计 +1.068 个百分点。根据宁德时代两期分产品表和合并利润表倒算。",
    "E4": "亿纬锂能合并毛利率下降 1.24 个百分点，比亚迪下降 1.69 个百分点。两家公司 2025 年报第 90、126 页。",
    "E5": "宁德时代的目标范围是动力电池系统。亿纬锂能的动力电池边界待核，比亚迪汽车及相关产品等范围更广。三家公司 2025 年报第 25、20、30 页。",
    "E6": "合并营业收入与营业成本仅说明合计数。样本不含原料采购价格、实际用量、库存和合同。宁德时代 2025 年报第 116 页。",
}
CASES = {
    "margin": ("为什么合并毛利率上升而主要产品的毛利率下降？", ("E1", "E2", "E3")),
    "mix": ("其余业务组内影响和合计贡献有什么区别？", ("E1", "E3")),
    "peers": ("样本公司合并毛利率的变化能否代表整个行业？", ("E1", "E4")),
    "product": ("可以将三家公司按动力电池毛利率排名吗？", ("E5",)),
    "cause": ("合并收入和成本能证明原材料降价是主因吗？", ("E1", "E6")),
}


class AdvisorError(Exception):
    """Public errors never include provider exceptions, credentials or documents."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def sample_input(case_id: str) -> dict:
    if not isinstance(case_id, str) or case_id not in CASES:
        raise AdvisorError("NOT_SAMPLE", "只允许核验清单中的固定公开样本。")
    question, ids = CASES[case_id]
    return {
        "period": "2025 年与 2024 年比较，资料截至 2026-04-01",
        "question": question,
        "evidence": {key: _EVIDENCE[key] for key in ids},
    }


class Settings(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True, frozen=True)
    provider: str = Field(pattern=r"^[\w.-]{1,48}$")
    name: str = Field(pattern=r"^[\w./:-]{1,96}$")
    base_url: str
    api_key: SecretStr = Field(min_length=1)
    timeout_seconds: float = Field(default=30, ge=1, le=90)
    max_tokens: int = Field(default=800, ge=128, le=2048)
    temperature: float = Field(default=0.1, ge=0, le=1)
    max_retries: int = Field(default=1, ge=0, le=1)

    @field_validator("base_url")
    @classmethod
    def check_url(cls, value: str) -> str:
        url = urlsplit(value)
        if (url.scheme != "https" or not url.hostname or url.username is not None
                or url.query or url.fragment or "\\" in value or any(c.isspace() for c in value)):
            raise ValueError("模型服务需为无凭证的 HTTPS 地址。")
        return value.rstrip("/")


def load_settings() -> Settings:
    """Do not inherit keys, endpoint or authorizations from the shell or siblings."""
    try:
        env = dotenv_values(_ENV, interpolate=False)
        flags = ("MODEL_ENABLED", "MODEL_SAMPLE_AUTHORIZED", "MODEL_FREE_CONFIRMED")
        if os.getenv("MODEL_API_KEY") == "" or not all(env.get(k) == "true" for k in flags):
            raise AdvisorError("DISABLED", "请先确认服务、公开样本使用范围和零费用额度。")
        settings = Settings.model_validate({
            name: env["MODEL_" + name.upper()] for name in Settings.model_fields
            if "MODEL_" + name.upper() in env
        })
        secret = settings.api_key.get_secret_value()
        if any(ch.isspace() for ch in secret) or any(
            secret in text for text in (settings.provider, settings.name, settings.base_url)
        ):
            raise ValueError
        return settings
    except AdvisorError:
        raise
    except Exception:
        raise AdvisorError("CONFIG", "请检查本地模型服务的配置。") from None


class Advice(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    summary: str = Field(min_length=1, max_length=1000)
    evidence_ids: list[str] = Field(min_length=1, max_length=6)
    next_check: str = Field(min_length=1, max_length=500)

    @field_validator("summary", "next_check")
    @classmethod
    def check_text(cls, text: str) -> str:
        # Quantitative fields are always rendered from source IDs, never generated.
        text = text.strip()
        if (not re.fullmatch(r"[\u3400-\u9fff，。！？、：；（）“”‘’《》\u3000 ]+", text)
                or not re.search(r"[\u3400-\u9fff]", text)
                or re.search(r"百分之|千分之|[零〇一二三四五六七八九十两百千万亿点]+(?:亿|万|千|元|个百分点|个点|倍|成)", text)
                or re.search(r"买入|卖出|做空|加仓|减仓|建仓|交易指令", text)):
            raise ValueError
        return text


def parse_advice(content: str, case_id: str) -> Advice:
    """Permit a Markdown fence, but never unknown, missing or duplicate references."""
    expected = sample_input(case_id)["evidence"]
    try:
        fenced = re.fullmatch(r"\s*```(?:json)?\s*(.*?)\s*```\s*", content, re.S | re.I)
        advice = Advice.model_validate_json(fenced[1] if fenced else content)
        if sorted(advice.evidence_ids) != sorted(expected):
            raise ValueError
        return advice
    except (ValueError, TypeError):
        raise AdvisorError("STRUCTURE", "模型解读或来源未通过校验，保留本地复算结果。") from None


@dataclass
class Attempt:
    case_id: str
    retry: int
    timestamp: str
    request_id: str = "-"
    input_tokens: int | None = None
    output_tokens: int | None = None
    elapsed: float = 0
    error: str = ""
    long_answer: bool = False


def _answer(response: httpx.Response, attempt: Attempt, secret: str) -> Advice:
    response.raise_for_status()
    if len(response.content) > 256 * 1024:
        raise AdvisorError("STRUCTURE", "模型响应超出大小限制。")
    try:
        data = response.json()
        rid = data.get("id", "")
        if (isinstance(rid, str) and re.fullmatch(r"[a-zA-Z0-9_.:-]{1,96}", rid)
                and secret not in rid and not rid.startswith(("sk-", "AKID", "AKIA", "AKLT"))):
            attempt.request_id = rid
        usage = data.get("usage") or {}
        for name, field in (("prompt_tokens", "input_tokens"), ("completion_tokens", "output_tokens")):
            count = usage.get(name)
            if type(count) is int and count >= 0:
                setattr(attempt, field, count)
        answer = parse_advice(data["choices"][0]["message"]["content"], attempt.case_id)
        attempt.long_answer = len(answer.summary) > 160 or len(answer.next_check) > 80
        return answer
    except (TypeError, KeyError, IndexError, ValueError, AttributeError):
        raise AdvisorError("STRUCTURE", "模型返回格式异常，保留本地复算结果。") from None


def explain_sample(case_id: str, *, confirmed: bool = False,
                   on_attempt: Callable[[Attempt], None] | None = None) -> Advice:
    """One explicit human decision, one reviewed sample. No uploads or free text."""
    if confirmed is not True:
        raise AdvisorError("NOT_CONFIRMED", "请核对待发送的样本并确认。")
    sample = sample_input(case_id)
    cfg = load_settings()
    secret = cfg.api_key.get_secret_value()
    try:
        payload = {
            "model": cfg.name, "max_tokens": cfg.max_tokens,
            "temperature": cfg.temperature, "stream": False,
            "messages": [
                {"role": "system", "content": PROMPT.read_text(encoding="utf-8")},
                {"role": "user", "content": json.dumps(sample, ensure_ascii=False)},
            ],
        }
        with httpx.Client(timeout=cfg.timeout_seconds, follow_redirects=False, trust_env=False) as client:
            for retry in range(cfg.max_retries + 1):
                attempt = Attempt(case_id, retry, datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
                start = time.monotonic()
                try:
                    response = client.post(
                        cfg.base_url + "/chat/completions", json=payload,
                        headers={"Authorization": "Bearer " + secret},
                    )
                    return _answer(response, attempt, secret)
                except AdvisorError as exc:
                    attempt.error = exc.code
                    if exc.code != "STRUCTURE" or retry == cfg.max_retries:
                        raise
                except httpx.ConnectError:
                    attempt.error = "CONNECT"
                    if retry == cfg.max_retries:
                        raise AdvisorError("CONNECT", "无法连接模型服务。") from None
                except httpx.TimeoutException:
                    # Delivery/charging is unknown after a timeout. Never resend automatically.
                    attempt.error = "TIMEOUT"
                    raise AdvisorError("TIMEOUT", "模型请求超时，未自动重发。") from None
                except Exception:
                    attempt.error = "PROVIDER"
                    raise AdvisorError("PROVIDER", "模型服务不可用，请检查服务与额度。") from None
                finally:
                    attempt.elapsed = time.monotonic() - start
                    if on_attempt:
                        on_attempt(attempt)
    except AdvisorError:
        raise
    except Exception:
        raise AdvisorError("UNAVAILABLE", "无法完成模型解读，请检查本地配置与记录目录。") from None
    raise AdvisorError("UNAVAILABLE", "模型解读不可用。")
