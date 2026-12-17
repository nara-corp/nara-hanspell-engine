// nara-hanspell-engine — 폐쇄망용 한국어 맞춤법·띄어쓰기 검사 엔진
//   const engine = await createEngine();
//   const { errors } = engine.check('할수있다 몇일 됬다');
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadKiwi, loadHunspell } from './analyzers.js';
import { WordChecker } from './words.js';
import { spacingIssues } from './spacing.js';
import { ContextChecker } from './context.js';
import { joinIssues } from './joins.js';
import { jamoDistance } from './hangul.js';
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
  // 관리 화면에서 등록하는 검사 제외 낱말(낱말<TAB>종류<TAB>메모<TAB>등록일)
  for (const l of readLines(path.join(dictDir, 'custom-words.tsv'))) {
    const word = l.split('	')[0].trim();
    if (word) userWords.push({ word, tag: 'NNG', custom: true });
  }
  const ignoreWords = readLines(path.join(dictDir, 'ignore.txt'));
  const tsv = (file, defCat, defMsg) => readLines(path.join(dictDir, file)).map((l) => {
    const [w, right, message, category] = l.split('\t');
    if (right == null || !w || w === right) return null;
    const anywhere = w.startsWith('*');
    const wrong = anywhere ? w.slice(1) : w;
    return { wrong, right, message: message || (defMsg ? defMsg(wrong, right) : undefined), category: category || defCat, anywhere };
  }).filter(Boolean);
  // 우선순위: 기관 사전(replace) > 표준어 > 외래어
  const replace = [
    ...tsv('replace.tsv', '맞춤법'),
    ...tsv('standard.tsv', '맞춤법'),
    ...tsv('loanwords.tsv', '외래어 표기', (a, b) => `외래어 표기법에 따라 "${b}"(으)로 적습니다.`),
  ];
  const saisiot = readLines(path.join(dictDir, 'saisiot.txt')).map((l) => l.split('+')).filter((p) => p.length === 2 && p[0] && p[1]);
  // 법령 원문에서 뽑은 검증된 어휘(dict/lexicon/*-eojeol.txt, *-nouns.txt)와 기관이 넣은 어휘
  const lexDir = path.join(dictDir, 'lexicon');
  const lexEojeol = new Set(), lexNouns = new Set();
  if (fs.existsSync(lexDir)) {
    for (const f of fs.readdirSync(lexDir)) {
      const target = /eojeol/.test(f) ? lexEojeol : /noun/.test(f) ? lexNouns : null;
      if (target && f.endsWith('.txt')) for (const w of readLines(path.join(lexDir, f))) target.add(w);
    }
  }
  return { userWords, ignoreWords, replace, saisiot, lexEojeol, lexNouns };
}

/** 사이시옷 목록 → 틀린 꼴/바른 꼴 사전(ㅅ 빠진 꼴이 사전에 있는 다른 낱말이면 제외) */
function saisiotEntries(pairs, isWord) {
  const out = [];
  for (const [a, b] of pairs) {
    const last = a[a.length - 1];
    const code = last.charCodeAt(0) - 0xac00;
    if (code < 0 || code > 11171 || code % 28 !== 0) continue; // 앞말 끝에 받침이 없어야 함
    const withS = a.slice(0, -1) + String.fromCharCode(last.charCodeAt(0) + 19); // ㅅ 받침(19)
    const wrong = a + b, right = withS + b;
    if (isWord(wrong)) continue;
    out.push({ wrong, right, message: `사이시옷을 넣어 "${right}"(으)로 적습니다(한글 맞춤법 제30항).`, category: '사이시옷', anywhere: false });
  }
  return out;
}

// 우선순위: 사전(0) > 문맥 규칙(1) > 헷갈리는 말(2) > 낱말 사전(3) > 띄어쓰기(4)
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
  const wc = new WordChecker({ kiwi, hs, userWords: dicts.userWords, ignoreWords: dicts.ignoreWords, maxDistance: opts.maxDistance ?? 2, lexEojeol: dicts.lexEojeol, lexNouns: dicts.lexNouns });
  // ㅅ이 빠진 꼴이 실제로 다른 낱말인 경우만 제외(회수=回收, 귀속=歸屬). Hunspell은 합성 규칙으로 틀린 꼴도 받아들이므로 기준으로 쓰지 않음
  const SAISIOT_REAL = new Set(['회수', '귀속', '이몸', '차잔', '해빛', '배길', '코등', ...dicts.userWords.map((w) => w.word)]);
  const saisiot = saisiotEntries(dicts.saisiot, (w) => SAISIOT_REAL.has(w));
  const dictRule = compileReplaceDict([...dicts.replace, ...saisiot]);
  const userSet = new Set([...dicts.userWords.map((w) => w.word), ...dicts.lexEojeol]);
  const ctx = new ContextChecker(kiwi, { threshold: opts.contextThreshold ?? 1.5 });
  const analyzeCache = new Map();
  const lineCache = new Map();
  const addedToHs = new Set(); // 실행 중 Hunspell에 추가한 낱말(삭제 때 기본 사전 낱말을 지우지 않도록)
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
        if (prevW && w.rawStart === w.start && prevW.end === prevW.rawStart + prevW.raw.length && wc.isDetachedParticle(prevW.word, w.word)) {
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
    const ctxIssues = o.context !== false && o.rules ? ctx.confusions(line) : [];
    const joinList = o.spacing ? joinIssues(line, { spell: (w) => wc.spell(w), splitOk: (w) => wc.check(w) === null, kiwi }) : [];
    for (let i = 0; i < wordIssues.length; i++) if (wordIssues[i].rule === 'word:dictionary') wordIssues[i] = ctx.rerank(line, wordIssues[i], jamoDistance);
    // Kiwi 띄어쓰기 분석은 비용이 크므로, 사전에 없는 4글자 이상 어절이 있는 줄만 분석
    const needsSpacing = o.spacing && splitWords(line).some((w) => /^[가-힣]{4,}$/.test(w.word) && !wc.spell(w.word));
    const spaceIssues = needsSpacing ? spacingIssues(kiwi, line, { analyzeCache, userWords: userSet, isWord: (w) => wc.spell(w) }) : [];
    const merged = mergeByPriority([dictIssues, ruleIssues, joinList, ctxIssues, wordIssues, spaceIssues]);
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
      // 처음 보는 낱말이 많아도 응답이 늦어지지 않도록 느린 제안 찾기에 시간 예산을 둠(넘으면 다음 요청 때 이어서 검사)
      wc.deadline = t + (o.budgetMs ?? opts.budgetMs ?? 2000);
      wc.thorough = !!(o.thorough ?? opts.thorough); // 정밀 모드: 느린 Hunspell 제안까지 모두 사용
      wc.skipped = 0;
      const src = String(text ?? '');
      const errors = [];
      let off = 0;
      for (const line of src.split('\n')) {
        if (line.trim()) for (const e of checkLine(line, o)) errors.push({ ...e, start: e.start + off, end: e.end + off });
        off += line.length + 1;
      }
      wc.deadline = 0;
      return { errors, took: Date.now() - t, ...(wc.skipped ? { partial: true, skippedWords: wc.skipped } : {}) };
    },
    info() {
      return { version: VERSION, loadMs, userWords: dicts.userWords.length, replaceEntries: dicts.replace.length + saisiot.length, lexicon: dicts.lexEojeol.size + dicts.lexNouns.size, kiwi: 'kiwi-nlp 0.26.0', hunspell: 'hunspell-dict-ko 0.6.1' };
    },
    clearCache() { lineCache.clear(); analyzeCache.clear(); wc.cache.clear(); },
    /** 실행 중에 검사 제외 낱말 추가(서버 재시작 불필요) */
    addUserWord(word) {
      if (!word || wc.user.has(word)) return false;
      wc.user.add(word); userSet.add(word);
      try { if (!hs.spell(word)) { hs.addWord(word); addedToHs.add(word); } } catch { /* 사전 엔진이 거부해도 wc.user로 처리 */ }
      wc.spellCache.delete(word);
      this.clearCache();
      return true;
    },
    /** 실행 중에 검사 제외 낱말 삭제 */
    removeUserWord(word) {
      if (!wc.user.has(word)) return false;
      wc.user.delete(word);
      if (!dicts.lexEojeol.has(word)) userSet.delete(word);
      try { if (addedToHs.delete(word)) hs.removeWord(word); } catch { /* 무시 */ }
      wc.spellCache.clear();
      this.clearCache();
      return true;
    },
    /** 낱말이 엔진에서 어떻게 처리되는지 조회 */
    lookup(word) {
      const w = String(word || '').trim();
      return {
        word: w,
        userDictionary: wc.user.has(w),
        lawLexicon: dicts.lexEojeol.has(w) || dicts.lexNouns.has(w),
        baseDictionary: (() => { try { return hs.spell(w); } catch { return false; } })(),
        result: this.check(w).errors,
      };
    },
  };
}
