const { execSync } = require('child_process');
const path = require('path');

console.log('========================================');
console.log('🚀 Running StreamPe Complete Test Suite');
console.log('========================================\n');

const tests = [
  { name: 'Database & CSV Storage Engine Tests', file: 'scripts/test-database.js' },
  { name: 'Profile Aliases & ZIP Backup Engine Tests', file: 'tests/test-alias-zip-workflow.js' },
  { name: 'Canonical Donor Matching & Leaderboard Aggregation Tests', file: 'tests/test-canonical-donor-matching.js' },
  { name: 'In-App Auto-Update & Semver Tests', file: 'tests/test-update-checker.js' },
  { name: 'Lazy Month CSV Reader & RAM Eviction Tests', file: 'tests/test-lazy-csv-reader.js' },
  { name: 'Month CSV Sharding & Multi-Month Persistence Tests', file: 'tests/test-month-sharding-persistence.js' },
  { name: 'Bug Bounty Remediation Verification Tests', file: 'tests/test-bug-bounty-fixes.js' },
  { name: 'Payment Parsers, Template Helpers & Rules Tests', file: 'tests/test-payment-parser-rules.js' },
  { name: 'WebSocket Live Pipeline & Broadcast Tests', file: 'tests/test-websocket-live-pipeline.js' },
  { name: 'REST API Endpoints Integration Tests', file: 'tests/test-api-endpoints.js' },
  { name: 'Request Guards (Origin, Host, Desktop-Only) Tests', file: 'tests/test-request-guards.js' },
  { name: 'Optional Dashboard Password Tests', file: 'tests/test-admin-auth.js' },
  { name: 'Storage Safety (Atomic Writes, Import, Dates, ZIP) Tests', file: 'tests/test-storage-safety.js' },
  { name: 'App/Core Safety (Speech, Logs, Updates, Desktop Shell) Tests', file: 'tests/test-core-safety.js' },
  { name: 'Phone-Reachable Network Address Tests', file: 'tests/test-network-address.js' },
  { name: 'mDNS Announcement (Adapter, Failed Sends) Tests', file: 'tests/test-mdns.js' },
  { name: 'Server Stops With StreamPe (Closed Output) Tests', file: 'tests/test-parent-guard.js' },
  { name: 'Real Server Security Integration Tests', file: 'tests/test-server-security.js' },
  { name: 'Phone Access (Tokens and Real Server) Tests', file: 'tests/test-phone-access.js' },
  { name: 'UI & Overlay Hardening (XSS, Messaging, CDN) Tests', file: 'tests/test-ui-hardening.js' },
  { name: 'Default Alert Template (Transparent, No Accent) Tests', file: 'tests/test-default-alert-template.js' },
  { name: 'UI DOM Contract & Element ID Integrity Tests', file: 'tests/test-ui-dom-contract.js' },
  { name: 'Earnings Tab Unslop (Accent, Money Format, Labels) Tests', file: 'tests/test-earnings-ui.js' },
  { name: 'Config Shell Unslop (Ochre Accent, Flat Buttons) Tests', file: 'tests/test-config-shell-unslop.js' },
  { name: 'Config Shared Components Unslop (Sections, Labels, Chips) Tests', file: 'tests/test-config-components-unslop.js' },
  { name: 'Alert Templates Tab Unslop (Config Page) Tests', file: 'tests/test-alert-templates-unslop.js' },
  { name: 'Test Alerts Tab Unslop (Config Page) Tests', file: 'tests/test-test-alerts-unslop.js' },
  { name: 'Logs Tab Unslop (Config Page) Tests', file: 'tests/test-logs-unslop.js' },
  { name: 'Updates Tab Unslop (Config Page) Tests', file: 'tests/test-updates-unslop.js' },
  { name: 'Ochre Accent Across Web UI Chrome Tests', file: 'tests/test-accent-unslop.js' },
  { name: 'Alert Styling Tab Unslop (Config Page) Tests', file: 'tests/test-alert-styling-unslop.js' },
  { name: 'Stream Goal Tab Unslop (Config Page) Tests', file: 'tests/test-goal-tab-unslop.js' },
  { name: 'Leaderboards Tab Unslop (Config Page) Tests', file: 'tests/test-leaderboards-tab-unslop.js' },
  { name: 'Cycling Tab Unslop (Config Page) Tests', file: 'tests/test-cycling-tab-unslop.js' },
  { name: 'Modals and Select Options Unslop (Config Page) Tests', file: 'tests/test-modals-unslop.js' },
  { name: 'Utility Pages Unslop (Preview, Desktop Window, TTS Studio) Tests', file: 'tests/test-utility-pages-unslop.js' },
  { name: 'Public Website Unslop Tests', file: 'tests/test-website-unslop.js' },
  { name: 'README and Website Screenshot Tests', file: 'tests/test-doc-screenshots.js' },
  { name: 'Offline Voices (Download, Voice Process, Routes) Tests', file: 'tests/test-offline-voice.js' },
  { name: 'Browser Settings Backup Tests', file: 'tests/test-settings-backup.js' },
  { name: 'Hindi Speech Conversion Tests', file: 'tests/test-hindi-speech.js' },
  { name: 'Sign Out Button Tests', file: 'tests/test-sign-out.js' },
  { name: 'Website Deploy Workflow Tests', file: 'tests/test-deploy-workflow.js' },
  { name: 'Google Pay Switched Off (Phone App) Tests', file: 'tests/test-google-pay-disabled.js' },
  { name: 'Version Sync Tests', file: 'tests/test-version-sync.js' },
  { name: 'Phones Tab and Password Card Tests', file: 'tests/test-phones-panel.js' },
  { name: 'Home Panel Unslop (Desktop Window) Tests', file: 'tests/test-home-unslop.js' },
  { name: 'Settings Tab Unslop (Desktop Window) Tests', file: 'tests/test-settings-unslop.js' },
  { name: 'Dashboard Leftovers Unslop Tests', file: 'tests/test-dashboard-leftovers-unslop.js' },
  { name: 'Sign-in Page Unslop Tests', file: 'tests/test-login-unslop.js' },
  { name: 'Single Accent Theme (theme.css) Tests', file: 'tests/test-theme-unslop.js' },
  { name: 'Saved Profiles Follow The Accent Theme Tests', file: 'tests/test-profile-accent-unslop.js' },
  { name: 'Release Packaging Manifest & Runtime Path Tests', file: 'tests/test-packaging-manifest.js' },
  { name: 'Config Schema & Multi-Generation Migration Tests', file: 'tests/test-config-schema-migration.js' },
  { name: 'Audit Findings Document Consistency Tests', file: 'tests/test-audit-docs.js' }
];

let failed = false;

for (const t of tests) {
  console.log(`▶ Running ${t.name} (${t.file})...`);
  try {
    execSync(`node "${path.join(__dirname, '..', t.file)}"`, { stdio: 'inherit' });
  } catch (err) {
    console.error(`❌ Test suite failed: ${t.name}`);
    failed = true;
    break;
  }
}

if (failed) {
  console.error('\n💥 TEST RUN FAILED!');
  process.exit(1);
} else {
  console.log('\n========================================');
  console.log('🎉 ALL STREAMPE TEST SUITES PASSED CLEANLY!');
  console.log('========================================\n');
}
