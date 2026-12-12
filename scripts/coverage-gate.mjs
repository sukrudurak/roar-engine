// Fails when test coverage drops below the floor in coverage-thresholds.json (overall and for each critical file).
// Run after `npm run coverage`. Raise the numbers in coverage-thresholds.json when coverage goes up; never lower
// them to make a change pass.
import { readFileSync } from 'node:fs';

const floor = JSON.parse(readFileSync(new URL('../coverage-thresholds.json', import.meta.url), 'utf8'));
const got = JSON.parse(readFileSync(new URL('../coverage/coverage-summary.json', import.meta.url), 'utf8'));
const metrics = ['lines', 'branches', 'functions'];
const problems = [];
for (const m of metrics) if (got.total[m].pct < floor.total[m]) problems.push(`all code: ${m} ${got.total[m].pct}% < ${floor.total[m]}%`);
for (const [file, want] of Object.entries(floor.files)) {
  const key = Object.keys(got).find((k) => k.replaceAll('\\', '/').endsWith(`/${file}`));
  if (!key) { problems.push(`${file}: not in the coverage report (renamed or no longer tested?)`); continue; }
  for (const m of metrics) if (got[key][m].pct < want[m]) problems.push(`${file}: ${m} ${got[key][m].pct}% < ${want[m]}%`);
}
console.log(`Coverage: lines ${got.total.lines.pct}%, branches ${got.total.branches.pct}%, functions ${got.total.functions.pct}% (${Object.keys(floor.files).length} critical files checked).`);
if (problems.length) { console.log('Coverage went down:'); for (const p of problems) console.log(`  ${p}`); process.exit(1); }
console.log('No coverage went below its floor.');
