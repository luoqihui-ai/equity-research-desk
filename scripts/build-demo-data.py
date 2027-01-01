"""Rebuild the public Pages snapshots offline with the production calculation engine."""
import hashlib
import json
import re
import sys
from datetime import date
from pathlib import Path
from typing import Literal

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "backend"))

from app.finance import analyze, sample_rows
from app.ingest import parse, preview
from app.schemas import Analysis, Preview

PUBLIC = ("宁德时代", "比亚迪", "亿纬锂能")
EXAMPLE = ("甲公司（虚构）", "乙公司（虚构）", "丙公司（虚构）")
EXAMPLE_HASH = "6641aef33c9fe0e72f9defba391228933f33d3c9248426357dc574b162e8f48d"


class DemoPreview(Preview):
    # The browser uses a fixed local identifier. A server-side import ID is never issued.
    id: Literal["example"]


def snapshots(rows, companies):
    """A peer's release can change another company's analysis on the same date."""
    if {r["company"] for r in rows} != set(companies):
        raise ValueError("样本公司不在公开清单内")
    releases = sorted({date.fromisoformat(r["disclosed"]).isoformat() for r in rows})
    result = {company: [] for company in companies}
    for cutoff in releases:
        visible = [r for r in rows if r["disclosed"] <= cutoff]
        for company in companies:
            years = {r["year"] for r in visible if r["company"] == company}
            if not years:
                continue
            analysis = Analysis.model_validate(analyze(rows, cutoff, company), strict=True)
            expected_peers = {r["company"] for r in visible if r["year"] == max(years)}
            if (analysis.company != company or analysis.year != max(years)
                    or [t.year for t in analysis.trend] != sorted(years)
                    or {p.company for p in analysis.peers} != expected_peers
                    or analysis.model_dump() != analyze(visible, cutoff, company)):
                raise ValueError(f"{company} 在 {cutoff} 的标的或时点校验失败")
            result[company].append({"from": cutoff, "analysis": analysis.model_dump(mode="json")})
    return result


def verify_public(data):
    latest = data["宁德时代"][-1]["analysis"]
    other = next(b for b in latest["breakdown"] if b["label"] == "其余业务合计")
    figures = (latest["signals"][0]["delta"], other["within"], other["total"])
    if not latest["can_suggest"] or tuple(round(v, 3) for v in figures) != (1.828, 1.969, 1.068):
        raise ValueError("合并毛利率变化或其余业务贡献与复核结果不一致")
    for source in other["evidence"]["sources"]:
        if not source["url"] or not re.fullmatch(r"https://disc\.static\.szse\.cn/.+\.PDF#page=\d+", source["url"]):
            raise ValueError("年报原页链接缺失或异常")


def main():
    path = ROOT / "frontend/public/example.csv"
    if path.is_symlink():
        raise ValueError("只允许读取随项目发布的虚构样表")
    content = path.read_bytes().replace(b"\r\n", b"\n")
    if hashlib.sha256(content).hexdigest() != EXAMPLE_HASH:
        raise ValueError("样表内容已变动，发布前请重新核对其公开范围")
    info = DemoPreview.model_validate({"id": "example", **preview(path.name, content)}, strict=True)
    public = snapshots(sample_rows(), PUBLIC)
    verify_public(public)
    example = snapshots(parse(path.name, content, info.mapping), EXAMPLE)
    payload = {"public": public, "example": example, "preview": info.model_dump(mode="json")}
    text = json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    if any(marker in text for marker in (str(ROOT), "/Users/", "/home/", "file://", "localhost", "127.0.0.1")):
        raise ValueError("公开快照包含本地地址")
    (ROOT / "frontend/app/demo-data.json").write_text(text + "\n", encoding="utf-8")
    print("已生成公开年报与虚构样表快照", sum(len(v) for d in (public, example) for v in d.values()), "份")


if __name__ == "__main__":
    main()
