// 정확도 평가: node test/evaluate.js [--verbose]
// 잡아낸 비율(재현율)과 맞게 지적한 비율(정밀도), 틀린 곳 없는 문장에서의 오탐을 보고합니다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const verbose = process.argv.includes('--verbose');
const file = process.argv.find((a) => a.endsWith('.tsv')) || path.join(here, 'cases.tsv');
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
const engine = await createEngine();
console.log(`엔진 준비: ${engine.info().loadMs}ms`);

let expectedN = 0, found = 0, fixedRight = 0, reported = 0, correctReports = 0, cleanSentences = 0, cleanWithFalse = 0;
const misses = [], falses = [];
const t0 = Date.now();
for (const line of lines) {
  const [text, exp = ''] = line.split('\t');
  const pairs = exp.split('|').filter((p) => p.includes('→')).map((p) => { const [a, b] = p.split('→'); return { wrong: a, right: b }; });
  const { errors } = engine.check(text);
  reported += errors.length;
  const used = new Set();
  for (const p of pairs) {
    expectedN++;
    const at = text.indexOf(p.wrong);
    const hit = errors.findIndex((e, i) => !used.has(i) && at >= 0 && e.start < at + p.wrong.length && at < e.end);
    if (hit >= 0) {
      used.add(hit);
      found++;
      const e = errors[hit];
      const fixedText = text.slice(0, e.start) + (e.suggestions[0] ?? e.original) + text.slice(e.end);
      const want = text.slice(0, at) + p.right + text.slice(at + p.wrong.length);
      if (fixedText === want || (e.suggestions || []).some((s) => text.slice(0, e.start) + s + text.slice(e.end) === want)) fixedRight++;
      else if (verbose) console.log(`  △ 고침 다름: ${text}\n      기대 ${p.wrong}→${p.right} / 엔진 ${e.original}→${e.suggestions.join(',')}`);
    } else misses.push(`${text}  [${p.wrong}→${p.right}]`);
  }
  correctReports += used.size;
  errors.forEach((e, i) => { if (!used.has(i)) falses.push(`${text}  [${e.original}→${(e.suggestions || []).join(',')}] ${e.rule}`); });
  if (!pairs.length) { cleanSentences++; if (errors.length) cleanWithFalse++; }
}
const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : '-');
console.log(`\n문장 ${lines.length}개 · 검사 ${Date.now() - t0}ms`);
console.log(`잡아낸 오류(재현율)  ${found}/${expectedN}  ${pct(found, expectedN)}`);
console.log(`올바른 고침 제안     ${fixedRight}/${found}  ${pct(fixedRight, found)}`);
console.log(`맞게 지적한 비율(정밀도) ${correctReports}/${reported}  ${pct(correctReports, reported)}`);
console.log(`틀린 곳 없는 문장 중 오탐이 난 문장  ${cleanWithFalse}/${cleanSentences}`);
if (misses.length) console.log(`\n놓친 오류 ${misses.length}건\n  ${misses.join('\n  ')}`);
if (falses.length) console.log(`\n잘못 지적 ${falses.length}건\n  ${falses.join('\n  ')}`);
