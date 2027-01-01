import { type Analysis, type Evidence, num } from "./core";
// Keep this a local lookup. It can point at verified cells, never synthesize company figures.
export function lookup(a: Analysis, q: string): Evidence {
  const unavailable = (what: string): Evidence => ({
    title: "当前资料无法直接回答",
    detail: what,
    formula: "仅检索当前项目已核对结果，不会外传问题。",
    sources: [],
  });
  const years = Array.from(new Set(q.match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g) ?? [])).map(Number);
  const companies = a.peers.filter(
    (c) => q.includes(c.company) || (c.code && q.includes(c.code.split(".")[0])),
  );
  const scope = a.peers.map((p) => p.company).join("、");
  const unknownStock = (q.match(/\d{6}/g) ?? []).some((code) => !a.peers.some((p) => p.code?.startsWith(code)));
  const clean = [...a.peers]
    .sort((a, b) => b.company.length - a.company.length)
    .reduce((t, c) => t.replaceAll(c.company, "").replaceAll(c.code || "\n", ""), q);
  const unrecognized = clean
    .replace(/为什么|为何|怎么解释|如何解释|为什么会|两项|两个|主要|反而|下降|降低|减少|却|都|而|会|呢|吗/g, "")
    .replace(
      /\d{6}|(?:19|20)\d{2}年?|请问|分析|查看|查询|公司|这家|当期|本期|的|对比|以及|历年|合并|营业|年报|毛利率|归母净利润|净利润|净利|产品|组内|毛利|动力电池|动力|系统|电池|储能|业务|同行|行业|口径|排名|同比|变化|上升|提高|增长|多少|是|了|为|何|收入|原始|数据|来源|证据|拆解|其余|贡献|盈利|成本|原因|原材料|涨价|降价|和|怎样|怎么|有|[?？,，。、：:\s]/g,
      "",
    );
  if (unknownStock || unrecognized.length || companies.length > 1 || years.length > 1)
    return unavailable(
      "请指定一个已收录的公司和年份，或直接输入“同行口径”“归母净利润”“毛利率”。当前样本为 " + scope + "。",
    );
  const year = years[0] ?? a.year;
  const t = a.trend.find((t) => t.year === year);
  const peer = companies[0];
  const other = peer && peer.company !== a.company;
  const missing = unavailable("没有找到该标的在所选期间的对应指标。请核对公司、财年和合并口径。");
  if (/净利|盈利/.test(q))
    return !other && !/动力|储能|原因|变化|同比|成本/.test(q) && t?.profit_evidence
      ? t.profit_evidence
      : missing;
  if (/同行|行业|排名/.test(q))
    return year === a.year
      ? {
          title: a.year + " 年产品可比范围",
          detail: a.peers.map((p) => p.company + "（" + p.product_status + "）" + p.reason).join("。"),
          formula: "仅在产品范围一致时比较，样本不代表全行业。",
          sources: a.peers.flatMap((c) => c.product_evidence?.sources ?? []),
        }
      : missing;
  if (other) {
    if (year !== a.year || /储能|拆解|其余|贡献|原因|成本/.test(q)) return missing;
    if (!/毛利|动力/.test(q)) return missing;
    return (/动力/.test(q) ? peer.product_evidence : peer.evidence) ?? missing;
  }
  if (!t) return missing;
  if (
    /为什么|为何|怎么解释|如何解释|原因/.test(q) &&
    /毛利/.test(q) &&
    !/原材料|涨价|降价/.test(q) &&
    year === a.year &&
    a.can_suggest &&
    a.signals.length === 3
  ) {
    const summary = a.signals.map((s) => s.label + " " + num(s.delta, 3, true)).join("，");
    const explanation = a.breakdown.length
      ? a.breakdown.map((s) => s.label + "贡献 " + num(s.total, 3, true)).join("，") +
        " 个百分点。具体经营原因还需核对业务构成、价格和成本。"
      : "在「主动建议」中查看或确认追加拆解，可以核对各组的收入占比和组内毛利率影响。";
    const sources = a.signals.flatMap((s) => s.evidence.sources);
    return {
      title: a.company + " · " + year + " 年毛利率变化",
      detail:
        summary +
        " 个百分点。合并毛利率按各业务收入占比加权，还包括两项电池业务之外的收入和成本。" +
        explanation,
      formula: "各组贡献 = 占比变化 × 上期毛利率 + 本期收入占比 × 毛利率变化。按原值合计，显示值可能有尾差。",
      sources,
    };
  }
  if (/为什么|为何|解释|原因|原材料|涨价|降价/.test(q))
    return {
      title: a.company + " · " + year + " 年经营原因待核",
      detail: "现有数据可以核对算术贡献，仍需采购价格、销量、存货与合同信息，才能判断经营原因。",
      formula: "毛利率 = (营业收入 − 营业成本) ÷ 营业收入",
      sources: t.margin_evidence?.sources ?? [],
    };
  if (/拆解|其余|贡献/.test(q))
    return year === a.year
      ? ((a.breakdown.find((s) => q.includes(s.label.slice(0, 2))) ?? a.breakdown.at(-1))?.evidence ??
          unavailable("请先在主动建议中完成毛利率拆解。"))
      : missing;
  if (/动力|储能|变化|同比/.test(q))
    return year === a.year
      ? ((
          a.signals.find((s) => q.includes(s.label.slice(0, 2))) ?? (!/动力|储能/.test(q) ? a.signals[0] : null)
        )?.evidence ?? missing)
      : missing;
  if (/毛利|营业收入|营业成本/.test(q)) return t.margin_evidence ?? missing;
  return unavailable("本地查询支持按公司或指标查依据，例如“归母净利润”“同行口径”“合并毛利率”。");
}
