"""Offline user journeys through the actual FastAPI routes and a private temporary DB."""
import time
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
from fastapi.testclient import TestClient

from app import auth, jobs
from app.db import Login, Owner
from app.main import create_app


BASE = "/api/v1"
PROJECTS = BASE + "/projects"
CSV = (
    "公司,年度,披露日期,单位,营业收入,营业成本,归母净利润\n"
    "甲公司,2024,2025-03-30,万元,1000,700,110\n"
    "甲公司,2025,2026-03-30,万元,1050,850,105\n"
).encode()


def open_space(client, prior=None):
    if prior is not None:
        client.cookies.clear()
        client.cookies.update(prior)
    response = client.post(BASE + "/session", json={})
    assert response.status_code == 200
    assert response.json() == {"authenticated": True}
    cookie = response.headers.get("set-cookie", "").lower()
    assert all(k in cookie for k in ("httponly", "samesite=strict", "path=/api/v1", f"max-age={auth.LIFETIME}"))
    return httpx.Cookies(client.cookies)


@pytest.fixture()
def client(tmp_path):
    with TestClient(create_app(tmp_path)) as browser:
        open_space(browser)
        yield browser


def payload(**kwargs):
    return {"question": "毛利率为何发生变化", "as_of": "2026-04-01", "confirmed": True, **kwargs}


def submit(client, **kwargs):
    response = client.post(PROJECTS, json=payload(**kwargs))
    assert response.status_code == 200
    p = response.json()
    assert p["status"] == "pending"
    assert [task["key"] for task in p["tasks"]] == ["finance", "industry"]
    return PROJECTS + "/" + p["id"]


def finish(client, url, expected="completed"):
    until = time.monotonic() + 5
    while time.monotonic() < until:
        data = client.get(url).raise_for_status().json()
        if data["status"] not in ("pending", "running"):
            assert data["status"] == expected, data.get("error")
            return data
        time.sleep(0.01)
    pytest.fail("研究未在期限内结束")


def act(client, url, action, **kwargs):
    return client.post(url + "/actions", json={"action": action, **kwargs})


def upload(client, filename="公司研究.csv", content=CSV):
    return client.post(BASE + "/imports", files={"file": (filename, content)}).raise_for_status().json()


def test_retired_invitation_and_separate_workspaces(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        assert client.get(PROJECTS).status_code == 401
        assert client.get(BASE + "/session").json() == {"authenticated": False}
        assert client.get(BASE + "/sample").json()["breakdown"] == []
        assert client.get(BASE + "/sample?detail=true").json()["breakdown"]
        assert client.post(BASE + "/login", json={"code": "wrong"}).status_code == 404
        assert not (tmp_path / "invite.txt").exists()
        for params in ({"code": "wrong"}, {"owner_id": "other"}):
            assert client.post(BASE + "/session", json=params).status_code == 422
        assert client.get(PROJECTS).status_code == 401
        open_space(client)
        first = submit(client)
        info = upload(client)
        client.cookies.clear()
        other = open_space(client)
        assert client.get(PROJECTS).json() == []
        assert client.get(first).status_code == 404
        assert act(client, first, "note", value="x").status_code == 404
        response = client.post(PROJECTS, json=payload(import_id=info["id"], mapping=info["mapping"]))
        assert response.status_code == 404
        assert client.post(BASE + "/logout", json={}).json() == {"authenticated": False}
        assert client.get(PROJECTS).status_code == 401
        client.cookies.update(other)
        assert client.get(PROJECTS).status_code == 401
        open_space(client)
        assert client.get(first).status_code == 404
        assert not (tmp_path / "invite.txt").exists()


def test_valid_old_browser_session_preserves_owner_and_rolls_expiry(tmp_path):
    legacy = tmp_path / "invite.txt"
    legacy.write_text("obsolete")
    with TestClient(create_app(tmp_path)) as client:
        with client.app.state.db.write() as session:
            owner = Owner(invite_hash=auth.fingerprint("obsolete"))
            session.add(owner)
            session.flush()
            original_id = owner.id
            digest = auth.fingerprint("test-browser")
            session.add(Login(digest=digest, owner_id=original_id, expires=time.time() + 120))
        client.cookies.set(auth.COOKIE, "test-browser", domain="testserver.local", path=BASE)
        assert client.get(BASE + "/session").json()["authenticated"]
        assert client.post(BASE + "/login", json={"code": "obsolete"}).status_code == 404
        first = submit(client)
        open_space(client)
        assert client.get(first).status_code == 200
        with client.app.state.db.read() as session:
            assert session.query(Owner).count() == 1
            login = session.get(Login, digest)
            assert login.owner_id == original_id
            assert login.expires > time.time() + auth.LIFETIME - 60
    assert legacy.read_text() == "obsolete"


def test_cookie_expiration_is_enforced_server_side(client):
    original = submit(client)
    expired = httpx.Cookies(client.cookies)
    with client.app.state.db.write() as session:
        session.query(Login).update({Login.expires: 0})
    assert client.get(PROJECTS).status_code == 401
    assert client.get(BASE + "/session").json()["authenticated"] is False
    open_space(client)
    assert client.get(PROJECTS).json() == []
    assert client.get(original).status_code == 404
    client.cookies.clear()
    client.cookies.update(expired)
    assert client.get(PROJECTS).status_code == 401


def test_invalid_request_is_generic_and_origin_is_checked(client):
    for params in ({"as_of": "2026-02-29"}, {"question": " "}, {"owner_id": "not-an-owner"}, {"confirmed": 1}):
        response = client.post(PROJECTS, json=payload(**params))
        assert response.status_code == 422
        assert set(response.json()["error"]) == {"code", "message"}
        assert "not-an-owner" not in response.text
    assert client.post(PROJECTS, json=payload(confirmed=False)).status_code == 409
    assert client.post(PROJECTS, json=payload(), headers={"Origin": "https://elsewhere.invalid"}).status_code == 403
    assert client.get(PROJECTS, headers={"Host": "elsewhere.invalid"}).status_code == 403
    for headers in ({"Host": "elsewhere.invalid"}, {"Origin": "https://elsewhere.invalid"}):
        assert client.post(BASE + "/session", json={}, headers=headers).status_code == 403
    assert client.get(PROJECTS).json() == []


def test_sample_defer_and_accept_is_idempotent_under_concurrency(client):
    url = submit(client)
    initial = finish(client, url)
    assert initial["suggestion"] == "pending" and initial["analysis"]["breakdown"] == []
    assert act(client, url, "save", value="breakdown").status_code == 409
    assert act(client, url, "defer").json()["suggestion"] == "deferred"
    assert client.get(url).json()["suggestion"] == "deferred"
    assert len(client.get(url).json()["tasks"]) == 2
    with ThreadPoolExecutor(max_workers=4) as pool:
        codes = list(pool.map(lambda _: act(client, url, "accept").status_code, range(4)))
    assert codes == [200] * 4
    final = finish(client, url)
    assert final["suggestion"] == "accepted"
    assert [t["key"] for t in final["tasks"]].count("breakdown") == 1
    assert final["analysis"]["breakdown"]
    assert sum("确认追加" in record["text"] for record in final["events"]) == 1
    assert act(client, url, "save", value="breakdown").json()["saved"] == ["breakdown"]
    assert act(client, url, "save", value="breakdown").json()["saved"] == ["breakdown"]
    assert act(client, url, "unsave", value="breakdown").json()["saved"] == []


def test_upload_confirmation_revocation_and_content_isolation(client):
    source = upload(client)
    assert source["row_count"] == 2
    assert client.get(PROJECTS).json() == []
    assert client.post(PROJECTS, json=payload(import_id=source["id"])).status_code == 422
    params = {"import_id": source["id"], "mapping": source["mapping"]}
    first, second = submit(client, **params), submit(client, **params)
    assert finish(client, first)["analysis"]["company"] == "甲公司"
    assert finish(client, second)["analysis"]["year"] == 2025
    assert act(client, first, "revoke").status_code == 409
    assert act(client, first, "note", value="私有笔记").status_code == 200
    assert act(client, second, "save", value="trend").json()["saved"] == ["trend"]
    assert act(client, second, "revoke", confirmed=True).status_code == 200
    projects = client.get(PROJECTS)
    assert all(p["status"] == "revoked" and not p["saved"] and not p["analysis"] for p in projects.json())
    assert "甲公司" not in projects.text and "私有笔记" not in projects.text
    assert act(client, first, "retry").status_code == 409
    assert client.post(PROJECTS, json=payload(**params)).status_code == 404


def test_revocation_covers_existing_copies_only_for_the_same_owner(client):
    def research(info):
        return submit(client, import_id=info["id"], mapping=info["mapping"])

    first = upload(client)
    renamed = upload(client, "研究副本.csv")
    preview = upload(client)
    original, duplicate = research(first), research(renamed)
    different = research(upload(client, content=CSV.replace(b"1050", b"1100")))
    finish(client, original)
    finish(client, duplicate)
    assert act(client, duplicate, "save", value="trend").json()["saved"] == ["trend"]
    previous = httpx.Cookies(client.cookies)
    client.cookies.clear()
    other = open_space(client)
    unrelated = research(upload(client))
    finish(client, unrelated)

    open_space(client, previous)
    assert act(client, original, "revoke", confirmed=True).status_code == 200
    for url in (original, duplicate):
        row = client.get(url).json()
        assert row["status"] == "revoked" and row["analysis"] is None and row["saved"] == []
    assert finish(client, different)["analysis"]["company"] == "甲公司"

    fresh = research(upload(client))
    # Retrying a stale confirmation must not revoke the new, independent authorization.
    assert act(client, duplicate, "revoke", confirmed=True).status_code == 200
    assert finish(client, fresh)["analysis"]["year"] == 2025
    for old in (first, renamed, preview):
        data = payload(import_id=old["id"], mapping=old["mapping"])
        assert client.post(PROJECTS, json=data).status_code == 404
    assert client.get(original).json()["status"] == "revoked"
    open_space(client, other)
    assert client.get(unrelated).json()["analysis"]["company"] == "甲公司"
    assert act(client, unrelated, "save", value="trend").json()["saved"] == ["trend"]


def test_upload_content_and_request_limits(client):
    for name, blob in (("invalid.pdf", CSV), ("../x.csv", CSV), ("not.xlsx", CSV), ("bad.csv", b"\x00bad")):
        response = client.post(BASE + "/imports", files={"file": (name, blob)})
        assert response.status_code == 422
    huge = b"a" * (20 * 1024 * 1024 + 1)
    assert client.post(BASE + "/imports", files={"file": ("large.csv", huge)}).status_code == 413
    assert not list(client.app.state.db.files.iterdir())


def test_cutoff_applies_to_all_results(client):
    url = submit(client, as_of="2025-03-20")
    p = finish(client, url)
    assert p["analysis"]["year"] == 2024
    assert "722.01" not in client.get(url).text
    assert p["suggestion"] == "none"


def test_pause_resume_cancel_retry_and_recovery(tmp_path, monkeypatch):
    app = create_app(tmp_path)
    with TestClient(app) as client:
        previous = open_space(client)
        monkeypatch.setattr(app.state.jobs, "submit", lambda key: None)
        url = submit(client)
        assert act(client, url, "pause").json()["status"] == "paused"
        assert act(client, url, "resume").json()["status"] == "pending"
        assert act(client, url, "cancel").json()["status"] == "cancelled"
        assert act(client, url, "retry").json()["status"] == "pending"
        assert act(client, url, "note", value="先查原文").status_code == 200
    with TestClient(create_app(tmp_path)) as client:
        open_space(client, previous)
        p = finish(client, url)
        assert any("先查原文" in e["text"] for e in p["events"])
        act(client, url, "save", value="trend")
        act(client, url, "defer")
    with TestClient(create_app(tmp_path)) as client:
        open_space(client, previous)
        p = finish(client, url)
        assert p["suggestion"] == "deferred" and p["saved"] == ["trend"]


def test_malformed_analysis_is_not_a_success_and_can_be_retried(client, monkeypatch):
    with monkeypatch.context() as fake:
        fake.setattr(jobs.finance, "analyze", lambda *_: {"company": "部分结构"})
        url = submit(client)
        p = finish(client, url, expected="failed")
        assert not p["analysis"] and "部分结构" not in p["error"]
    assert act(client, url, "retry").status_code == 200
    assert finish(client, url)["analysis"]


def test_changed_upload_cannot_be_silently_used(client):
    info = upload(client)
    (client.app.state.db.files / info["id"]).write_bytes(CSV + b"changed")
    url = submit(client, import_id=info["id"], mapping=info["mapping"])
    p = finish(client, url, expected="failed")
    assert p["analysis"] is None and "变化" in p["error"]


def test_background_result_cannot_republish_after_revoke(client, monkeypatch):
    from threading import Event

    started, release = Event(), Event()
    analyze = jobs.finance.analyze

    def slow_analysis(*args):
        started.set()
        release.wait(3)
        return analyze(*args)

    monkeypatch.setattr(jobs.finance, "analyze", slow_analysis)
    url = submit(client)
    try:
        assert started.wait(3)
        assert act(client, url, "revoke", confirmed=True).json()["status"] == "revoked"
    finally:
        release.set()
    client.app.state.jobs.close()
    p = client.get(url).json()
    assert p["status"] == "revoked" and p["analysis"] is None
    assert p["tasks"] == [] and "毛利率为何" not in p["question"]


def test_unexpected_parser_error_does_not_echo_document(client, monkeypatch):
    def broken_library(*args):
        raise ValueError("raw-content-private")

    monkeypatch.setattr(jobs.finance, "analyze", broken_library)
    url = submit(client)
    p = finish(client, url, expected="failed")
    assert "raw-content-private" not in p["error"]
    assert "raw-content-private" not in client.get(PROJECTS).text


def test_blocked_data_appears_only_in_public_preview(client):
    url = submit(client)
    finish(client, url)
    reference = client.get(BASE + "/sample?detail=true").json()
    assert len(reference["breakdown"]) == 3
    still_locked = client.get(url + "?detail=true").json()
    assert still_locked["analysis"]["breakdown"] == []
    assert still_locked["suggestion"] == "pending"
