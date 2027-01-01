"""Offline contract checks. No provider request, project files or smoke records."""

import importlib.util
import json
from pathlib import Path

import httpx
import pytest

from app import advisor


@pytest.fixture
def config(monkeypatch, tmp_path):
    monkeypatch.setattr(advisor, "_ENV", tmp_path / ".env")
    monkeypatch.delenv("MODEL_API_KEY", raising=False)
    settings = {
        "MODEL_ENABLED": "true",
        "MODEL_FREE_CONFIRMED": "true",
        "MODEL_SAMPLE_AUTHORIZED": "true",
        "MODEL_PROVIDER": "test",
        "MODEL_NAME": "example",
        "MODEL_BASE_URL": "https://research.invalid/v1",
        "MODEL_API_KEY": "fake-for-test",
    }

    def setup(**changes):
        advisor._ENV.write_text(
            "\n".join(f"{k}={v}" for k, v in (settings | changes).items()), encoding="utf-8"
        )

    setup()
    return setup


@pytest.fixture
def requests(monkeypatch):
    original = httpx.Client
    sent = []

    def install(*responses):
        responses = iter(responses)

        def handle(request):
            sent.append(request)
            item = next(responses)
            if isinstance(item, Exception):
                raise item
            return item

        def client(**kwargs):
            assert kwargs["trust_env"] is False and kwargs["follow_redirects"] is False
            return original(transport=httpx.MockTransport(handle), **kwargs)

        monkeypatch.setattr(advisor.httpx, "Client", client)
        return sent

    install()
    return install


def content(**changes):
    return json.dumps({
        "summary": "样本内的合并变化存在分歧，无法推断整个行业。",
        "evidence_ids": ["E1", "E4"],
        "next_check": "样本范围是否可扩大？",
    } | changes, ensure_ascii=False)


def success(text, rid="id-123"):
    return httpx.Response(200, json={
        "id": rid,
        "choices": [{"message": {"content": text}}],
        "usage": {"prompt_tokens": 30, "completion_tokens": 20},
    })


@pytest.mark.parametrize("field", ["MODEL_ENABLED", "MODEL_SAMPLE_AUTHORIZED", "MODEL_FREE_CONFIRMED"])
def test_each_consent_required(field, config, requests):
    sent = requests()
    config(**{field: "false"})
    with pytest.raises(advisor.AdvisorError) as exc:
        advisor.explain_sample("peers", confirmed=True)
    assert exc.value.code == "DISABLED"
    assert not sent


@pytest.mark.parametrize("changes", [
    {"MODEL_API_KEY": ""},
    {"MODEL_BASE_URL": "http://example.invalid"},
    {"MODEL_BASE_URL": "https://u:p@example.invalid"},
    {"MODEL_BASE_URL": "https://example.invalid?token=foo"},
    {"MODEL_MAX_RETRIES": "10"},
    {"MODEL_TIMEOUT_SECONDS": "0"},
])
def test_invalid_config_never_sends(changes, config, requests):
    sent = requests()
    config(**changes)
    with pytest.raises(advisor.AdvisorError) as exc:
        advisor.explain_sample("margin", confirmed=True)
    assert exc.value.code == "CONFIG"
    assert not sent


def test_requires_confirmation_and_rejects_arbitrary_documents(config, requests, monkeypatch):
    sent = requests()
    with pytest.raises(advisor.AdvisorError) as exc:
        advisor.explain_sample("peers")
    assert exc.value.code == "NOT_CONFIRMED"
    with pytest.raises(advisor.AdvisorError) as exc:
        advisor.explain_sample("用户上传的文件", confirmed=True)
    assert exc.value.code == "NOT_SAMPLE"
    monkeypatch.setenv("MODEL_API_KEY", "")  # verify.sh has a veto even with an enabled .env
    with pytest.raises(advisor.AdvisorError) as exc:
        advisor.explain_sample("peers", confirmed=True)
    assert exc.value.code == "DISABLED"
    assert not sent


def test_constructor_failure_is_sanitized(config, requests, monkeypatch):
    def fail(**_):
        raise RuntimeError("fake-for-test")

    monkeypatch.setattr(advisor.httpx, "Client", fail)
    attempts = []
    with pytest.raises(advisor.AdvisorError) as exc:
        advisor.explain_sample("mix", confirmed=True, on_attempt=attempts.append)
    assert exc.value.code == "UNAVAILABLE" and "fake-for-test" not in str(exc.value)
    assert not attempts


def test_request_only_contains_reviewed_case_and_prompt(config, requests):
    sent = requests(success("```json\n" + content() + "\n```"))
    attempts = []
    result = advisor.explain_sample("peers", confirmed=True, on_attempt=attempts.append)
    assert result.evidence_ids == ["E1", "E4"]
    assert len(sent) == len(attempts) == 1
    assert str(sent[0].url) == "https://research.invalid/v1/chat/completions"
    data = json.loads(sent[0].content)
    assert json.loads(data["messages"][1]["content"]) == advisor.sample_input("peers")
    assert data["messages"][0]["content"] == advisor.PROMPT.read_text(encoding="utf-8")
    assert b"fake-for-test" not in sent[0].content
    assert attempts[0].request_id == "id-123"
    assert (attempts[0].input_tokens, attempts[0].output_tokens) == (30, 20)


@pytest.mark.parametrize("changes", [
    {"evidence_ids": ["E1"]},
    {"evidence_ids": ["E4", "E1", "E1"]},
    {"evidence_ids": ["E1", "E9"]},
    {"summary": "确定增加了12%。"},
    {"summary": "确定增加了五个百分点。"},
    {"summary": "建议立即买入。"},
    {"next_check": " "},
    {"tool_call": "external action"},
])
def test_rejects_unknown_or_missing_evidence_unsupported_numbers_and_untrusted_actions(changes):
    with pytest.raises(advisor.AdvisorError) as exc:
        advisor.parse_advice(content(**changes), "peers")
    assert exc.value.code == "STRUCTURE"


def test_structure_retry_is_bounded(config, requests):
    attempts = []
    sent = requests(success("无效"), success(content(evidence_ids=["E1"])), success(content()))
    with pytest.raises(advisor.AdvisorError) as exc:
        advisor.explain_sample("peers", confirmed=True, on_attempt=attempts.append)
    assert exc.value.code == "STRUCTURE"
    assert len(sent) == 2
    assert [a.retry for a in attempts] == [0, 1]
    assert all(a.error == "STRUCTURE" for a in attempts)


def test_records_each_attempt_omits_secret_and_no_retries_for_verbosity(config, requests):
    attempts = []
    sent = requests(success("bad"), success(content(summary="示例" * 90), rid="fake-for-test"))
    result = advisor.explain_sample("peers", confirmed=True, on_attempt=attempts.append)
    assert result.summary == "示例" * 90
    assert len(sent) == len(attempts) == 2
    assert attempts[1].request_id == "-"
    assert attempts[1].long_answer and not attempts[1].error
    assert "fake-for-test" not in repr(attempts)


@pytest.mark.parametrize("failure, code", [
    (httpx.ReadTimeout("fake-for-test"), "TIMEOUT"),
    (httpx.Response(401, text="fake-for-test"), "PROVIDER"),
    (httpx.Response(429), "PROVIDER"),
    (httpx.Response(307, headers={"location": "https://other.invalid"}), "PROVIDER"),
])
def test_ambiguous_charges_or_bad_auth_never_resend(failure, code, config, requests):
    sent = requests(failure)
    attempts = []
    with pytest.raises(advisor.AdvisorError) as exc:
        advisor.explain_sample("peers", confirmed=True, on_attempt=attempts.append)
    assert exc.value.code == attempts[0].error == code
    assert "fake-for-test" not in str(exc.value)
    assert len(sent) == 1


def test_private_scorecard_offline_does_not_write_to_stage_evidence(tmp_path, config, requests):
    # Import functions only. Neither the command nor its audit writer is run.
    path = Path(__file__).resolve().parents[2] / "scripts" / "smoke.py"
    spec = importlib.util.spec_from_file_location("local_smoke_helpers", path)
    smoke = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(smoke)
    score = tmp_path / "scorecard.md"
    sent = requests(*(success(content(evidence_ids=list(ids))) for _, ids in advisor.CASES.values()))
    results = {}
    for case_id, (question, _) in advisor.CASES.items():
        results[case_id] = advisor.explain_sample(case_id, confirmed=True)
        smoke.save_scorecard(score, results)
        text = score.read_text(encoding="utf-8")
        assert question in text and "fake-for-test" not in text
        assert text.count("是否可接受与原因") == len(results)
    assert len(sent) == 5
    assert score.stat().st_mode & 0o077 == 0
    assert {p.name for p in tmp_path.iterdir()} == {".env", "scorecard.md"}
