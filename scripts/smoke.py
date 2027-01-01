"""Run only after explicit authorization of zero-cost public sample processing."""

import argparse
import os
import sys
import tempfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.advisor import (  # noqa: E402
    CASES, Advice, AdvisorError, Attempt, Settings, explain_sample, load_settings, sample_input,
)

RECORD = ROOT / "docs" / "evidence" / "阶段2-1" / "冒烟记录.md"
OUTPUT = ROOT / "data" / "model-validation"


def append_attempt(cfg: Settings, attempt: Attempt) -> None:
    """Log one row per actual attempt. Non-streaming requests have no TTFT."""
    header = ""
    if not RECORD.exists() or RECORD.stat().st_size == 0:
        header = (
            "# 冒烟记录\n"
            "- 产品：金融投研工作台\n"
            "- 阶段：阶段2-1\n"
            f"- 模型：{cfg.provider} / {cfg.name}\n"
            f"- 写入时间：{attempt.timestamp}\n"
            "- 成本：经确认的零新增费用额度。非流式调用不统计首字时间。\n\n"
            "| 时间 | 链路 | 请求 ID | 输入 token | 输出 token | 首字耗时 | 总耗时 | 结构校验 | 重试次数 | 结果 |\n"
            "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n"
        )
    status = "首测合规" if attempt.retry == 0 else "重试合规"
    result = "瑕疵待打分" if attempt.long_answer else "通过"
    if attempt.error:
        status = "未通过 " + attempt.error
        result = "失败"
    counts = [str(n) if n is not None else "-" for n in (attempt.input_tokens, attempt.output_tokens)]
    row = (
        f"| {attempt.timestamp} | 主管解读 {attempt.case_id} · {cfg.provider}/{cfg.name} | "
        f"{attempt.request_id} | {counts[0]} | {counts[1]} | — | {attempt.elapsed:.3f}s | "
        f"{status} | {attempt.retry} | {result} |\n"
    )
    with RECORD.open("a", encoding="utf-8") as log:
        log.write(header + row)
        log.flush()
        os.fsync(log.fileno())


def save_scorecard(path: Path, results: dict[str, Advice]) -> None:
    """Checkpoint validated answers; files remain private and outside the evidence pack."""
    lines = [
        "# 主管解读 · 样例打分", "",
        "资料截至 2026-04-01。仅供本地复核。先检查数字、来源、口径及推断边界，"
        "有硬性错误请标为不可接受。每项打 1 至 3 分并写下原因。", "",
    ]
    for case_id, advice in results.items():
        case = sample_input(case_id)
        lines += [
            f"## {case['question']}", "", f"**模型推断**　{advice.summary}", "",
            *[f"- {key}　{case['evidence'][key]}" for key in advice.evidence_ids], "",
            f"**下一步核对**　{advice.next_check}", "",
            "| 结论正确 | 引用准确 | 推理可追溯 | 格式合规 | 是否可接受与原因 |",
            "| --- | --- | --- | --- | --- |", "| | | | | |", "",
        ]
    with tempfile.NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False) as tmp:
        try:
            tmp.write("\n".join(lines))
            tmp.flush()
            os.fsync(tmp.fileno())
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def main() -> int:
    cli = argparse.ArgumentParser(description="仅核验内置公开样本。默认不调用模型。")
    cli.add_argument("--confirm-free-sample", action="store_true",
                     help="确认服务有零新增费用额度，允许发送所选固定案例和证据。")
    cli.add_argument("--case", choices=tuple(CASES), help="仅验证一个指定案例，默认验证五项。")
    args = cli.parse_args()
    selected = [args.case] if args.case else list(CASES)
    print("发送范围仅包括主管提示词和以下固定的公开样本指标、问题及出处。预计新增费用 0 元。")
    for name in selected:
        case = sample_input(name)
        print(name, case["period"], case["question"])
        for key, fact in case["evidence"].items():
            print(f"  {key}　{fact}")
    if not args.confirm_free_sample:
        print("仅预览。未调用模型，未写入记录。")
        return 2
    try:
        cfg = load_settings()
        print(f"服务 {cfg.provider} / {cfg.name}，每题最多发送 {cfg.max_retries + 1} 次。", flush=True)
        RECORD.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.mkdir(mode=0o700, parents=True, exist_ok=True)
        scorecard = OUTPUT / datetime.now().strftime("样例打分-%Y%m%d-%H%M%S-%f.md")
        results: dict[str, Advice] = {}
        for name in selected:
            results[name] = explain_sample(
                name, confirmed=True, on_attempt=lambda attempt: append_attempt(cfg, attempt)
            )
            save_scorecard(scorecard, results)
            print(f"已保存 {len(results)} 项至 {scorecard.relative_to(ROOT)}。")
        return 0
    except AdvisorError as exc:
        print(f"未完成（{exc.code}）　{exc.message}", file=sys.stderr)
    except OSError:
        print("未完成。请检查本地记录目录权限与存储空间。", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
