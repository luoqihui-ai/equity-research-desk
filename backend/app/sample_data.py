"""Small local inputs, transcribed from the approved sample and its methodology note."""

_REPORTS = {
    2023: ("2024-03-15", "disc/disk03/finalpage/2024-03-15/c0ad7caf-6ad1-4e15-a806-1173928099ed", 7, 120, None),
    2024: ("2025-03-14", "download/disc/disk03/finalpage/2025-03-14/60f3502e-72d6-4b20-9f9f-026c73a57c83", 9, 119, 20),
    2025: ("2026-03-10", "download/disc/disk03/finalpage/2026-03-10/f019f96b-b960-410b-b88f-08838a36d81b", 11, 116, 25),
}
_BASE = "https://disc.static.szse.cn/"


def _catl(year, revenue, cost, profit, power=("", ""), storage=("", "")):
    published, path, summary, income, products = _REPORTS[year]
    return {
        "company": "宁德时代", "code": "300750.SZ", "year": year,
        "disclosed": published, "unit": "万元" if year == 2023 else "千元",
        "revenue": revenue, "cost": cost, "profit": profit,
        "power_revenue": power[0], "power_cost": power[1],
        "storage_revenue": storage[0], "storage_cost": storage[1],
        "source": {"title": f"宁德时代 {year} 年报", "url": _BASE + path + ".PDF",
                   "summary": summary, "income": income, "products": products},
    }


def _excerpt(company, code, doc, page, product_page, margins, delta, product=None):
    # The data pack contains the reviewed ratios and page references only.
    # Keep the original reviewed delta rather than subtracting rounded percentages.
    source = {"title": company + " 2025 年报", "income": page, "products": product_page,
              "url": _BASE + "disc/disk03/finalpage/2026-03-28/" + doc + ".PDF"}
    return [
        {"company": company, "code": code, "year": year, "disclosed": "2026-03-28",
         "margin_extract": rate, "change_extract": delta if year == 2025 else None,
         "product_extract": product if year == 2025 else None, "profit": "",
         "source": source}
        for year, rate in zip((2024, 2025), margins)
    ]


def sample_rows() -> list[dict]:
    rows = [
        _catl(2023, "40091704.49", "30907043.40", "4412124.83"),
        _catl(2024, "362012554", "273518959", "50744682",
              ("253041337", "192461282"), ("57290460", "41914003")),
        _catl(2025, "423701834", "312383297", "72201282",
              ("316506369", "241064397"), ("62439820", "45763689")),
    ]
    # Adjustment source is a separate, later version. No future reference in 2023 data.
    rows.append({**rows[0], "disclosed": rows[1]["disclosed"], "restated": True,
                 "adjustment_source": rows[1]["source"]})
    rows.extend(_excerpt("比亚迪", "002594.SZ", "f5cdbdbf-b138-4e83-8c6d-5a7eecb9e670",
                         126, 30, ("19.44", "17.74"), "-1.69"))
    rows.extend(_excerpt("亿纬锂能", "300014.SZ", "5c838bd3-422f-423d-a98c-d47ba58a06bf",
                         90, 20, ("17.41", "16.17"), "-1.24", "15.50"))
    return rows
