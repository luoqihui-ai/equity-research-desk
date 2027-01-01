"""Check posted figures against the financial examples, not UI labels."""
import json

import pytest

from app.finance import analyze, sample_rows
from app.ingest import parse, preview


def table(rows):
    content = ("公司,年度,披露日期,单位,营业收入,营业成本,归母净利润\n" + rows).encode()
    return parse("验证.csv", content, preview("验证.csv", content)["mapping"])


def test_real_sample_uses_actual_profit_and_precise_changes():
    result = analyze(sample_rows(), "2026-04-01")
    assert result["company"] == "宁德时代" and result["source_count"] == 5
    assert [row["profit"] for row in result["trend"]] == [441.212483, 507.44682, 722.01282]
    assert result["can_suggest"]
    assert [round(row["delta"], 3) for row in result["signals"]] == [1.828, -0.105, -0.132]
    assert [round(row["delta"], 2) for row in result["signals"]] == [1.83, -0.10, -0.13]
    groups = result["breakdown"]
    assert [round(row["total"], 3) for row in groups] == [1.071, -0.312, 1.068]
    assert round(groups[2]["within"], 3) == 1.969
    assert round(groups[2]["mix"], 3) == -0.901
    assert sum(row["total"] for row in groups) == pytest.approx(result["signals"][0]["delta"], abs=2e-6)
    pages = {s["url"].split("#page=")[1] for s in groups[2]["evidence"]["sources"]}
    assert pages == {"116", "119", "20", "25"}


def test_comparable_scope_differs_from_product_scope():
    result = analyze(sample_rows(), "2026-04-01", "300750")
    peers = {p["company"]: p for p in result["peers"]}
    assert {name: round(row["margin"], 2) for name, row in peers.items()} == {
        "宁德时代": 26.27, "亿纬锂能": 16.17, "比亚迪": 17.74}
    assert peers["宁德时代"]["product_status"] == "可用"
    assert peers["亿纬锂能"]["product_status"] == "待核"
    assert peers["比亚迪"]["product_status"] == "排除"
    assert peers["比亚迪"]["product_margin"] is None
    assert "摘录" in peers["比亚迪"]["evidence"]["detail"]
    assert peers["比亚迪"]["delta"] == -1.69


def test_restated_cost_honors_version_visibility():
    sample = sample_rows()
    original = analyze(sample, "2024-12-31")
    assert round(original["trend"][0]["margin"], 2) == 22.91
    assert original["source_count"] == 1
    assert "重列" not in str(original)
    comparable = analyze(sample, "2025-03-20")
    assert round(comparable["trend"][0]["margin"], 2) == 19.19
    assert "323982130" in str(comparable["trend"][0])
    assert comparable["source_count"] == 2
    history = json.dumps(comparable, ensure_ascii=False)
    for later in ("亿纬锂能", "比亚迪", "2025 年报", "722.01", "2026-"):
        assert later not in history
    assert not comparable["can_suggest"]
    assert len(analyze(sample, "2026-03-11")["peers"]) == 1


def test_unknown_or_late_dates_do_not_leak():
    rows = sample_rows()
    rows[2]["disclosed"] = ""
    result = analyze(rows, "2026-04-01", "宁德时代")
    assert result["year"] == 2024
    assert "722.01" not in str(result)
    with pytest.raises(ValueError):
        analyze(rows, "2022-04-01")
    with pytest.raises(ValueError):
        analyze(rows, "2025-03-20", "比亚迪")


def test_versions_and_original_cells_are_preserved_across_unit_changes():
    rows = table(
        "甲,2024,2025-04-01,亿元,100,70,0\n"
        "甲,2025,2026-03-21,百万元,12000,9120,900\n"
        "甲,2025,2026-04-15,万元,1200000,912000,91000\n"
    )
    first = analyze(rows, "2026-03-21")
    assert first["peers"][0]["delta"] == -6
    assert [r["profit"] for r in first["trend"]] == [0, 9]
    assert "G3" in first["trend"][1]["profit_evidence"]["sources"][0]["location"]
    assert first["source_count"] == 1
    new = analyze(rows, "2026-04-15")
    assert new["trend"][1]["profit"] == 9.1
    assert "G4" in new["trend"][1]["profit_evidence"]["sources"][0]["location"]
    assert "G4" not in str(first)


@pytest.mark.parametrize("amount", ["0", "-1"])
def test_nonpositive_revenue_preserves_missing_values(amount):
    result = analyze(table(f"甲,2024,2025-04-01,元,{amount},100,\n"), "2026-01-01")
    point = result["trend"][0]
    assert point["profit"] is point["margin"] is None
    assert result["peers"][0]["delta"] is None
    assert point["profit_evidence"] is None
    assert result["warnings"] and not result["can_suggest"]


def test_no_comparison_across_nonconsecutive_periods():
    result = analyze(table("甲,2023,2024-04-01,元,10,2,4\n甲,2025,2026-03-10,元,20,3,5\n"),
                     "2026-03-10")
    assert result["prior_year"] == 2024
    assert result["peers"][0]["delta"] is None
    assert result["signals"] == []


def test_invalid_segments_never_force_residual_or_causality():
    rows = sample_rows()
    rows[2]["power_revenue"] = "999999999"
    result = analyze(rows, "2026-04-01")
    assert not result["can_suggest"] and not result["breakdown"]
    assert "勾稽" in str(result["warnings"])


@pytest.mark.parametrize("amounts", [
    "101,45,,", "65,-1,,", "65,81,,", "65,45,36,22", "65,45,30,36",
    "65,45,30,-1", "65,45,35,22", "65,45,,22", "-5,45,,",
])
def test_invalid_product_is_pending_with_all_original_figures(amounts):
    data = ("公司,年度,披露日期,单位,营业收入,营业成本,动力收入,动力成本,储能收入,储能成本\n"
            f"甲,2025,2026-03-10,万元,100,80,{amounts}").encode()
    rows = parse("分项.csv", data, preview("分项.csv", data)["mapping"])
    peer = analyze(rows, "2026-04-01")["peers"][0]
    assert peer["margin"] == 20
    assert peer["product_status"] == "待核" and peer["product_margin"] is None
    evidence = peer["product_evidence"]
    assert peer["reason"] == evidence["detail"]
    assert "G2、H2" in str(evidence) and "E2、F2" in str(evidence)
    if amounts.split(",")[-1]:
        assert "J2" in str(evidence)


def test_power_only_and_negative_gross_profit_remain_valid():
    data = ("公司,年度,披露日期,单位,营业收入,营业成本,动力收入,动力成本\n"
            "甲,2025,2026-03-10,万元,100,80,40,45").encode()
    rows = parse("分项.csv", data, preview("分项.csv", data)["mapping"])
    peer = analyze(rows, "2026-04-01")["peers"][0]
    assert peer["product_status"] == "可用" and peer["product_margin"] == -12.5
