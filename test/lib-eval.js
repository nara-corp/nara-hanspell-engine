// 평가 공통 로직: 평가 묶음 읽기, 채점
import fs from 'node:fs';

/** tsv 읽기. 3열(범주·문장·기대)이면 범주 사용, 2열이면 범주 '전체' */
export function loadSet(file) {
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/)
    .filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => {
      const c = l.split('\t');
      const three = c.length >= 3 && /^\d\d /.test(c[0]);
      const [cat, text, exp] = three ? c : ['전체', c[0], c[1] || ''];
      const pairs = (exp || '').split('|').filter((p) => p.includes('→')).map((p) => { const [wrong, right] = p.split('→'); return { wrong, right }; });
      return { cat, text, pairs };
    });
}

function blank() { return { expected: 0, found: 0, fixedFirst: 0, fixedAny: 0, reported: 0, correctReports: 0, falseReports: 0, sentences: 0, cleanSentences: 0, cleanWithFalse: 0 }; }

/** 엔진으로 채점. 반환: { total, byCat, items, ms } */
export function score(engine, rows) {
  const total = blank();
  const byCat = {};
  const items = [];
  const t0 = process.hrtime.bigint();
  for (const r of rows) {
    const c = (byCat[r.cat] ||= blank());
    const { errors } = engine.check(r.text);
    const used = new Set();
    const res = [];
    for (const p of r.pairs) {
      const at = r.text.indexOf(p.wrong);
      const hit = errors.findIndex((e, i) => !used.has(i) && at >= 0 && e.start < at + p.wrong.length && at < e.end);
      let status = 'miss', engineSaid = null;
      if (hit >= 0) {
        used.add(hit);
        const e = errors[hit];
        const want = r.text.slice(0, at) + p.right + r.text.slice(at + p.wrong.length);
        const apply = (s) => r.text.slice(0, e.start) + s + r.text.slice(e.end);
        const sugs = e.suggestions || [];
        status = sugs[0] != null && apply(sugs[0]) === want ? 'fixed' : sugs.some((s) => apply(s) === want) ? 'fixedAlt' : 'found';
        engineSaid = `${e.original}→${sugs.join(',')}`;
      }
      res.push({ ...p, status, engine: engineSaid });
    }
    const falses = errors.filter((_, i) => !used.has(i)).map((e) => `${e.original}→${(e.suggestions || []).join(',')}`);
    for (const x of [total, c]) {
      x.sentences++;
      x.expected += r.pairs.length;
      x.found += res.filter((z) => z.status !== 'miss').length;
      x.fixedFirst += res.filter((z) => z.status === 'fixed').length;
      x.fixedAny += res.filter((z) => z.status === 'fixed' || z.status === 'fixedAlt').length;
      x.reported += errors.length;
      x.correctReports += used.size;
      x.falseReports += falses.length;
      if (!r.pairs.length) { x.cleanSentences++; if (errors.length) x.cleanWithFalse++; }
    }
    items.push({ cat: r.cat, text: r.text, results: res, falses });
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const fin = (x) => ({ ...x, recall: x.expected ? x.found / x.expected : null, firstCorrect: x.expected ? x.fixedFirst / x.expected : null, precision: x.reported ? x.correctReports / x.reported : 1 });
  return { total: fin(total), byCat: Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, fin(v)])), items, ms };
}

export const pct = (v) => (v == null ? '-' : `${(v * 100).toFixed(1)}%`);
