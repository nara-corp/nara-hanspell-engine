// 법령 원문 오탐 분석: node test/corpus-fp.js [dev|holdout] [--top 60]
// dev(개발용)는 오탐 원인을 보고 고치는 데 쓰고, holdout(검증용)은 수치만 봅니다.
import { createEngine } from '../src/index.js';
import { corpusFalseAlarms } from './corpus.js';

const which = process.argv[2] === 'holdout' ? 'holdout' : 'dev';
const ti = process.argv.indexOf('--top');
const top = ti > 1 ? +process.argv[ti + 1] || 60 : 60;
const e = await createEngine();
const t = Date.now();
const r = corpusFalseAlarms(e, which);
const ms = Date.now() - t;
console.log(`${which}: ${r.chars.toLocaleString()}자, 지적 ${r.flags}건, 1만 자당 ${r.per10k.toFixed(2)}건, ${ms}ms (${Math.round(r.chars / (ms / 1000)).toLocaleString()}자/초)`);
const byRule = {};
for (const f of r.items) byRule[f.rule] = (byRule[f.rule] || 0) + 1;
console.log(Object.entries(byRule).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · '));
if (which === 'dev') {
  const byWord = {};
  for (const f of r.items) { const k = `${f.rule} | ${f.original} → ${f.suggestion}`; byWord[k] = (byWord[k] || 0) + 1; }
  console.log(Object.entries(byWord).sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, v]) => `${v}\t${k}`).join('\n'));
}
