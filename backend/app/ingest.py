"""Read an authorized, annual RMB financial table without trusting filenames or formulas."""
from __future__ import annotations

import csv
import io
import re
import unicodedata
from datetime import date, datetime
from pathlib import Path
from zipfile import BadZipFile, ZipFile

from defusedxml.ElementTree import fromstring
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter

MAX_BYTES = 20 * 1024 * 1024
MAX_ROWS = 50_000
MAX_EXPANDED = 128 * 1024 * 1024
MAX_COLUMNS = 128
UNITS = {"元": 1, "千元": 1000, "万元": 10_000, "百万元": 1_000_000, "亿元": 100_000_000}
# Only unambiguous aliases. A total revenue or net profit column needs deliberate mapping.
_FIELDS = {
    "company": ("公司", "公司名称", "证券简称", "名称", "公司简称", "标的"),
    "code": ("证券代码", "股票代码", "代码"),
    "year": ("年度", "报告年度", "会计年度", "财年", "年份", "报告期"),
    "disclosed": ("披露日期", "公开日期", "首次公开日期", "公告日期", "发布日期", "披露日"),
    "unit": ("单位", "金额单位", "原始单位"),
    "revenue": ("营业收入", "营收", "合并营业收入"),
    "cost": ("营业成本", "合并营业成本"),
    "profit": ("归母净利润", "归属母公司股东的净利润", "归属于母公司所有者的净利润",
               "归属于上市公司股东的净利润"),
    "power_revenue": ("动力电池收入", "动力收入", "动力电池系统收入"),
    "power_cost": ("动力电池成本", "动力成本", "动力电池系统成本"),
    "storage_revenue": ("储能电池收入", "储能收入", "储能电池系统收入"),
    "storage_cost": ("储能电池成本", "储能成本", "储能电池系统成本"),
}
_REQUIRED = {"company", "year", "disclosed", "unit", "revenue", "cost"}
_AMOUNTS = ("revenue", "cost", "profit", "power_revenue", "power_cost", "storage_revenue", "storage_cost")
_CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]")
_NUMBER = re.compile(r"[+-]?(?:[0-9]{1,20}|[0-9]{1,3}(?:,[0-9]{3}){1,6})(?:\.[0-9]{1,12})?")


class _TableError(ValueError):
    """A safe user-facing message, never includes file contents."""


def _safe_filename(filename: str) -> str:
    name = unicodedata.normalize("NFKC", filename)
    if (not name or name != name.strip() or name.startswith(".") or ".." in name
            or len(name.encode()) > 240 or _CONTROL.search(name) or re.search(r'[\\/:*?"<>|]', name)):
        raise _TableError("请先将文件改为简短、安全的文件名")
    if Path(name).suffix.lower() not in (".csv", ".xlsx"):
        raise _TableError("仅支持 CSV 或 XLSX 表格")
    return name


def _csv(content: bytes):
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = content.decode("gb18030")
    if "\x00" in text or text.lstrip().startswith(("<", "%PDF", "{", "[", "PK\x03")):
        raise _TableError("文件内容与 CSV 格式不符")
    reader = csv.reader(io.StringIO(text, newline=""), strict=True)
    for row in reader:
        yield reader.line_num, row


def _check_xlsx(blob: io.BytesIO):
    """Bound ZIP expansion and reject active content before handing data to openpyxl."""
    with ZipFile(blob) as archive:
        members = archive.infolist()
        names = {m.filename for m in members}
        if len(members) > 2048 or sum(m.file_size for m in members) > MAX_EXPANDED:
            raise _TableError("工作簿解压后过大，请拆分文件")
        if len(names) != len(members) or not {"[Content_Types].xml", "xl/workbook.xml", "_rels/.rels"} <= names:
            raise _TableError("文件内容与 XLSX 格式不符")
        for member in members:
            name = member.filename.lower()
            if (member.flag_bits & 1 or name.startswith("/") or "\\" in name or ".." in name.split("/")
                    or name.endswith(".bin") or name.startswith(("xl/externallinks/", "xl/embeddings/",
                                                               "xl/activex/", "xl/connections"))):
                raise _TableError("请移除工作簿中的加密、宏或外部对象")
            if name.endswith(".rels"):
                for rel in fromstring(archive.read(member)):
                    if rel.get("TargetMode", "").lower() == "external":
                        raise _TableError("请移除工作簿中的外部链接")
            if name == "[content_types].xml":
                types = archive.read(member).lower()
                if b"macroenabled" in types or b"vbaproject" in types:
                    raise _TableError("请移除工作簿中的宏")


def _xlsx(blob: io.BytesIO):
    _check_xlsx(blob)
    book = load_workbook(blob, read_only=True, data_only=False, keep_links=False)
    try:
        if len(book.sheetnames) != 1 or not book.worksheets or book.worksheets[0].sheet_state != "visible":
            raise _TableError("请将待分析的表格单独另存为一个可见工作表后上传")
        sheet = book.worksheets[0]
        # Declared dimensions are untrusted. Scan actual rows to detect hidden extra values.
        sheet.reset_dimensions()
        for number, cells in enumerate(sheet.iter_rows(), 1):
            if number > MAX_ROWS + 1:
                raise _TableError("每表最多支持 5 万行数据，请拆分文件")
            values = []
            for cell in cells:
                if cell.data_type in ("f", "e"):
                    raise _TableError(f"第 {number} 行包含公式或错误值，请先核对并复制为数值")
                value = cell.value
                if isinstance(value, datetime):
                    value = value.date()
                if isinstance(value, date):
                    value = value.isoformat()
                values.append("" if value is None else str(value))
            yield number, values, sheet.title
    finally:
        book.close()


def _cell(value: str, line: int) -> str:
    if len(value) > 500 or _CONTROL.search(value):
        raise _TableError(f"第 {line} 行存在控制符或过长内容")
    value = value.strip()
    if value.startswith(("=", "@", "+", "-")) and not _NUMBER.fullmatch(value):
        if value not in ("-", "--"):
            raise _TableError(f"第 {line} 行疑似含公式，请核对并复制为数值")
    return value


def _read(filename: str, content: bytes):
    name = _safe_filename(filename)
    if not content or len(content) > MAX_BYTES:
        raise _TableError("请上传非空且不超过 20 MB 的表格")
    rows, headers = [], []
    sheet = ""
    try:
        if name.lower().endswith(".xlsx"):
            records = _xlsx(io.BytesIO(content))
        else:
            records = ((n, row, "") for n, row in _csv(content))
        for number, values, sheet in records:
            if len(values) > MAX_COLUMNS:
                raise _TableError("列数过多，请只保留分析需要的字段")
            values = [_cell(v, number) for v in values]
            if not any(values):
                continue
            if not headers:
                headers = values
                if len(headers) < 2 or any(len(h) > 120 for h in headers) or not all(headers) or len(set(headers)) != len(headers):
                    raise _TableError("首行应为完整且不重复的字段名，CSV 请使用英文逗号分隔")
                continue
            if len(rows) == MAX_ROWS:
                raise _TableError("每表最多支持 5 万行数据，请拆分文件")
            if sheet and len(values) < len(headers):
                values.extend([""] * (len(headers) - len(values)))
            if len(values) != len(headers):
                raise _TableError(f"第 {number} 行列数与表头不符")
            rows.append((number, values))
    except (UnicodeError, csv.Error, BadZipFile):
        raise _TableError("表格无法读取，请核对格式或另存为 UTF-8 CSV") from None
    except _TableError:
        raise
    except Exception:
        raise _TableError("表格结构无效，请导出为纯数值表格后重试") from None
    if not rows:
        raise _TableError("表格至少需要一行表头和一行财务数据")
    return name, sheet, headers, rows


def preview(filename: str, content: bytes) -> dict:
    _, _, headers, rows = _read(filename, content)
    fields, mapping = [], {}
    for key, labels in _FIELDS.items():
        fields.append({"key": key, "label": labels[0], "required": key in _REQUIRED})
        matches = [h for h in headers if h.replace(" ", "") in labels or h.lower() == key]
        if len(matches) == 1:
            mapping[key] = matches[0]
    return {"headers": headers, "sample": [values for _, values in rows[:4]], "mapping": mapping,
            "row_count": len(rows), "fields": fields}


def _amount(value: str, line: int, key: str) -> str:
    value = unicodedata.normalize("NFKC", value).replace("−", "-")
    if value in ("", "-", "--", "—", "N/A"):
        if key not in _REQUIRED:
            return ""
    if not _NUMBER.fullmatch(value):
        raise _TableError(f"第 {line} 行{_FIELDS[key][0]}缺失或不是有效数值，请检查单位和千分位")
    return value.replace(",", "")


def _period(year: str, disclosed: str, line: int) -> tuple[int, str]:
    try:
        year = year.removesuffix("年").removesuffix("-12-31")
        if not re.fullmatch("[0-9]{4}", year):
            raise ValueError
        if not re.fullmatch(r"[0-9]{4}[-/][0-9]{2}[-/][0-9]{2}", disclosed):
            raise ValueError
        release = date.fromisoformat(disclosed.replace("/", "-"))
        if release < date(int(year), 12, 31):
            raise ValueError
        return int(year), release.isoformat()
    except ValueError:
        raise _TableError(f"第 {line} 行需要完整年度和不早于年末的披露日期，如 2025、2026-03-10") from None


def parse(filename: str, content: bytes, mapping: dict[str, str]) -> list[dict]:
    """Return normalized raw values with provenance. Compare only after applying the cutoff."""
    name, sheet, headers, rows = _read(filename, content)
    if not isinstance(mapping, dict) or not set(mapping) <= _FIELDS.keys():
        raise _TableError("存在无法识别的映射字段")
    selected = {k: h for k, h in mapping.items() if h}
    if not _REQUIRED <= selected.keys():
        raise _TableError("请补全公司、年度、披露日期、单位、营业收入和营业成本的对应关系")
    if any(not isinstance(h, str) or h not in headers for h in selected.values()):
        raise _TableError("映射字段不在原表中，请重新选择")
    if len(set(selected.values())) != len(selected):
        raise _TableError("同一列不能对应多个指标")
    positions = {key: headers.index(h) for key, h in selected.items()}
    cells = {key: get_column_letter(pos + 1) for key, pos in positions.items()}
    parsed, seen, identities, issuers = [], set(), {}, {}
    for number, values in rows:
        rec = {key: values[positions[key]] if key in positions else "" for key in _FIELDS}
        if not rec["company"] or len(rec["company"]) > 80 or len(rec["code"]) > 24:
            raise _TableError(f"第 {number} 行公司名或证券代码无效")
        rec["code"] = rec["code"].upper()
        if rec["code"].isdecimal() and len(rec["code"]) < 6:
            rec["code"] = rec["code"].zfill(6)
        rec["year"], rec["disclosed"] = _period(rec["year"], rec["disclosed"], number)
        rec["unit"] = rec["unit"].removeprefix("人民币").strip()
        if rec["unit"] not in UNITS:
            raise _TableError(f"第 {number} 行单位无法识别，请使用元、千元、万元、百万元或亿元")
        for head, value in zip(headers, values):
            if head.casefold() in ("币种", "货币", "currency") and value.upper() not in ("人民币", "CNY", "RMB"):
                raise _TableError(f"第 {number} 行请确认人民币口径")
            if head in ("口径", "报表口径", "范围") and value not in ("合并", "合并口径", "合并报表"):
                raise _TableError(f"第 {number} 行请确认合并口径")
            if head in ("属性", "数据属性", "数值属性", "类型") and value not in ("实绩", "实际", "披露", "实际值", "原始披露"):
                raise _TableError(f"第 {number} 行请仅使用已披露实绩")
        for key in _AMOUNTS:
            rec[key] = _amount(rec[key], number, key)
        code = rec["code"]
        if identities.setdefault(rec["company"], code) != code:
            raise _TableError(f"第 {number} 行存在同名不同代码的公司，请区分发行人后重新导入")
        if code and issuers.setdefault(code, rec["company"]) != rec["company"]:
            raise _TableError(f"第 {number} 行证券代码对应多个名称，请先核实发行人")
        key = (code or rec["company"], rec["year"], rec["disclosed"])
        if key in seen:
            raise _TableError(f"第 {number} 行与已有记录冲突，请核对公司、年度和披露日期")
        seen.add(key)
        rec["source"] = {"title": name, "sheet": sheet, "row": number, "cells": cells}
        parsed.append(rec)
    return parsed
