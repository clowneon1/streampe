// Storage safety helpers (audit section "Database", findings D1-D13).
// Unit tests: no server is started. The real-server behaviour is covered in
// tests/test-server-security.js.

process.env.TZ = 'Asia/Kolkata'; // D3 only shows up east of UTC; set before any Date is created.

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const safety = require('../storage-safety');
const PaymentsCsv = require('../public/js/lib/payments-csv');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-storage-test-'));

console.log('Night-time payments keep their local day (D3)');
{
  const ts = new Date('2026-12-01T00:30:00+05:30').getTime();
  const when = safety.localDateTimeParts(ts);
  ok(when.date === '2026-12-01' && when.time === '00:30:00', `00:30 on 1 Dec in India is stored as ${when.date} ${when.time}`);
  ok(PaymentsCsv.getMonthKey(when.date) === '2026-12', 'it is filed in the December ledger');
  const row = PaymentsCsv.formatCsvRow({ id: 'a', timestamp: ts, date: when.date, time: when.time, sender: 'x', amount: 5 });
  ok(Number(row.split(',')[1]) === ts, 'its timestamp is not shifted when written to the ledger');
  const fallback = safety.localDateTimeParts('not a time');
  ok(/^\d{4}-\d{2}-\d{2}$/.test(fallback.date) && /^\d{2}:\d{2}:\d{2}$/.test(fallback.time), 'an unusable timestamp falls back to the current time');
}

console.log('Files survive a crash and unreadable files are kept (D4)');
{
  const file = path.join(tmp, 'settings.json');
  safety.writeFileAtomic(file, '{"a":1}');
  safety.writeFileAtomic(file, '{"a":2}');
  ok(fs.readFileSync(file, 'utf8') === '{"a":2}', 'an atomic write replaces the previous content');
  ok(fs.readdirSync(tmp).filter(n => n.includes('.tmp-')).length === 0, 'no temp file is left behind');

  ok(safety.readJsonOrQuarantine(path.join(tmp, 'missing.json')) === null, 'a missing file reads as null without side effects');
  ok(safety.readJsonOrQuarantine(file).a === 2, 'a good file is read normally');

  const broken = path.join(tmp, 'profiles.json');
  fs.writeFileSync(broken, '{"activeProfile":"Default","profiles":{"Defau');
  let reported = null;
  const result = safety.readJsonOrQuarantine(broken, (err, movedTo) => { reported = movedTo; });
  const kept = fs.readdirSync(tmp).filter(n => n.startsWith('profiles.json.corrupt-'));
  ok(result === null && kept.length === 1 && !fs.existsSync(broken), 'a cut-off file is moved aside, not left to be overwritten');
  ok(reported && fs.readFileSync(reported, 'utf8').startsWith('{"activeProfile"'), 'the kept copy still holds the original bytes');
}

console.log('Ledger files are only rewritten when nothing can be lost (D7)');
{
  const header = 'id,timestamp,date,time,sender,canonicalSender,amount,currency,sourceApp,message';
  ok(safety.isSafeToRewriteLedger(`${header}\na,1,2026-01-01,10:00:00,Rahul,rahul,5.00,INR,GPay,hi\n`, 1), 'a healthy file may be rewritten');
  ok(!safety.isSafeToRewriteLedger(`${header}\na,1,2026-01-01,10:00:00,"Rahul,rahul,5.00,INR,GPay,hi\nb,2,...\n`, 1), 'a file with an unbalanced quote is left alone');
  ok(!safety.isSafeToRewriteLedger(`${header}\n???\n???\n`, 0), 'a file whose rows could not be read is left alone');
  ok(safety.isSafeToRewriteLedger(`${header}\n`, 0), 'a header-only file may be rewritten');

  const ledger = path.join(tmp, '05.csv');
  fs.writeFileSync(ledger, 'original');
  safety.backupOnce(ledger);
  fs.writeFileSync(ledger, 'changed');
  safety.backupOnce(ledger);
  ok(fs.readFileSync(`${ledger}.bak`, 'utf8') === 'original', 'the one-time backup keeps the first version');
}

console.log('The ledger is backed up before a replace (D2)');
{
  const data = path.join(tmp, 'data');
  fs.mkdirSync(path.join(data, '2026'), { recursive: true });
  fs.writeFileSync(path.join(data, '2026', '04.csv'), 'april');
  fs.writeFileSync(path.join(data, '2026', '05.csv'), 'may');
  fs.writeFileSync(path.join(data, 'aliases.csv'), 'not a ledger file');
  const backups = path.join(tmp, 'backups');
  const first = safety.backupLedger(data, backups, new Date('2026-05-01T10:00:00Z'));
  ok(fs.readFileSync(path.join(first, '2026', '04.csv'), 'utf8') === 'april' && fs.readFileSync(path.join(first, '2026', '05.csv'), 'utf8') === 'may',
    'every month file is copied');
  ok(!fs.existsSync(path.join(first, 'aliases.csv')), 'only ledger month files are copied');
  for (let i = 1; i <= 6; i++) safety.backupLedger(data, backups, new Date(`2026-05-0${i + 1}T10:00:00Z`));
  const kept = fs.readdirSync(backups).sort();
  ok(kept.length === 5 && !kept.includes(path.basename(first)), 'only the five newest backups are kept');
  ok(safety.backupLedger(path.join(tmp, 'empty-data'), backups) === null, 'nothing to back up returns null');
}

console.log('Profile names (D6)');
{
  for (const good of ['Default', 'My Stream 2', 'gaming_night', 'मेरा स्ट्रीम', 'v2.5-test']) ok(safety.isValidProfileName(good), `"${good}" is accepted`);
  for (const bad of ['__proto__', 'constructor', 'prototype', '', '  padded ', 'a/b', '..\\x', '<script>', 'x'.repeat(41), 42, null]) {
    ok(!safety.isValidProfileName(bad), `${JSON.stringify(bad)} is refused`);
  }
  const profiles = { Default: {} };
  ok(safety.hasOwn(profiles, 'Default') && !safety.hasOwn(profiles, 'constructor') && !safety.hasOwn(profiles, '__proto__') && !safety.hasOwn(profiles, undefined),
    'only real profiles count as existing');
}

console.log('Storage folder (D1)');
{
  const local = process.platform === 'win32' ? 'D:\\StreamPe' : '/home/user/streampe';
  ok(safety.isSafeStorageRoot(local), 'a full local path is accepted');
  for (const bad of ['\\\\attacker\\share', '//attacker/share', 'relative\\folder', '..\\..\\x', '', '   ', null, 'C:\\ok\0bad']) {
    ok(!safety.isSafeStorageRoot(bad), `${JSON.stringify(bad)} is refused`);
  }
}

console.log('Stored payment fields are cleaned and capped (D9)');
{
  ok(safety.cleanText('  Rahul  ', 120) === 'Rahul', 'text is trimmed');
  ok(safety.cleanText('x'.repeat(5000), safety.FIELD_LIMITS.message).length === 500, 'a long message is cut to the limit');
  ok(safety.cleanText({ a: 1 }, 50, 'Unknown') === 'Unknown' && safety.cleanText(null, 50, 'Unknown') === 'Unknown', 'objects and null use the fallback');
  ok(safety.cleanText(12345, 50) === '12345', 'numbers become text');
  ok(safety.cleanText('a\u0000b\u0007c', 50) === 'abc', 'control characters are removed');
  ok(safety.cleanCurrency('usd') === 'USD' && safety.cleanCurrency('rupees!!') === 'INR' && safety.cleanCurrency(5) === 'INR' && safety.cleanCurrency(undefined) === 'INR',
    'currency is a 3-letter code or INR');
}

console.log('Download file names (D12)');
{
  ok(safety.safeFileNamePart('Default') === 'Default', 'a plain name is unchanged');
  const hostile = safety.safeFileNamePart('a"b/../c\r\nX: y');
  ok(!/["\\/\r\n:]/.test(hostile) && !hostile.includes('..'), `quotes, slashes, dots and line breaks are removed (${hostile})`);
  ok(safety.safeFileNamePart('', 'all') === 'all' && safety.safeFileNamePart('मेरा').length > 0, 'empty and non-ASCII names still give a usable value');
}

console.log('Processed-id memory is bounded (D13)');
{
  const ids = new Set();
  for (let i = 0; i < 12; i++) safety.rememberId(ids, `id-${i}`, 10);
  ok(ids.size === 10 && !ids.has('id-0') && !ids.has('id-1') && ids.has('id-11'), 'the oldest ids are dropped first');
}

console.log('Spreadsheet-safe downloads round-trip (D8)');
{
  const tx = { id: 'a1', timestamp: 1796065200000, date: '2026-12-01', time: '10:00:00', sender: '=HYPERLINK("http://x","refund")', amount: 1, sourceApp: '@app', message: '-thanks +1' };
  const stored = PaymentsCsv.serializeCsv([tx]);
  const download = PaymentsCsv.serializeCsv([tx], { spreadsheetSafe: true });
  ok(stored.includes(',"=HYPERLINK(') && !stored.includes("'="), 'the ledger on disk keeps the original text');
  ok(download.includes(`"'=HYPERLINK(`) && download.includes(",'@app,") && download.includes(",'-thanks +1"), 'a download puts a quote before = @ and -');
  ok(PaymentsCsv.neutralizeFormula('Rahul Kumar') === 'Rahul Kumar' && PaymentsCsv.neutralizeFormula('+91 98765') === "'+91 98765", 'ordinary text is untouched; a leading + is quoted');
  const back = PaymentsCsv.parseCsv(download)[0];
  ok(PaymentsCsv.restoreFormula(back.sender) === tx.sender && PaymentsCsv.restoreFormula(back.message) === tx.message && PaymentsCsv.restoreFormula(back.sourceApp) === tx.sourceApp,
    're-importing a download gives back the original text');
  ok(PaymentsCsv.restoreFormula("'hello") === "'hello", 'a real leading quote is not stripped');
}

console.log('Impossible dates are not stored (D11)');
{
  const ts = new Date('2026-06-15T12:00:00+05:30').getTime();
  ok(PaymentsCsv.normalizeDate('2026-13-45', ts) === '2026-06-15', 'month 13 falls back to the payment time');
  ok(PaymentsCsv.normalizeDate('45/45/2026', ts) === '2026-06-15', 'day 45 falls back to the payment time');
  ok(PaymentsCsv.getMonthKey('2026-13-45') !== '2026-13', 'no month-13 ledger file can be created');
  ok(PaymentsCsv.normalizeDate('2026-12-07') === '2026-12-07' && PaymentsCsv.normalizeDate('7/12/2026') === '2026-12-07' && PaymentsCsv.normalizeDate('15 Aug 2026') === '2026-08-15',
    'real dates in the supported formats still parse');
}

console.log('ZIP reading (D10)');
{
  function zipEntry(name, text, { deflate = false, dataDescriptor = false } = {}) {
    const raw = Buffer.from(text, 'utf8');
    const data = deflate ? zlib.deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(dataDescriptor ? 8 : 0, 6);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(dataDescriptor ? 0 : data.length, 18);
    local.writeUInt32LE(dataDescriptor ? 0 : raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    const descriptor = dataDescriptor ? Buffer.alloc(16) : Buffer.alloc(0);
    if (dataDescriptor) { descriptor.writeUInt32LE(0x08074b50, 0); descriptor.writeUInt32LE(data.length, 8); descriptor.writeUInt32LE(raw.length, 12); }
    return { nameBuf, data, raw, method: deflate ? 8 : 0, body: Buffer.concat([local, data, descriptor]) };
  }
  function zipFile(entries) {
    let offset = 0;
    const central = entries.map(e => {
      const cd = Buffer.alloc(46 + e.nameBuf.length);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(e.method, 10);
      cd.writeUInt32LE(e.data.length, 20);
      cd.writeUInt32LE(e.raw.length, 24);
      cd.writeUInt16LE(e.nameBuf.length, 28);
      cd.writeUInt32LE(offset, 42);
      e.nameBuf.copy(cd, 46);
      offset += e.body.length;
      return cd;
    });
    const cdBuf = Buffer.concat(central);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...entries.map(e => e.body), cdBuf, eocd]);
  }

  const plain = safety.parseZipEntries(zipFile([zipEntry('earnings_ledger.csv', 'id,amount\na,5'), zipEntry('aliases.csv', 'sender,alias\nx,y', { deflate: true })]));
  ok(plain.length === 2 && plain[0].content === 'id,amount\na,5' && plain[1].content === 'sender,alias\nx,y', 'stored and deflated entries are read');

  const streamed = safety.parseZipEntries(zipFile([zipEntry('earnings_ledger.csv', 'id,amount\na,5', { deflate: true, dataDescriptor: true }), zipEntry('aliases.csv', 'sender,alias\nx,y', { deflate: true, dataDescriptor: true })]));
  ok(streamed.length === 2 && streamed[0].content === 'id,amount\na,5' && streamed[1].content === 'sender,alias\nx,y',
    'a ZIP written with data descriptors is read (it used to parse as empty)');

  const bomb = zipFile([zipEntry('earnings_ledger.csv', 'a'.repeat(5 * 1024 * 1024), { deflate: true })]);
  let refused = false;
  try { safety.parseZipEntries(bomb, 1024 * 1024); } catch (e) { refused = /too large/i.test(e.message); }
  ok(bomb.length < 64 * 1024 && refused, 'an entry that inflates past the limit is refused');
  ok(safety.parseZipEntries(Buffer.from('not a zip at all, just text')).length === 0, 'a non-ZIP buffer gives no entries');
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nStorage safety: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
