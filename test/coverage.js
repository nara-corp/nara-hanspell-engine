// 범주별 범위 측정: node test/coverage.js [--verbose] [--json 결과.json]
// test/coverage.tsv(범주·문장·기대 교정)를 검사해 범주별로 잡아낸 비율, 고침이 맞은 비율, 오탐을 보고합니다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const verbose = process.argv.includes('--verbose');
const ji = process.argv.indexOf('--json');
const jsonOut = ji > 1 ? process.argv[ji + 1] : null;
const rows = fs.readFileSync(path.join(here, 'coverage.tsv'), 'utf8').split(/\r?\n/)
  .filter((l) => l && !l.startsWith('#')).map((l) => { const [cat, text, exp = ''] = l.split('\t'); return { cat, text, exp }; });
const engine = await createEngine();

const cats = new Map();
const detail = [];
for (const r of rows) {
  const c = cats.get(r.cat) || { n: 0, found: 0, fixed: 0, falses: 0, sentences: 0 };
  c.sentences++;
  const pairs = r.exp.split('|').filter((p) => p.includes('→')).map((p) => { const [a, b] = p.split('→'); return { wrong: a, right: b }; });
  const { errors } = engine.check(r.text);
  const used = new Set();
  const results = [];
  for (const p of pairs) {
    c.n++;
    const at = r.text.indexOf(p.wrong);
    const hit = errors.findIndex((e, i) => !used.has(i) && at >= 0 && e.start < at + p.wrong.length && at < e.end);
    let status = 'miss';
    if (hit >= 0) {
      used.add(hit);
      c.found++;
      const e = errors[hit];
      const want = r.text.slice(0, at) + p.right + r.text.slice(at + p.wrong.length);
      const ok = (e.suggestions || []).slice(0, 1).some((s) => r.text.slice(0, e.start) + s + r.text.slice(e.end) === want);
      if (ok) c.fixed++;
      status = ok ? 'fixed' : 'found';
      results.push({ ...p, status, engine: `${e.original}→${(e.suggestions || []).join(',')}` });
    } else results.push({ ...p, status });
  }
  const falses = errors.filter((_, i) => !used.has(i));
  c.falses += falses.length;
  cats.set(r.cat, c);
  detail.push({ cat: r.cat, text: r.text, results, falses: falses.map((e) => `${e.original}→${(e.suggestions || []).join(',')}`) });
  if (verbose) {
    for (const x of results) if (x.status !== 'fixed') console.log(`  [${r.cat}] ${x.status === 'miss' ? '놓침' : '고침 다름'}: ${r.text}  (${x.wrong}→${x.right}${x.engine ? ` / 엔진 ${x.engine}` : ''})`);
    for (const f of falses) console.log(`  [${r.cat}] 오탐: ${r.text}  (${f.original}→${(f.suggestions || []).join(',')})`);
  }
}

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');
console.log('\n범주                         오류  잡음   고침맞음  오탐');
let T = { n: 0, found: 0, fixed: 0, falses: 0 };
for (const [cat, c] of [...cats].sort()) {
  console.log(`${cat.padEnd(24)} ${String(c.n).padStart(4)}  ${pct(c.found, c.n).padStart(4)}  ${pct(c.fixed, c.n).padStart(6)}   ${c.falses}`);
  for (const k of Object.keys(T)) T[k] += c[k];
}
console.log(`${'합계'.padEnd(24)} ${String(T.n).padStart(4)}  ${pct(T.found, T.n).padStart(4)}  ${pct(T.fixed, T.n).padStart(6)}   ${T.falses}`);
if (jsonOut && jsonOut.endsWith('.json')) fs.writeFileSync(jsonOut, JSON.stringify({ measuredAt: new Date().toISOString(), categories: Object.fromEntries(cats), detail }, null, 2));
