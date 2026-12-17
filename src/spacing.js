// 띄어쓰기 검사: Kiwi 띄어쓰기 교정 결과와 원문을 비교
// 명사+명사(전문 용어 붙여 쓰기 허용), 숫자+단위는 붙여 써도 되므로 지적하지 않습니다.
import { words } from './hangul.js';

const NOUNISH = /^(NNG|NNP|NNB|NR|NP|SN|XPN|XSN|SL|SH)$/;
const NOUN_RIGHT = /^(NNG|NNP|NNB|NR|XSN|SN)$/;

/** 원문 line에서 Kiwi가 빈칸을 넣은 위치(원문 기준 인덱스) */
function insertionPoints(line, spaced) {
  const out = [];
  let i = 0, j = 0;
  while (i < line.length && j < spaced.length) {
    if (line[i] === spaced[j]) { i++; j++; continue; }
    if (spaced[j] === ' ') { out.push(i); j++; continue; }
    if (/\s/.test(line[i])) { i++; continue; }
    return null; // 글자가 달라짐 → 비교 포기
  }
  return out;
}

// 띄어쓰기를 지적하는 자리: 조사·어미·관형사·접속 부사·감탄사 뒤에 다른 말이 붙은 경우만(기분이좋다, 아버지가방에, 그사람)
const LEFT_OK = /^(J|E|MM$|MAJ$|IC$)/;
const RIGHT_BAD = /^(J|E|XS|VCP)/;

export function spacingIssues(kiwi, line, { analyzeCache, userWords, isWord }) {
  if (!/[가-힣]{2}/.test(line)) return [];
  let spaced;
  try { spaced = kiwi.space(line, false); } catch { return []; }
  const pts = insertionPoints(line, spaced);
  if (!pts || !pts.length) return [];
  const issues = [];
  for (const w of words(line)) {
    const inside = pts.filter((p) => p > w.start && p < w.end).map((p) => p - w.start);
    if (!inside.length) continue;
    const word = w.word;
    if (/[0-9A-Za-z]/.test(word) || userWords.has(word) || !/^[가-힣]+$/.test(word)) continue;
    if (isWord && isWord(word)) continue; // 한 낱말로 사전에 있음(그동안, 위탁받은 …)
    let toks = analyzeCache.get(word);
    if (!toks) {
      toks = kiwi.analyze(word).tokens.map((t) => ({ start: t.position, end: t.position + t.length, tag: t.tag, str: t.str }));
      analyzeCache.set(word, toks);
      if (analyzeCache.size > 50000) analyzeCache.delete(analyzeCache.keys().next().value);
    }
    const keep = inside.filter((p) => {
      const left = toks.filter((t) => t.end <= p).pop();
      const right = toks.find((t) => t.start >= p);
      if (!left || !right) return false; // 형태소 하나 안쪽은 건드리지 않음
      if (!LEFT_OK.test(left.tag) || RIGHT_BAD.test(right.tag)) return false;
      if (NOUNISH.test(left.tag) && NOUN_RIGHT.test(right.tag)) return false; // 결격사유, 3년
      return true;
    });
    if (!keep.length) continue;
    let fixed = '';
    let last = 0;
    for (const p of keep) { fixed += `${word.slice(last, p)} `; last = p; }
    fixed += word.slice(last);
    issues.push({ start: w.start, end: w.end, original: word, suggestions: [fixed], message: '띄어 써야 합니다.', category: '띄어쓰기', rule: 'spacing', level: 'error' });
  }
  return issues;
}
