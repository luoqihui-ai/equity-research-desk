"""Annual RMB analysis. Preserve original precision through the final display boundary."""
from __future__ import annotations

from datetime import date
from decimal import Decimal as D, localcontext, ROUND_HALF_UP

from .ingest import UNITS
from .sample_data import sample_rows

__all__ = ["analyze", "sample_rows"]
_GROUPS = ("动力电池系统", "储能电池系统", "其余业务合计")
_BASIS = "毛利率 = (营业收入 − 营业成本) ÷ 营业收入 × 100%"
_ADJUSTED_COST = D("309070434") + D("14911696")


def _number(value, digits=6):
    return None if value is None else float(value.quantize(D(1).scaleb(-digits), rounding=ROUND_HALF_UP))


def _raw(row, field):
    if not row.get(field):
        return None
    if field == "cost" and row.get("restated"):
        return _ADJUSTED_COST * 1000
    return D(row[field]) * UNITS[row["unit"]]


def _rate(revenue, cost):
    if revenue is None or cost is None or revenue <= 0:
        return None
    return (revenue - cost) / revenue * 100


def _margin(row, prefix=""):
    if not row:
        return None
    if "margin_extract" in row:
        field = "product_extract" if prefix else "margin_extract"
        return D(row[field]) if row.get(field) else None
    return _rate(_raw(row, prefix + "revenue"), _raw(row, prefix + "cost"))


def _diff(now, prev):
    return now - prev if now is not None and prev is not None else None


def _evidence(title, formula, detail, sources):
    return {"title": title, "formula": formula, "detail": detail, "sources": sources}


def _source(source, location, value, page=None):
    return {"title": source["title"],
            "location": (f"第 {page} 页 · " if page else "") + location,
            "value": value,
            "url": source["url"] + f"#page={page}" if page else None}


def _sources(row, kind="income"):
    if not row:
        return []
    src = row["source"]
    when = str(row["year"]) + " 年"
    if "margin_extract" in row:
        if kind == "income":
            extra = " · 经重述" if row["company"] == "比亚迪" and row["year"] == 2024 else ""
            return [_source(src, f"合并利润表 · {when}列{extra}",
                            "毛利率 " + row["margin_extract"] + "%（复核摘录）", src["income"])]
        if kind == "power":
            rate = row["product_extract"]
            return [_source(src, "分产品 · " + ("动力电池" if rate else "汽车及相关产品等"),
                            f"{when} · {rate}%（摘录）" if rate else "产品范围较宽，排除",
                            src["products"])]
        return []
    if kind == "profit":
        fields = [("profit", "归母净利润")]
        label, page = "主要会计数据", src.get("summary")
    else:
        prefix = "" if kind == "income" else kind + "_"
        fields = [(prefix + "revenue", "营业收入"), (prefix + "cost", "营业成本")]
        label = {"income": "合并利润表", "power": _GROUPS[0], "storage": _GROUPS[1]}[kind]
        page = src.get("income" if kind == "income" else "products")
    data = [(key, title) for key, title in fields if row.get(key)]
    if not data:
        return []
    location = f"{label} · {when}列"
    if not page:
        coords = "、".join(src["cells"][key] + str(src["row"]) for key, _ in data)
        location = f"{src['sheet'] or 'CSV'} · {coords} · {when} · 披露 {row['disclosed']}"
    values = "，".join(f"{title} {row[key]} {row['unit']}" for key, title in data)
    result = [_source(src, location, values, page)]
    if row.get("restated") and kind == "income":
        result.append(_source(row["adjustment_source"], "营业成本重列 · 2023 年",
                              "原列报 309070434 + 重分类 14911696 = 323982130 千元", 163))
    return result


def _margin_evidence(row, previous=None):
    current = _margin(row)
    detail = f"{row['year']} 年合并口径"
    if current is not None:
        detail += f" · {current:.2f}%"
    else:
        detail += " · 营业收入非正或资料缺失，毛利率不适用"
    if "margin_extract" in row:
        detail += "。采用样本复核表摘录的比例及差额，原金额请查年报。展示值四舍五入后可能有尾差"
    if row.get("restated"):
        detail += "。采用 2024 年报重列的营业成本，原列报毛利率 22.91%，差异源于费用重分类"
    prev = _margin(previous)
    if prev is not None:
        detail += f"。上年 {prev:.2f}%"
    formula = _BASIS + ("。变化 = 本期 − 上期（百分点）" if previous else "")
    return _evidence(row["company"] + " · 合并毛利率", formula, detail,
                     _sources(row) + _sources(previous))


def _trend(row):
    profit = _raw(row, "profit")
    evidence = None
    if profit is not None:
        scale = 100_000_000 // UNITS[row["unit"]]
        evidence = _evidence(f"{row['company']} · {row['year']} 年归母净利润",
                             f"{row['profit']} {row['unit']} ÷ {scale:,} = {profit / 100_000_000:f} 亿元",
                             "人民币 · 已披露实绩 · 归属于母公司股东的净利润", _sources(row, "profit"))
    return {"year": row["year"], "profit": _number(profit / 100_000_000, 12) if profit is not None else None,
            "margin": _number(_margin(row)), "profit_evidence": evidence, "margin_evidence": _margin_evidence(row)}


def _product_issue(row):
    """Validate the disclosed components without requiring a separate storage business."""
    power, power_cost = _raw(row, "power_revenue"), _raw(row, "power_cost")
    if power is None or power_cost is None:
        return None  # Missing power metrics are excluded separately.
    revenue, cost = _raw(row, "revenue"), _raw(row, "cost")
    storage, storage_cost = _raw(row, "storage_revenue"), _raw(row, "storage_cost")
    if revenue is None or cost is None or revenue <= 0 or power <= 0:
        return "合并数据缺失或收入非正，暂停产品比较"
    if (storage is None) != (storage_cost is None):
        return "储能收入与成本未成对披露，无法核对分项合计"
    storage, storage_cost = storage or D(0), storage_cost or D(0)
    if min(cost, power_cost, storage_cost) < 0:
        return "合并或分项成本为负，需核对原始口径"
    if storage < 0 or (storage == 0 and storage_cost > 0):
        return "储能收入与成本异常，需核对原始口径"
    rest_revenue = revenue - power - storage
    rest_cost = cost - power_cost - storage_cost
    if rest_revenue < 0 or rest_cost < 0 or (rest_revenue == 0 and rest_cost > 0):
        return "分项收入或成本与合并数据无法勾稽，暂停产品比较"
    return None


def _peer(row, previous):
    now, prev = _margin(row), _margin(previous)
    delta = D(row["change_extract"]) if row.get("change_extract") and prev is not None else _diff(now, prev)
    product = _margin(row, "power_")
    product_sources = _sources(row, "power")
    formula = _BASIS if product is not None else "缺少同口径分项"
    if "margin_extract" in row:
        if product is None:
            status, reason = "排除", "汽车及相关产品等合并披露，无法单独提取动力电池系统"
        else:
            status, reason = "待核", "披露为动力电池，产品范围与系统口径仍需核对"
    elif issue := _product_issue(row):
        status, reason, product = "待核", issue, None
        product_sources += _sources(row) + _sources(row, "storage")
        formula = "核对收入与成本：合并数 − 动力电池分项 − 已披露的储能分项 = 其余业务"
    elif product is None:
        status, reason = "排除", "缺少有效的动力电池收入或成本，不能参与产品比较"
    else:
        status, reason = "可用", "动力电池系统，按已核对的产品范围计算"
    evidence = _evidence(f"{row['company']} · 动力电池", formula,
                         reason, product_sources) if product_sources else None
    return {"company": row["company"], "code": row["code"], "margin": _number(now),
            "prior_margin": _number(prev), "delta": _number(delta), "product_margin": _number(product),
            "product_status": status, "reason": reason, "evidence": _margin_evidence(row, previous),
            "product_evidence": evidence}


def _segments(row):
    """Check membership, then compute (revenue share, margin) for mutually exclusive groups."""
    revenue, cost = _raw(row, "revenue"), _raw(row, "cost")
    if revenue is None or cost is None or revenue <= 0 or cost < 0:
        return None
    pairs = [(_raw(row, k + "_revenue"), _raw(row, k + "_cost")) for k in ("power", "storage")]
    if any(r is None or c is None for r, c in pairs):
        return None
    pairs.append((revenue - pairs[0][0] - pairs[1][0], cost - pairs[0][1] - pairs[1][1]))
    if any(r <= 0 or c < 0 for r, c in pairs):
        return None
    return [(r / revenue, _rate(r, c)) for r, c in pairs]


def _decompose(row, previous, warnings):
    if not previous or _margin(row) is None or _margin(previous) is None:
        return [], []
    current, prior = _segments(row), _segments(previous)
    if not current or not prior:
        warnings.append("两期分产品收入或成本缺失、无法勾稽或分母非正，暂停分组拆解。")
        return [], []
    signals, breakdown = [], []
    for label, kind in (("合并", "income"), ("动力电池", "power"), ("储能电池", "storage")):
        prefix = "" if kind == "income" else kind + "_"
        now, old = _margin(row, prefix), _margin(previous, prefix)
        evidence = _evidence(f"{label}毛利率变化", _BASIS + "。变化 = 本期 − 上期",
                             f"{previous['year']} 年 {old:.4f}% → {row['year']} 年 {now:.4f}%，变化 {now-old:+.3f} 个百分点",
                             _sources(row, kind) + _sources(previous, kind))
        signals.append({"label": label, "delta": _number(now - old), "evidence": evidence})
    for i, (w, m) in enumerate(current):
        old_w, old_m = prior[i]
        mix, within = (w - old_w) * old_m, w * (m - old_m)
        kinds = (("income", "power"), ("income", "storage"), ("income", "power", "storage"))[i]
        sources = [item for r in (row, previous) for kind in kinds for item in _sources(r, kind)]
        detail = (f"收入占比 {old_w*100:.4f}% → {w*100:.4f}%，组内毛利率 {old_m:.4f}% → {m:.4f}%。"
                  f"占比影响 {mix:+.3f}，组内影响 {within:+.3f}，合计 {mix+within:+.3f} 个百分点。")
        if i == 2:
            detail += "其余业务收入、成本均为合并数减动力和储能，不能据此归因到具体产品。"
        evidence = _evidence(_GROUPS[i] + " · 毛利率贡献",
                             "占比影响 = 占比变化 × 上期毛利率。组内影响 = 本期占比 × 毛利率变化。两项按原值相加。",
                             detail, sources)
        breakdown.append({"label": _GROUPS[i], "mix": _number(mix),
                          "within": _number(within), "total": _number(mix + within), "evidence": evidence})
    return signals, breakdown


def _visible(rows, cutoff):
    """Choose versions after filtering. Later restatements must never enter the old view."""
    companies = {}
    for row in rows:
        if not row.get("disclosed"):
            continue
        try:
            public = date.fromisoformat(row["disclosed"])
        except (TypeError, ValueError):
            continue
        if public > cutoff:
            continue
        history = companies.setdefault(row["company"], {})
        year = row["year"]
        if year not in history or row["disclosed"] > history[year]["disclosed"]:
            history[year] = row
    return companies


def _matches(row, subject):
    return subject == row["company"] or bool(row["code"] and subject.upper() in (
        row["code"], row["code"].split(".")[0]))


def analyze(rows: list[dict], as_of: str, subject: str = "") -> dict:
    try:
        cutoff = date.fromisoformat(as_of)
    except (TypeError, ValueError):
        raise ValueError("研究截至日需为有效日期") from None
    companies = _visible(rows, cutoff)
    if not companies:
        raise ValueError("截至所选日期没有可用的已披露年报，请调整日期或补充资料")
    subject = subject.strip()
    matches = [name for name, hist in companies.items() if _matches(hist[max(hist)], subject)]
    if subject and len(matches) != 1:
        raise ValueError("请填写在当前截至日有资料的公司全名或唯一证券代码")
    company = matches[0] if subject else next(iter(companies))
    history = companies[company]
    year = max(history)
    row, previous = history[year], history.get(year - 1)
    warnings = []
    if previous is None:
        warnings.append("缺少上年同口径记录，无法计算同比变化。")
    with localcontext() as context:
        context.prec = 80
        context.rounding = ROUND_HALF_UP
        if _margin(row) is None:
            warnings.append("营业收入非正或缺失，暂停本期毛利率计算。")
        if not row.get("profit"):
            warnings.append("缺少归母净利润，未用净利润替代。")
        trend = [_trend(history[y]) for y in sorted(history)]
        peers = [_peer(hist[year], hist.get(year - 1)) for hist in companies.values() if year in hist]
        if len(peers) == 1:
            warnings.append("尚无本年度可比公司，可补充同年度同行数据。")
        elif len(peers) < len(companies):
            warnings.append("部分公司缺少同年度数据，已排除。")
        signals, breakdown = _decompose(row, previous, warnings)
        suggest = bool(signals and all(signals[0]["delta"] * s["delta"] < 0 for s in signals[1:]))
    titles = {r["source"]["title"] for name, hist in companies.items() for y, r in hist.items()
              if name == company or (year in hist and y in (year, year - 1))}
    titles.update(r["adjustment_source"]["title"] for r in history.values() if r.get("restated"))
    return {"company": company, "code": row["code"], "year": year, "prior_year": year - 1,
            "source_count": len(titles), "trend": trend, "peers": peers, "signals": signals,
            "breakdown": breakdown, "can_suggest": suggest, "warnings": warnings}
