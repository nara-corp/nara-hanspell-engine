// nara-hanspell-engine — 폐쇄망용 한국어 맞춤법·띄어쓰기 검사 엔진
//   const engine = await createEngine();
//   const { errors } = engine.check('할수있다 몇일 됬다');
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadKiwi, loadHunspell } from './analyzers.js';
import { WordChecker } from './words.js';
import { spacingIssues } from './spacing.js';
import { runRules, compileReplaceDict } from './rules.js';
import { words as splitWords } from './hangul.js';

export const VERSION = '0.1.0';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readLines(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

export function loadDictionaries(dictDir) {
  const userWords = readLines(path.join(dictDir, 'user-words.txt')).map((l) => {
    const [word, tag] = l.split(/\s+/);
    return { word, tag: tag || 'NNG' };
  });
  const ignoreWords = readLines(path.join(dictDir, 'ignore.txt'));
  const replace = readLines(path.join(dictDir, 'replace.tsv')).map((l) => {
    const [w, right, message, category] = l.split('\t');
    if (right == null) return null;
    const anywhere = w.startsWith('*');
    return { wrong: anywhere ? w.slice(1) : w, right, message, category, anywhere };
  }).filter(Boolean);
  return { userWords, ignoreWords, replace };
}

// 우선순위: 사전(0) > 문맥 규칙(1) > 낱말 사전(2) > 띄어쓰기(3)
function mergeByPriority(lists) {
  const all = [];
  lists.forEach((list, prio) => list.forEach((e) => all.push({ ...e, prio })));
  all.sort((a, b) => a.prio - b.prio || a.start - b.start);
  const taken = [];
  const out = [];
  for (const e of all) {
    if (taken.some(([s, t]) => e.start < t && s < e.end)) continue;
    taken.push([e.start, e.end]);
    const { prio, ...rest } = e;
    out.push(rest);
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * @param {object} [opts]
 *  - modelDir: Kiwi 모델 폴더(기본 models/kiwi)
 *  - dictDir: 사전 폴더(기본 dict)
 *  - maxDistance: 사전 제안으로 인정할 자모 거리(기본 2)
 */
export async function createEngine(opts = {}) {
  const modelDir = opts.modelDir || path.join(ROOT, 'models', 'kiwi');
  const dictDir = opts.dictDir || path.join(ROOT, 'dict');
  const t0 = Date.now();
  const dicts = loadDictionaries(dictDir);
  const [kiwi, hs] = await Promise.all([
    loadKiwi({ modelDir, userWords: dicts.userWords }),
    loadHunspell({ userWords: dicts.userWords }),
  ]);
  const wc = new WordChecker({ kiwi, hs, userWords: dicts.userWords, ignoreWords: dicts.ignoreWords, maxDistance: opts.maxDistance ?? 2 });
  const dictRule = compileReplaceDict(dicts.replace);
  const userSet = new Set(dicts.userWords.map((w) => w.word));
  const analyzeCache = new Map();
  const lineCache = new Map();
  const loadMs = Date.now() - t0;

  function checkLine(line, o) {
    const key = `${o.spacing ? 1 : 0}${o.words ? 1 : 0}${o.rules ? 1 : 0}\u0000${line}`;
    const hit = lineCache.get(key);
    if (hit) return hit;
    const dictIssues = o.rules ? dictRule(line) : [];
    const ruleIssues = o.rules ? runRules(line) : [];
    const wordIssues = [];
    if (o.words) {
      const ws = splitWords(line);
      for (let k = 0; k < ws.length; k++) {
        const w = ws[k];
        // 앞말과 떨어진 조사: "가신다 처럼" → "가신다처럼"
        const prevW = ws[k - 1];
        if (prevW && w.rawStart === w.start && prevW.end === prevW.rawStart + prevW.raw.length && wc.isParticleOnly(w.word)) {
          wordIssues.push({ start: prevW.start, end: w.end, original: line.slice(prevW.start, w.end), suggestions: [prevW.word + w.word], message: '조사는 앞말에 붙여 씁니다.', category: '띄어쓰기', rule: 'particle-space', level: 'error' });
          continue;
        }
        // 「…」, (…) 뒤의 조사는 따로 보지 않고 낱말 안의 한글 덩어리만 검사
        const re = /[가-힣]+/g;
        let m;
        while ((m = re.exec(w.word))) {
          const prev = w.word[m.index - 1];
          if (prev && /[」』)”’"'\]]/.test(prev)) continue;
          if (prev && /[0-9A-Za-z]/.test(prev)) continue;
          if (/[0-9A-Za-z]/.test(w.word[m.index + m[0].length] || '')) continue;
          const r = wc.check(m[0]);
          if (r) wordIssues.push({ start: w.start + m.index, end: w.start + m.index + m[0].length, original: m[0], suggestions: r.suggestions, message: r.message, category: r.reason === 'spacing' ? '띄어쓰기' : '맞춤법', rule: `word:${r.reason}`, level: r.level });
        }
      }
    }
    const spaceIssues = o.spacing ? spacingIssues(kiwi, line, { analyzeCache, userWords: userSet }) : [];
    const merged = mergeByPriority([dictIssues, ruleIssues, wordIssues, spaceIssues]);
    if (lineCache.size > 20000) lineCache.delete(lineCache.keys().next().value);
    lineCache.set(key, merged);
    return merged;
  }

  return {
    version: VERSION,
    /**
     * @param {string} text
     * @param {{spacing?:boolean, words?:boolean, rules?:boolean}} [options]
     * @returns {{errors: Array<{start,end,original,suggestions,message,category,rule,level}>, took:number}}
     */
    check(text, options = {}) {
      const o = { spacing: true, words: true, rules: true, ...options };
      const t = Date.now();
      const src = String(text ?? '');
      const errors = [];
      let off = 0;
      for (const line of src.split('\n')) {
        if (line.trim()) for (const e of checkLine(line, o)) errors.push({ ...e, start: e.start + off, end: e.end + off });
        off += line.length + 1;
      }
      return { errors, took: Date.now() - t };
    },
    info() {
      return { version: VERSION, loadMs, userWords: dicts.userWords.length, replaceEntries: dicts.replace.length, kiwi: 'kiwi-nlp 0.26.0', hunspell: 'hunspell-dict-ko 0.6.1' };
    },
    clearCache() { lineCache.clear(); analyzeCache.clear(); wc.cache.clear(); },
  };
}
