// Keeps docs/audit/FINDINGS.md consistent: every finding has a status, and the
// "Still open" list at the top matches the statuses in the section tables.

const fs = require('fs');
const path = require('path');

const FINDINGS = path.join(__dirname, '..', '..', 'docs', 'audit', 'FINDINGS.md');
let passed = 0;
let failed = 0;

function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const lines = fs.readFileSync(FINDINGS, 'utf8').split(/\r?\n/);
const stillOpenStart = lines.findIndex(line => line.trim() === '## Still open');
const sectionsStart = lines.findIndex(line => line.trim() === '## By Section');

function cells(line) {
  return line.split('|').slice(1, -1).map(cell => cell.trim());
}

const ID = /^(N|A|U|D|AN)\d+$/;
const SEVERITY = /CRITICAL|HIGH|MEDIUM|LOW/;

// Summary rows: | ID | severity | issue | location | phase 0 | status |
const summary = new Map();
lines.forEach((line, index) => {
  if (index < sectionsStart || !line.startsWith('|')) return;
  const row = cells(line);
  if (row.length >= 6 && ID.test(row[0]) && SEVERITY.test(row[1]) && !summary.has(row[0])) {
    summary.set(row[0], row[row.length - 1]);
  }
});

const stillOpen = new Set();
lines.slice(stillOpenStart, sectionsStart).forEach(line => {
  const row = line.startsWith('|') ? cells(line) : [];
  if (row.length && ID.test(row[0])) stillOpen.add(row[0]);
});

console.log('Audit findings document');
ok(stillOpenStart >= 0 && sectionsStart > stillOpenStart, 'has a "Still open" list above the sections');
ok(summary.size >= 56, `lists the findings of every section with an id (${summary.size} found)`);

const KNOWN = /Fixed|Accepted|Open|Partly fixed/;
const unknown = [...summary].filter(([, status]) => !KNOWN.test(status)).map(([id]) => id);
ok(unknown.length === 0, `every finding has a recognised status${unknown.length ? ` (missing: ${unknown.join(', ')})` : ''}`);

const unresolved = [...summary].filter(([, status]) => /Open|Partly fixed/.test(status)).map(([id]) => id).sort();
const listed = [...stillOpen].sort();
ok(JSON.stringify(unresolved) === JSON.stringify(listed),
  `"Still open" matches the section tables (tables: ${unresolved.join(', ') || 'none'}; list: ${listed.join(', ') || 'none'})`);

console.log(`\nAudit docs: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
