// Checks that the website is deployed only by hand, never by a push or a merged PR.

const fs = require('fs');
const path = require('path');

const yml = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'static.yml'), 'utf8').replace(/\r\n/g, '\n');

let failed = 0;
function ok(cond, label) {
  if (cond) console.log(`  ✅ ${label}`);
  else { failed++; console.error(`  ❌ ${label}`); }
}

console.log('\n--- Website deploy workflow ---');
const on = (yml.match(/^on:\n((?:[ \t]+.*\n|\n)+)/m) || [])[1] || '';
const triggers = [...on.matchAll(/^ {2}([\w-]+):/gm)].map(m => m[1]);
ok(triggers.length === 1 && triggers[0] === 'workflow_dispatch', `The only trigger is manual (${triggers.join(', ')})`);
ok(/path: 'website\/'/.test(yml) && /actions\/deploy-pages@/.test(yml), 'It deploys the website folder');

if (failed > 0) process.exit(1);
