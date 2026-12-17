// 한글(HWP) 맞춤법 검사와 비교
//  1) node test/compare-hwp.js prepare
//     → test/hwp/검사문장.txt (한글에서 열어 빨간 밑줄 확인), test/hwp/한글결과.tsv (기록표)
//  2) 한글결과.tsv의 "한글지적" 칸에 O(밑줄 있음)/X(없음), "한글고침" 칸에 한글의 첫 번째 대치어를 적음
//     맞는 문장(99 범주)은 한글이 밑줄을 그은 낱말을 "한글오탐" 칸에 적음
//  3) node test/compare-hwp.js report   → 범주별 비교표 출력(엔진 결과는 coverage.js로 새로 측정)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, 'hwp');
const rows = fs.readFileSync(path.join(here, 'coverage.tsv'), 'utf8').split(/\r?\n/)
  .filter((l) => l && !l.startsWith('#')).map((l, i) => { const [cat, text, exp = ''] = l.split('\t'); return { no: i + 1, cat, text, exp }; });
const mode = process.argv[2];

if (mode === 'prepare') {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '검사문장.txt'), `﻿${rows.map((r) => `${r.no}. ${r.text}`).join('\r\n')}\r\n`);
  const head = '번호\t범주\t문장\t기대교정\t한글지적(O/X)\t한글고침\t한글오탐';
  fs.writeFileSync(path.join(dir, '한글결과.tsv'), `﻿${[head, ...rows.map((r) => [r.no, r.cat, r.text, r.exp, '', '', ''].join('\t'))].join('\r\n')}\r\n`);
  console.log(`만들었습니다:\n  ${path.join(dir, '검사문장.txt')}\n  ${path.join(dir, '한글결과.tsv')}`);
  process.exit(0);
}

if (mode === 'report') {
  const { createEngine } = await import('../src/index.js');
  const engine = await createEngine();
  const hwp = fs.readFileSync(path.join(dir, '한글결과.tsv'), 'utf8').replace(/^﻿/, '').split(/\r?\n/).slice(1).filter(Boolean)
    .map((l) => { const c = l.split('\t'); return { no: +c[0], hit: (c[4] || '').trim().toUpperCase(), fix: (c[5] || '').trim(), falses: (c[6] || '').trim() }; });
  const byNo = new Map(hwp.map((h) => [h.no, h]));
  const cats = new Map();
  let missingRecords = 0;
  for (const r of rows) {
    const c = cats.get(r.cat) || { n: 0, eng: 0, engFix: 0, hwp: 0, hwpFix: 0, engFalse: 0, hwpFalse: 0 };
    const h = byNo.get(r.no) || {};
    const pairs = r.exp.split('|').filter((p) => p.includes('→')).map((p) => { const [a, b] = p.split('→'); return { wrong: a, right: b }; });
    const errs = engine.check(r.text).errors;
    if (!pairs.length) {
      c.engFalse += errs.length;
      c.hwpFalse += h.falses ? h.falses.split(/[,\s]+/).filter(Boolean).length : 0;
    }
    for (const p of pairs) {
      c.n++;
      const at = r.text.indexOf(p.wrong);
      const e = errs.find((x) => x.start < at + p.wrong.length && at < x.end);
      if (e) {
        c.eng++;
        const want = r.text.slice(0, at) + p.right + r.text.slice(at + p.wrong.length);
        if (e.suggestions?.[0] != null && r.text.slice(0, e.start) + e.suggestions[0] + r.text.slice(e.end) === want) c.engFix++;
      }
      if (!h.hit) missingRecords++;
      if (h.hit === 'O') { c.hwp++; if (h.fix && (h.fix === p.right || h.fix.replace(/\s/g, '') === p.right.replace(/\s/g, '') && h.fix === p.right)) c.hwpFix++; }
    }
    cats.set(r.cat, c);
  }
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');
  console.log('범주                        오류   엔진 잡음/고침     한글 잡음/고침    오탐(엔진/한글)');
  const T = { n: 0, eng: 0, engFix: 0, hwp: 0, hwpFix: 0, engFalse: 0, hwpFalse: 0 };
  for (const [cat, c] of [...cats].sort()) {
    console.log(`${cat.padEnd(24)} ${String(c.n).padStart(4)}   ${pct(c.eng, c.n).padStart(5)} / ${pct(c.engFix, c.n).padStart(4)}     ${pct(c.hwp, c.n).padStart(5)} / ${pct(c.hwpFix, c.n).padStart(4)}     ${c.engFalse} / ${c.hwpFalse}`);
    for (const k of Object.keys(T)) T[k] += c[k];
  }
  console.log(`${'합계'.padEnd(24)} ${String(T.n).padStart(4)}   ${pct(T.eng, T.n).padStart(5)} / ${pct(T.engFix, T.n).padStart(4)}     ${pct(T.hwp, T.n).padStart(5)} / ${pct(T.hwpFix, T.n).padStart(4)}     ${T.engFalse} / ${T.hwpFalse}`);
  if (missingRecords) console.log(`\n※ 한글 결과가 적히지 않은 항목이 ${missingRecords}개 있습니다(한글 쪽 수치가 낮게 나옵니다).`);
  process.exit(0);
}

console.log('사용법: node test/compare-hwp.js prepare | report');
