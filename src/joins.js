// 붙여 쓰기·띄어 쓰기 보충 규칙(사전으로 확인한 경우만 지적)
//  1) 명사 + 하다/되다/시키다 를 띄어 쓴 경우: 공부 한다 → 공부한다
//  2) 한 낱말을 띄어 쓴 경우: 그 동안 → 그동안
//  3) 수 관형사 + 단위 명사를 붙여 쓴 경우: 한개 → 한 개
//  4) 앞말과 떨어진 조사(뜻이 하나뿐인 것): 다음 과 → 다음과
import { words } from './hangul.js';

const VERBAL = /^(하|한|할|함|합|해|했|하여|하였|하고|하며|하는|하지|하면|하도록|되|된|될|됨|됩|돼|됐|되어|되었|되고|되며|되는|되지|되면|되도록|시키|시킨|시킬|시켜|시켰|시키고)/;
// 뒤에 오는 하다·되다가 따로 쓰이는 일이 많은 명사(경우 해당, 이상 해야 …)
const NOT_VERBAL_NOUN = new Set(['경우', '이상', '이하', '미만', '초과', '정도', '동안', '당시', '때문', '다음', '이후', '이전', '이내', '사이', '관련', '해당', '등', '외', '중']);
const ONE_WORD = new Set(['그동안', '그때', '이때', '그날', '이날', '그해', '그간', '이번', '저번', '이곳', '그곳', '저곳', '이쪽', '그쪽', '저쪽', '이분', '그분', '저분', '이것', '그것', '저것', '이들', '그들', '저들', '이다음', '그다음', '이같이', '그같이', '이렇듯', '그렇듯']);
const NUMERAL = '한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|열한|열두|스무|몇|여러';
const UNIT = '개|명|대|장|권|번|살|마리|시간|가지|잔|벌|켤레|채|그루|송이|곳|군데|달|주일|분|초|척|통|부|매|건|회|차례|병|봉지|상자|자루';
const NUM_UNIT = new RegExp(`^(${NUMERAL})(${UNIT})(.*)$`);
// 앞말에 붙여야 하는 조사(어절 전체가 이 조사일 때)
const LONE_PARTICLE = new Set(['를', '을', '에', '에는', '에도', '에만', '으로', '으로는', '으로도', '과', '과의', '에게', '에서', '에서는', '까지', '부터', '마저', '조차', '처럼']);

export function joinIssues(line, { spell, splitOk, kiwi }) {
  const ws = words(line);
  const out = [];
  const nounEnd = (w) => {
    const toks = kiwi.analyze(w).tokens;
    const last = toks[toks.length - 1];
    return !!last && /^(NNG|NNP|NNB|NR|XSN)$/.test(last.tag);
  };
  // 뒷말이 정말 하다·되다·시키다 활용형인지(해당·합격·해제 같은 명사 제외)
  const isVerbForm = (w) => {
    const t = kiwi.analyze(w).tokens[0];
    return !!t && /^(VV|VX|XSV|XSA|VA)/.test(t.tag) && /^(하|되|시키)$/.test(t.str);
  };
  let lineToks = null;
  const numeralInContext = (a, numLen) => {
    lineToks ||= kiwi.analyze(line).tokens;
    const t1 = lineToks.find((t) => t.position === a.start);
    const t2 = lineToks.find((t) => t.position === a.start + numLen);
    return !!t1 && !!t2 && /^(MM|NR)$/.test(t1.tag) && t1.length === numLen && /^(NNB|NNG)$/.test(t2.tag);
  };
  const commonNounEnd = (w) => {
    const toks = kiwi.analyze(w).tokens;
    const last = toks[toks.length - 1];
    return !!last && /^(NNG|NNP|XSN)$/.test(last.tag);
  };
  for (let k = 0; k < ws.length; k++) {
    const a = ws[k], b = ws[k + 1];
    const hangul = (w) => /^[가-힣]+$/.test(w.word);
    const adjacent = b && a.end === a.rawStart + a.raw.length && b.start === b.rawStart; // 사이에 문장부호 없음
    if (b && adjacent && hangul(a) && hangul(b)) {
      const joined = a.word + b.word;
      // 2) 한 낱말
      if (ONE_WORD.has(joined) && /^(그|이|저)$/.test(a.word)) {
        out.push({ start: a.start, end: b.end, original: line.slice(a.start, b.end), suggestions: [joined], message: `"${joined}"은(는) 한 낱말이므로 붙여 씁니다.`, category: '띄어쓰기', rule: 'one-word', level: 'error' });
        k++; continue;
      }
      // 1) 명사 + 하다/되다
      if (VERBAL.test(b.word) && a.word.length >= 2 && !NOT_VERBAL_NOUN.has(a.word) && isVerbForm(b.word) && spell(a.word) && commonNounEnd(a.word) && (spell(joined) || splitOk(joined))) {
        out.push({ start: a.start, end: b.end, original: line.slice(a.start, b.end), suggestions: [joined], message: '명사에 붙은 "하다·되다·시키다"는 붙여 씁니다.', category: '띄어쓰기', rule: 'noun-verb-join', level: 'error' });
        k++; continue;
      }
      // 4) 떨어진 조사
      if (LONE_PARTICLE.has(b.word) && a.word.length >= 2 && nounEnd(a.word) && (spell(joined) || splitOk(joined))) {
        out.push({ start: a.start, end: b.end, original: line.slice(a.start, b.end), suggestions: [joined], message: '조사는 앞말에 붙여 씁니다.', category: '띄어쓰기', rule: 'particle-space', level: 'error' });
        k++; continue;
      }
    }
    // 3) 수 + 단위: 문장 안에서 Kiwi가 "수 관형사/수사 + 단위"로 읽을 때만(한대=寒帶, 세대=世代 같은 낱말 제외)
    if (hangul(a)) {
      const m = a.word.match(NUM_UNIT);
      if (m && numeralInContext(a, m[1].length)) {
        const fixed = `${m[1]} ${m[2]}${m[3]}`;
        out.push({ start: a.start, end: a.end, original: a.word, suggestions: [fixed], message: '수를 나타내는 말과 단위는 띄어 씁니다(한 개, 두 시간).', category: '띄어쓰기', rule: 'num-unit', level: 'error' });
      }
    }
  }
  return out;
}
