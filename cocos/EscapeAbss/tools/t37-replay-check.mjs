import fs from 'node:fs';
import path from 'node:path';

const fileA = process.argv[2];
const fileB = process.argv[3];
const outFile = process.argv[4] || path.join(path.dirname(fileA), 't37-replay.json');
if (!fileA || !fileB) {
  console.error('用法：node t37-replay-check.mjs <a-summary.json> <b-summary.json> [out.json]');
  process.exit(2);
}

const a = JSON.parse(fs.readFileSync(fileA, 'utf8'));
const b = JSON.parse(fs.readFileSync(fileB, 'utf8'));
const bySeedA = new Map(a.runs.map((run) => [run.seed, run]));
const bySeedB = new Map(b.runs.map((run) => [run.seed, run]));
const fields = [
  'result', 'nodes', 'battles', 'battleDetails', 'turns', 'hp', 'maxHp', 'coin',
  'commits', 'expectedSaves', 'savePointsReached', 'conflicts', 'saveQueue',
  'settlementClear', 'settlementBoards', 'error',
];

const seeds = [...bySeedA.keys()].sort((x, y) => x - y);
const mismatches = [];
for (const seed of seeds) {
  const left = bySeedA.get(seed);
  const right = bySeedB.get(seed);
  if (!right) {
    mismatches.push({ seed, field: 'missing', a: left, b: null });
    continue;
  }
  for (const field of fields) {
    const av = JSON.stringify(left[field]);
    const bv = JSON.stringify(right[field]);
    if (av !== bv) mismatches.push({ seed, field, a: left[field], b: right[field] });
  }
}

const report = {
  checkedSeeds: seeds.length,
  passed: mismatches.length === 0,
  mismatchedFields: mismatches.length,
  seeds,
  mismatches,
};
fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(`[T37-replay] ${report.passed ? 'PASS' : 'FAIL'} seeds=${report.checkedSeeds} mismatches=${report.mismatchedFields} out=${outFile}`);
if (!report.passed) {
  for (const item of mismatches.slice(0, 10)) console.log(`  seed=${item.seed} ${item.field}`);
}
process.exit(report.passed ? 0 : 1);
