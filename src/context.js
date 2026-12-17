// 문맥 판단: Kiwi 언어 모델 점수로 헷갈리는 말을 가리고, 고칠 말 후보의 순서를 정합니다.
//  - 혼동어: 한쪽 말로 바꾼 문장이 원래 문장보다 확실히(기준값 이상) 자연스러우면 지적
//  - 기준값은 오탐을 줄이도록 보수적으로 잡았습니다.
import { words } from './hangul.js';

// [A, B, 설명, 위치] 위치: 'start'(어절 첫머리) | 'end'(어절 끝, 조사) | 'word'(어절 전체)
const PAIRS = [
  // 맞히다(정답·과녁) / 맞추다(서로 맞대다)
  ...[['맞추었', '맞히었'], ['맞췄', '맞혔'], ['맞추어', '맞히어'], ['맞춰', '맞혀'], ['맞춘', '맞힌'], ['맞출', '맞힐'], ['맞추고', '맞히고'], ['맞추는', '맞히는'], ['맞추기', '맞히기'], ['맞춥', '맞힙']]
    .map(([a, b]) => [a, b, '"맞히다"는 정답·과녁을 맞게 하는 것, "맞추다"는 서로 맞대어 비교하거나 맞게 하는 것입니다.', 'start']),
  // 부치다(보내다·회의에 넘기다) / 붙이다(맞닿게 하다)
  ...[['붙였', '부쳤'], ['붙여', '부쳐'], ['붙인', '부친'], ['붙일', '부칠'], ['붙이고', '부치고'], ['붙이는', '부치는'], ['붙이기', '부치기'], ['붙입', '부칩']]
    .map(([a, b]) => [a, b, '편지·물건을 보내거나 안건을 회의에 넘길 때는 "부치다", 맞닿게 할 때는 "붙이다"입니다.', 'start']),
  // 늘리다(수·양·기간) / 늘이다(길이)
  ...[['늘렸', '늘였'], ['늘려', '늘여'], ['늘린', '늘인'], ['늘릴', '늘일'], ['늘리고', '늘이고'], ['늘리는', '늘이는'], ['늘리기', '늘이기']]
    .map(([a, b]) => [a, b, '수·양·기간을 많게 할 때는 "늘리다", 길이를 길게 할 때는 "늘이다"입니다.', 'start']),
  // 가리키다(방향·대상) / 가르치다(지식)
  ...[['가르쳐', '가리켜'], ['가르쳤', '가리켰'], ['가르치', '가리키'], ['가르친', '가리킨'], ['가르칠', '가리킬']]
    .map(([a, b]) => [a, b, '방향·대상을 짚을 때는 "가리키다", 지식을 알려 줄 때는 "가르치다"입니다.', 'start']),
  // 다르다(같지 않음) / 틀리다(옳지 않음)
  ...[['틀린', '다른'], ['틀리', '다르'], ['틀려', '달라'], ['틀렸', '달랐']]
    .map(([a, b]) => [a, b, '같지 않을 때는 "다르다", 옳지 않을 때는 "틀리다"입니다.', 'start']),
  // 들르다(잠깐 머무르다) / 들리다(소리)
  ...[['들려서', '들러서'], ['들렸다가', '들렀다가'], ['들려', '들러'], ['들렸', '들렀']]
    .map(([a, b]) => [a, b, '잠깐 머무를 때는 "들르다(들러, 들렀다)", 소리가 귀에 닿을 때는 "들리다"입니다.', 'start']),
  ['결제', '결재', '서류 승인은 "결재(決裁)", 대금 지급은 "결제(決濟)"입니다.', 'start'],
  ['예기', '얘기', '"이야기"의 준말은 "얘기"입니다("예기"는 미리 기대함).', 'start'],
  ['지향', '지양', '추구할 때는 "지향(志向)", 피할 때는 "지양(止揚)"입니다.', 'start'],
  ['개발', '계발', '능력·재능을 일깨울 때는 "계발(啓發)", 기술·자원·제품은 "개발(開發)"입니다.', 'start', { threshold: 4 }],
  ['실제', '실재', '실제로 있음은 "실재(實在)", 사실의 경우는 "실제(實際)"입니다.', 'start'],
  ['곤욕', '곤혹', '곤란한 일을 당함은 "곤욕(困辱)", 어찌할 바를 모름은 "곤혹(困惑)"입니다.', 'start'],
  ['일체', '일절', '"전혀·절대로"의 뜻이면 "일절(一切)", "모든 것"의 뜻이면 "일체"입니다.', 'start'],
  ['회수', '횟수', '되풀이한 수는 "횟수", 거두어들임은 "회수(回收)"입니다.', 'start', { threshold: 2.5 }],
  ['재고', '제고', '높일 때는 "제고(提高)", 다시 생각할 때는 "재고(再考)"입니다.', 'start'],
  ['넘어', '너머', '공간의 저쪽은 "너머", 동작은 "넘어"입니다.', 'word'],
  ['가름', '갈음', '다른 것으로 바꿔 대신할 때는 "갈음", 나눌 때는 "가름"입니다.', 'start', { oneWay: true }],
  ['반듯이', '반드시', '"꼭"의 뜻이면 "반드시", 비뚤지 않으면 "반듯이"입니다.', 'word'],
  ['이따가', '있다가', '"조금 뒤에"는 "이따가", "머물다가"는 "있다가"입니다.', 'word'],
  ['띠고', '띄고', '빛깔·성질·임무를 가질 때는 "띠다", 눈에 보일 때는 "띄다"입니다.', 'start'],
  ['띤', '띈', '빛깔·성질·임무를 가질 때는 "띠다", 눈에 보일 때는 "띄다"입니다.', 'word'],
  ['채로', '체로', '상태가 이어지면 "채", 그런 척하면 "체"입니다.', 'word'],
  // 로서(자격) / 로써(수단)
  ['으로서', '으로써', '자격·신분은 "(으)로서", 수단·도구는 "(으)로써"입니다.', 'end', { threshold: 3 }],
  ['로서', '로써', '자격·신분은 "(으)로서", 수단·도구는 "(으)로써"입니다.', 'end', { threshold: 3 }],
  ['던지', '든지', '고르는 뜻이면 "-든지", 지난 일을 떠올리면 "-던지"입니다.', 'end'],
];

function variants(word) {
  const out = [];
  for (const [a, b, msg, where, opt = {}] of PAIRS) {
    for (const [x, y] of opt.oneWay ? [[a, b]] : [[a, b], [b, a]]) {
      if (where === 'word' ? word === x : where === 'start' ? word.startsWith(x) : (word.endsWith(x) && word.length > x.length)) {
        const alt = where === 'end' ? word.slice(0, -x.length) + y : y + word.slice(x.length);
        out.push({ alt, msg, threshold: opt.threshold });
      }
    }
  }
  return out;
}

export class ContextChecker {
  constructor(kiwi, { threshold = 1.5, window = 4 } = {}) {
    this.kiwi = kiwi;
    this.threshold = threshold;
    this.window = window;
    this.scoreCache = new Map();
  }

  score(s) {
    let v = this.scoreCache.get(s);
    if (v === undefined) {
      try { v = this.kiwi.analyze(s).score; } catch { v = -Infinity; }
      if (this.scoreCache.size > 100000) this.scoreCache.clear();
      this.scoreCache.set(s, v);
    }
    return v;
  }

  /** 앞뒤 몇 어절을 포함한 문맥 문자열 */
  context(ws, k, replacement) {
    const a = Math.max(0, k - this.window), b = Math.min(ws.length, k + this.window + 1);
    return ws.slice(a, b).map((w, i) => (a + i === k ? replacement : w.raw)).join(' ');
  }

  /** 헷갈리는 말 지적 */
  confusions(line) {
    const ws = words(line);
    const out = [];
    ws.forEach((w, k) => {
      if (!/^[가-힣]+$/.test(w.word)) return;
      const vs = variants(w.word);
      if (!vs.length) return;
      const base = this.score(this.context(ws, k, w.raw));
      let best = null;
      for (const v of vs) {
        const raw = w.raw.slice(0, w.start - w.rawStart) + v.alt + w.raw.slice(w.end - w.rawStart);
        const d = this.score(this.context(ws, k, raw)) - base;
        if (d >= (v.threshold ?? this.threshold) && (!best || d > best.d)) best = { ...v, d };
      }
      if (best) out.push({ start: w.start, end: w.end, original: w.word, suggestions: [best.alt], message: best.msg, category: '문맥', rule: 'context', level: 'warn', confidence: +best.d.toFixed(2) });
    });
    return out;
  }

  /** 고칠 말 후보를 문맥 점수로 다시 정렬(자모 거리가 같거나 비슷할 때만 순서가 바뀜) */
  rerank(line, issue, distance) {
    const sugs = issue.suggestions || [];
    if (sugs.length < 2) return issue;
    const ws = words(line);
    const k = ws.findIndex((w) => w.start <= issue.start && issue.end <= w.end);
    if (k < 0) return issue;
    const w = ws[k];
    const scored = sugs.map((s, i) => {
      const raw = w.raw.slice(0, issue.start - w.rawStart) + s + w.raw.slice(issue.end - w.rawStart);
      return { s, i, v: this.score(this.context(ws, k, raw)) - 1.2 * distance(issue.original, s.replace(/\s/g, '')) };
    }).sort((x, y) => y.v - x.v || x.i - y.i);
    const ordered = scored.map((x) => x.s).slice(0, 3);
    // 설명 문구도 첫 번째 제안에 맞춤
    const message = /의 잘못으로 보입니다|맞는지 확인하세요/.test(issue.message || '') ? `"${ordered[0]}"의 잘못으로 보입니다.` : issue.message;
    return { ...issue, suggestions: ordered, message };
  }
}
