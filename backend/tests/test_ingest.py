import io
from datetime import datetime
from pathlib import Path

import pytest
from openpyxl import Workbook

from app import ingest
from app.finance import analyze

HEADER = "公司,年度,披露日期,单位,营业收入,营业成本,归母净利润"
ROW = "甲,2025,2026-03-10,万元,12000,9120,900"


def _csv(text):
    data = text.encode()
    return ingest.parse("表.csv", data, ingest.preview("表.csv", data)["mapping"])


def _book(*, formula=False, external=False, multiple=False):
    book = Workbook()
    sheet = book.active
    sheet.title = "概览"
    sheet.append(HEADER.split(","))
    sheet.append(["甲", 2025, datetime(2026, 3, 10), "万元", 12000, 9120, "=1+1" if formula else 900])
    if external:
        sheet["A2"].hyperlink = "https://example.invalid"
    if multiple:
        book.create_sheet("另一版本")
    data = io.BytesIO()
    book.save(data)
    return data.getvalue()


def test_xlsx_with_date_and_coordinates():
    raw = _book()
    sample = ingest.preview("年报.xlsx", raw)
    assert sample["sample"][0][2] == "2026-03-10"
    rows = ingest.parse("年报.xlsx", raw, sample["mapping"])
    analysis = analyze(rows, "2026-03-11")
    assert analysis["trend"][0]["profit"] == 0.09
    assert "概览 · G2" in str(analysis["trend"][0]["profit_evidence"])


def test_shipped_template():
    sample = Path(__file__).resolve().parents[2] / "docs" / "样例导入.csv"
    rows = _csv(sample.read_text(encoding="utf-8-sig"))
    result = analyze(rows, "2026-04-01")
    assert result["can_suggest"] and len(result["peers"]) == 3
    assert len(result["breakdown"]) == 3


@pytest.mark.parametrize("option", ["formula", "external", "multiple"])
def test_xlsx_active_or_ambiguous_content(option):
    with pytest.raises(ValueError):
        ingest.preview("记录.xlsx", _book(**{option: True}))


@pytest.mark.parametrize("name", ["../记录.csv", "a/b.csv", ".env", "a\\b.xlsx", "文件.csv.exe", "a.xls",
                                  "a.exe\x00.csv", "公司\u202e.csv", "年报.xlsx"])
def test_invalid_names_and_disguised_content(name):
    with pytest.raises(ValueError):
        ingest.preview(name, (HEADER + "\n" + ROW).encode())


def test_csv_wrong_type_and_limits():
    with pytest.raises(ValueError):
        ingest.preview("伪装.csv", _book())
    with pytest.raises(ValueError):
        ingest.preview("空白.csv", b"")
    with pytest.raises(ValueError):
        ingest.preview("巨大.csv", b"x" * (ingest.MAX_BYTES + 1))
    with pytest.raises(ValueError, match="5 万"):
        ingest.preview("超限.csv", b"A,B\n" + b"1,2\n" * 50001)


def test_csv_authorized_mapping_preserves_missing_net_profit():
    source = (HEADER.replace("归母净利润", "净利润") + "\n" + ROW).encode("utf-8-sig")
    preview = ingest.preview("表.csv", source)
    assert "profit" not in preview["mapping"]
    assert ingest.parse("表.csv", source, preview["mapping"])[0]["profit"] == ""
    with pytest.raises(ValueError):
        ingest.parse("表.csv", source, {})
    with pytest.raises(ValueError):
        ingest.parse("表.csv", source, {**preview["mapping"], "cost": "营业收入"})


def test_csv_legacy_encoding_and_deliberate_mapping():
    raw = (HEADER.replace("营业收入", "营业总收入") + "\n" + ROW).encode("gb18030")
    mapping = ingest.preview("核对.csv", raw)["mapping"]
    assert "revenue" not in mapping
    mapping["revenue"] = "营业总收入"
    assert ingest.parse("核对.csv", raw, mapping)[0]["revenue"] == "12000"


@pytest.mark.parametrize("bad", ["=1+2", "+SUM(A1:A2)", "-cmd", "@REC", "任意隐私文字", "NaN", "inf", "1e999"])
def test_invalid_input_does_not_echo_cell(bad):
    with pytest.raises(ValueError) as error:
        _csv(HEADER + "\n" + ROW.replace("900", bad))
    assert bad not in str(error.value)


@pytest.mark.parametrize("column,value", [("币种", "美元"), ("口径", "母公司"), ("数据属性", "预测")])
def test_mismatched_scope_is_blocked(column, value):
    with pytest.raises(ValueError):
        _csv(f"{HEADER},{column}\n{ROW},{value}")


@pytest.mark.parametrize("column", ["Currency", "CURRENCY", "currency", "CuRrEnCy"])
def test_currency_column_cannot_bypass_rmb_check(column):
    head = f"{HEADER},{column}"
    row = ROW.replace("万元", "元")
    with pytest.raises(ValueError, match="第 2 行请确认人民币"):
        _csv(f"{head}\n{row},USD")
    assert _csv(f"{head}\n{row},cny")[0]["unit"] == "元"


def test_ambiguous_records_and_periods():
    with pytest.raises(ValueError):
        _csv(HEADER + "\n" + ROW + "\n" + ROW)
    with pytest.raises(ValueError):
        _csv(HEADER + "\n" + ROW.replace("2026-03-10", "2025-11-11"))
    with pytest.raises(ValueError):
        _csv(HEADER + "\n" + ROW.replace("万元", "万元美元"))
    with pytest.raises(ValueError):
        _csv(HEADER + "\n" + ROW.replace("2025", "2025Q1"))
