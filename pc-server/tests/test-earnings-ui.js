// Checks the Earnings overview & analytics tab after the unslop pass:
// no emoji or decoration in the tab, a scoped ochre accent, full money amounts,
// the "Transactions" label, and the element IDs the analytics JS depends on.

const fs = require('fs');
const path = require('path');
const PaymentsCsv = require('../public/js/lib/payments-csv');

const PUBLIC = path.join(__dirname, '..', 'public');
const html = fs.readFileSync(path.join(PUBLIC, 'config.html'), 'utf8');
const css = fs.readFileSync(path.join(PUBLIC, 'css', 'config.css'), 'utf8');
const js = fs.readFileSync(path.join(PUBLIC, 'js', 'config.js'), 'utf8');

let passed = 0;
let failed = 0;

function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

function between(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  const end = text.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0) return '';
  return text.slice(start, end);
}

// WCAG contrast ratio between two #rrggbb colors.
function luminance(hex) {
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const tab = between(html, 'id="tab-earnings"', '<!-- Tab 9: Server Logs -->');
const tabCss = between(css, '/* ─── Earnings overview & analytics', '/* Provider Badges */');

console.log('\n--- Earnings tab markup ---');
ok(tab.length > 0, 'Earnings tab exists in config.html');
ok(!/\p{Extended_Pictographic}/u.test(tab), 'No emoji anywhere in the Earnings tab markup');
ok(/earn-kpi-label">Transactions</.test(tab), 'Second summary figure is labelled "Transactions"');
ok(!/Total Earnings/.test(tab), '"Total Earnings" label is gone from the tab');
ok(!/text-transform/i.test(tab), 'No uppercase text transform in the tab markup');

// Every ID the analytics JS reads or writes must still exist in the tab.
const REQUIRED_IDS = [
  'analytics-donut-legend', 'analytics-donut-svg', 'analytics-ledger-body', 'analytics-trend-svg',
  'btn-clear-column-filters', 'btn-download-filtered-csv', 'btn-ledger-expand', 'btn-ledger-next',
  'btn-ledger-prev', 'btn-refresh-analytics', 'donut-center-amount', 'donut-center-label',
  'filter-col-alias', 'filter-col-date-from', 'filter-col-date-to', 'filter-col-donor',
  'filter-col-min-amount', 'filter-col-note', 'filter-col-provider', 'input-analytics-search',
  'kpi-avg-amount', 'kpi-peak-day', 'kpi-peak-day-sub', 'kpi-total-count', 'kpi-total-revenue',
  'kpi-unique-donors', 'ledger-count-label', 'ledger-pagination-info', 'select-analytics-month',
  'select-analytics-provider', 'select-col-amount-sort', 'select-col-date-sort', 'select-ledger-limit',
  'summary-stat-avg', 'summary-stat-badge', 'summary-stat-count', 'summary-stat-donors', 'summary-stat-total'
];
const missingIds = REQUIRED_IDS.filter(id => !tab.includes(`id="${id}"`));
ok(missingIds.length === 0, `All ${REQUIRED_IDS.length} IDs used by the analytics JS exist in the tab${missingIds.length ? ` (missing: ${missingIds.join(', ')})` : ''}`);

console.log('\n--- Quiet chrome (Earnings tab CSS) ---');
ok(tabCss.length > 0, 'Earnings tab CSS block found');
ok(!/backdrop-filter/.test(tabCss), 'No glass blur on the tab panels');
ok(!/linear-gradient|radial-gradient/.test(tabCss), 'No gradients in the tab styles');
ok(!/background-clip|-webkit-text-fill-color/.test(tabCss), 'No gradient text on figures');
ok(!/transition:\s*all/.test(tabCss), 'No transition: all in the tab styles');
const shadowValues = [...tabCss.matchAll(/box-shadow:\s*([^;]+);/g)].map(m => m[1].replace(/!important/, '').trim());
ok(shadowValues.every(v => v === 'none' || v.startsWith('inset ')), 'No coloured or glow shadows in the tab styles');
ok(!/animation|animate-/.test(tabCss), 'No looping animation in the tab styles');
ok(!/text-transform/.test(tabCss), 'No uppercase text transform in the tab styles');
ok(!/transform:\s*translateY/.test(tabCss), 'No hover lift on the tab cards');

console.log('\n--- Accent (one source: css/theme.css) ---');
const theme = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'theme.css'), 'utf8');
const scoped = between(css, '#tab-earnings {', '}');
ok(/--accent:\s*#9146ff/i.test(theme), 'theme.css defines the accent #9146ff');
ok(!/--accent:/.test(scoped), 'Earnings tab does not redefine the accent, so it follows theme.css');
ok(!/--accent:\s*#/i.test(css), 'config.css does not hard-code an accent colour');
ok(contrast('#ffffff', '#9146ff') >= 4.5, `White text on the accent button reaches 4.5:1 (${contrast('#ffffff', '#9146ff').toFixed(2)}:1)`);
ok(contrast('#d5baff', '#18181b') >= 4.5, `Accent-light text on the panel surface reaches 4.5:1 (${contrast('#d5baff', '#18181b').toFixed(2)}:1)`);

console.log('\n--- Scripts ---');
ok(!/📅|🗓|📊/u.test(js), 'No emoji left in config.js analytics options');
ok(!/formatCompact\(/.test(js), 'Analytics figures no longer call the compact formatter');
ok(!/trendBarGrad/.test(js), 'Timeline no longer uses the gradient fill');
ok(/is-peak/.test(js) && /is-peak/.test(tabCss), 'Peak period bar is the accent, the others stay neutral');
ok(/tr\.earn-row/.test(js) && !/tr\[style\*="border-bottom"\]/.test(js), 'Ledger loading check uses the row class, not inline styles');
ok(/analytics-legend-row/.test(js) && !/analytics-legend-pill/.test(js), 'Donut legend is a ruled list, not glowing pills');
ok(!/box-shadow: 0 0 6px/.test(js), 'Donut legend has no glow');

console.log('\n--- Full money amounts ---');
const MONEY = /^₹\d{1,3}(,\d{3})*\.\d{2}$/;
const donut = PaymentsCsv.computeDonutSegments([
  { amount: 87300, sourceApp: 'gpay' },
  { amount: 500, sourceApp: 'phonepe' },
  { amount: 2000, sourceApp: 'manual entry' }
]);
ok(donut.segments.every(seg => MONEY.test(seg.formattedAmount)), `Donut legend amounts use the full format (${donut.segments.map(s => s.formattedAmount).join(', ')})`);
ok(MONEY.test(donut.formattedTotal), `Donut total uses the full format (${donut.formattedTotal})`);
ok(PaymentsCsv.formatCurrency(87300) === '₹87,300.00', 'formatCurrency gives ₹87,300.00');

// Donut colours: each method keeps its own hue; manual entry is neutral grey and no two methods share a colour.
const methodColors = Object.entries(PaymentsCsv.PROVIDER_METADATA).map(([key, meta]) => [key, meta.color]);
const manualColor = PaymentsCsv.PROVIDER_METADATA.manual.color;
const [mr, mg, mb] = [1, 3, 5].map(i => parseInt(manualColor.slice(i, i + 2), 16));
ok(Math.max(mr, mg, mb) - Math.min(mr, mg, mb) <= 8, 'Manual entry is a neutral grey in the donut');
ok(new Set(methodColors.map(([, c]) => c.toLowerCase())).size === methodColors.length, 'No two payment methods share a donut colour');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
