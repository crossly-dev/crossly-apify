// Renders the report built in run.js as a self-contained HTML page or as Markdown. No scripts, no external files.
import { escapeHtml, money } from './shared/format.js';

const count = (n) => (n === null || n === undefined ? '-' : String(n));
const percent = (n) => (n === null || n === undefined ? '-' : `${Math.round(n * 100)}%`);

const KPIS = [
  ['Sales', (s) => count(s.salesCount)],
  ['Units sold', (s) => count(s.unitsSold)],
  ['Net sales', (s) => money(s.netSales)],
  ['Fees', (s) => money(s.fees)],
  ['Net profit', (s) => money(s.netProfit)],
];

const notes = (report, { demo } = {}) => [
  demo ? 'Sample data: this run had no Crossly token.' : null,
  report.summary.pendingDetails ? `${report.summary.pendingDetails} sale(s) are still waiting for their details, so their money is not in these numbers yet.` : null,
  `Days are counted in the ${report.tz} time zone. Amounts are in your account's currency.`,
].filter(Boolean);

export function renderMarkdown(report, extra = {}) {
  const lines = [`# ${report.title}`, '', `${report.summary.label}`, ''];
  lines.push('| Measure | Value |', '| --- | ---: |', ...KPIS.map(([name, get]) => `| ${name} | ${get(report.summary)} |`), '');
  if (report.marketplaces.length) {
    lines.push('## By marketplace', '', '| Marketplace | Sales | Net sales | Fees | Net profit | Share |', '| --- | ---: | ---: | ---: | ---: | ---: |');
    for (const m of report.marketplaces) lines.push(`| ${m.label} | ${count(m.salesCount)} | ${money(m.netSales)} | ${money(m.fees)} | ${money(m.netProfit)} | ${percent(m.share)} |`);
    lines.push('');
  }
  if (report.series.length) {
    lines.push('## By day', '', '| Day | Sales | Net sales | Net profit |', '| --- | ---: | ---: | ---: |');
    for (const d of report.series) lines.push(`| ${d.label} | ${count(d.salesCount)} | ${money(d.netSales)} | ${money(d.netProfit)} |`);
    lines.push('');
  }
  lines.push(...notes(report, extra).map((n) => `_${n}_`), '');
  return lines.join('\n');
}

export function renderHtml(report, extra = {}) {
  const peak = Math.max(1, ...report.series.map((d) => d.netSales ?? 0));
  const bar = (v) => `<span class="bar" style="width:${Math.round(((v ?? 0) / peak) * 100)}%"></span>`;
  const tiles = KPIS.map(([name, get]) => `<div class="tile"><div class="v">${escapeHtml(get(report.summary))}</div><div class="k">${name}</div></div>`).join('');
  const marketplaces = report.marketplaces.length
    ? `<h2>By marketplace</h2><table><tr><th>Marketplace</th><th>Sales</th><th>Net sales</th><th>Fees</th><th>Net profit</th><th>Share</th></tr>${report.marketplaces
        .map((m) => `<tr><td>${escapeHtml(m.label)}</td><td>${count(m.salesCount)}</td><td>${money(m.netSales)}</td><td>${money(m.fees)}</td><td>${money(m.netProfit)}</td><td>${percent(m.share)}</td></tr>`)
        .join('')}</table>`
    : '<p>No sales in this period.</p>';
  const days = report.series.length
    ? `<h2>By day</h2><table><tr><th>Day</th><th>Sales</th><th>Net sales</th><th class="wide"></th><th>Net profit</th></tr>${report.series
        .map((d) => `<tr><td>${escapeHtml(d.label)}</td><td>${count(d.salesCount)}</td><td>${money(d.netSales)}</td><td class="wide">${bar(d.netSales)}</td><td>${money(d.netProfit)}</td></tr>`)
        .join('')}</table>`
    : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(report.title)}</title>
<style>
body{font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;color:#1f2430;background:#f6f7f9;margin:0;padding:24px}
main{max-width:860px;margin:0 auto;background:#fff;border:1px solid #e3e6ec;border-radius:12px;padding:24px 28px}
h1{font-size:22px;margin:0}h2{font-size:16px;margin:28px 0 8px}.sub{color:#687083;margin:2px 0 18px}
.tiles{display:flex;flex-wrap:wrap;gap:12px}.tile{flex:1 1 130px;border:1px solid #e3e6ec;border-radius:10px;padding:12px 14px}
.v{font-size:22px;font-weight:650}.k{color:#687083;font-size:13px}
table{border-collapse:collapse;width:100%}th,td{text-align:right;padding:6px 8px;border-bottom:1px solid #eef0f4;white-space:nowrap}
th:first-child,td:first-child{text-align:left}th{color:#687083;font-weight:600;font-size:13px}
.wide{width:40%;text-align:left}.bar{display:inline-block;height:10px;min-width:1px;background:#4f6df5;border-radius:3px}
.note{color:#687083;font-size:13px;margin:6px 0 0}
</style></head><body><main>
<h1>${escapeHtml(report.title)}</h1><p class="sub">${escapeHtml(report.summary.label)}</p>
<div class="tiles">${tiles}</div>
${marketplaces}
${days}
${notes(report, extra).map((n) => `<p class="note">${escapeHtml(n)}</p>`).join('')}
</main></body></html>
`;
}
