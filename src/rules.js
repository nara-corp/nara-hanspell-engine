// 문맥 규칙: 사전만으로 잡기 어려운 자주 틀리는 표현
import { jongIndex, isSyllable } from './hangul.js';

const NH = '(?<![가-힣])';

/**
 * 규칙: { id, cat, re(g), test?(m, text), sug(m) → string, msg, level? }
 * 위치는 m.index 기준(group offset이 필요하면 at(m) 사용)
 */
export const RULES = [
  {
    id: 'yul-ryul', cat: '맞춤법',
    // 비율/확률: 모음·ㄴ 받침 뒤 "율", 그 밖에는 "률"
    re: /([가-힣])(율|률)(?=[이은을의에과와도로만가는]|\s|$|[,.)」’”])/g,
    test: (m) => {
      const j = jongIndex(m[1]);
      if (j < 0) return false;
      const want = j === 0 || j === 4 ? '율' : '률';
      return m[2] !== want;
    },
    sug: (m) => {
      const j = jongIndex(m[1]);
      return m[1] + (j === 0 || j === 4 ? '율' : '률');
    },
    msg: '모음이나 ㄴ 받침 뒤에서는 "율", 그 밖에는 "률"로 적습니다(예: 비율, 합격률).',
  },
  {
    id: 'ji-an', cat: '맞춤법',
    re: /([가-힣])지 안(는다|는|고|았|으면|을|게|도록|기|아서|아도)/g,
    sug: (m) => `${m[1]}지 않${m[2]}`,
    msg: '"-지 않다"는 "않"으로 씁니다("않다"는 "아니하다"의 준말).',
  },
  {
    id: 'an-verb', cat: '맞춤법',
    re: new RegExp(`${NH}않\\s(되|돼|된|될|됩|하|해|한|할|합|갈|가|간|와|오|온|먹|보|본|볼|쓰|써|줄|준|주)`, 'g'),
    sug: (m) => `안 ${m[1]}`,
    msg: '용언 앞에서 부정을 나타낼 때는 "안"(아니)을 씁니다.',
  },
  {
    id: 'double-passive', cat: '맞춤법',
    re: /(되어지|되어진|되어져|보여지|보여진|쓰여지|쓰여진|잊혀지|잊혀진|믿겨지|믿겨진|놓여지|놓여진)/g,
    sug: (m) => ({ 되어지: '되', 되어진: '된', 되어져: '되어', 보여지: '보이', 보여진: '보인', 쓰여지: '쓰이', 쓰여진: '쓰인', 잊혀지: '잊히', 잊혀진: '잊힌', 믿겨지: '믿기', 믿겨진: '믿긴', 놓여지: '놓이', 놓여진: '놓인' }[m[1]]),
    msg: '피동 표현이 겹쳤습니다(예: 되어진다 → 된다).',
    level: 'warn',
  },
  {
    id: 'lge', cat: '맞춤법',
    // 할께/갈께/줄께/할껄: ㄹ 받침 뒤 된소리 표기
    re: /([가-힣])(께|껄|꺼)(요|야|예요|에요)?(?=\s|$|[.,!?…」”])/g,
    test: (m) => jongIndex(m[1]) === 8,
    sug: (m) => m[1] + { 께: '게', 껄: '걸', 꺼: '거' }[m[2]] + (m[3] || ''),
    msg: '"-ㄹ게", "-ㄹ걸", "-ㄹ 거"는 된소리로 적지 않습니다.',
  },
  {
    id: 'mathida', cat: '문맥',
    // 정답·과녁을 "맞히다"(적중), 서로 비교·조정은 "맞추다"
    re: /(정답|답|문제|퀴즈|과녁|표적|목표물)(을|를)(\s(?:모두|다|정확히|전부|거의|잘|하나도|많이))?\s맞(추었|췄|춰|추어|춘|출|추고|추는|추기|춥)/g,
    sug: (m) => m[0].replace(/맞(추었|췄|춰|추어|춘|출|추고|추는|추기|춥)$/, (x, y) => `맞${{ 추었: '히었', 췄: '혔', 춰: '혀', 추어: '히어', 춘: '힌', 출: '힐', 추고: '히고', 추는: '히는', 추기: '히기', 춥: '힙' }[y]}`),
    msg: '정답·과녁을 맞게 할 때는 "맞히다"를 씁니다("맞추다"는 서로 맞대어 비교할 때).',
  },
  {
    id: 'neulida', cat: '문맥',
    // 길이는 "늘이다", 수·양·기간은 "늘리다"
    re: /(고무줄|줄|바지|치마|소매|엿가락|길이|선|머리카락)(을|를)\s(?:조금\s|더\s|길게\s)?늘(렸|려|리고|린|릴|리는|리다)/g,
    sug: (m) => m[0].replace(/늘(렸|려|리고|린|릴|리는|리다)$/, (x, y) => `늘${{ 렸: '였', 려: '여', 리고: '이고', 린: '인', 릴: '일', 리는: '이는', 리다: '이다' }[y]}`),
    msg: '길이를 길게 할 때는 "늘이다", 수·양·기간을 많게 할 때는 "늘리다"입니다.',
  },
  {
    id: 'rosseo', cat: '문맥',
    // 수단·도구 + 로써
    re: /(?<![가-힣])(대화|협상|노력|방법|수단|합의|토론|설득|타협|이것|그것|이|그|폭력|무력|돈|말|글|법|규칙|제도)(으로서|로서)(?=[\s,.]|$)/g,
    test: (m) => !(m[1] === '이' || m[1] === '그') || /^이로서$|^그로서$/.test(m[1] + m[2]),
    sug: (m) => `${m[1]}${m[2] === '으로서' ? '으로써' : '로써'}`,
    msg: '수단·도구를 나타낼 때는 "(으)로써"입니다(대화로써, 이로써).',
  },
  {
    id: 'rosseo2', cat: '문맥',
    // 자격·신분 + 로서
    re: /(?<![가-힣])(사람|교사|공무원|직원|부모|자격|신분|대표|위원|위원장|회원|국민|학생|책임자|기관|담당자|전문가|당사자|감독자|관리자|소속|일원|입장)(으로써|로써)(?=[\s,.]|$)/g,
    sug: (m) => `${m[1]}${m[2] === '으로써' ? '으로서' : '로서'}`,
    msg: '자격·신분을 나타낼 때는 "(으)로서"입니다(공무원으로서, 교사로서).',
  },
  {
    id: 'reonji', cat: '맞춤법',
    re: /([가-힣])런지/g,
    test: (m) => jongIndex(m[1]) === 8,
    sug: (m) => `${m[1]}는지`,
    msg: '"-ㄹ는지"가 바른 어미입니다(예: 올는지, 할는지).',
  },
  {
    id: 'deureona', cat: '맞춤법',
    re: /(?<![가-힣])들어(나|난|날|납|낸|낼|냈|났|내)(?=[가-힣\s.,]|$)/g,
    test: (m, text) => !/^(나|난|날|납|낸|낼|냈|났|내)(가|오|와|간|온|갔|왔|서|자)/.test(text.slice(m.index + 2, m.index + 4)),
    sug: (m) => `드러${m[1]}`,
    msg: '"보이게 되다"의 뜻이면 "드러나다/드러내다"입니다.',
  },
  {
    id: 'deonji', cat: '맞춤법',
    re: /([가-힣])던지(\s+)([가-힣]+)던지/g,
    sug: (m) => `${m[1]}든지${m[2]}${m[3]}든지`,
    msg: '고르는 뜻일 때는 "-든지"를 씁니다("-던지"는 지난 일을 떠올릴 때).',
  },
  {
    id: 'ya-handa', cat: '띄어쓰기',
    re: /([가-힣]야)(한다|합니다|했다|하며|하고|하는|할|하지|하므로|함|했으며|하였다)(?![가-힣])/g,
    test: (m) => !/^(분야|시야|평야|광야|야야)$/.test(m[1]),
    sug: (m) => `${m[1]} ${m[2]}`,
    msg: '"-어야 하다"의 "하다"는 앞말과 띄어 씁니다.',
  },
  {
    id: 'su-itda', cat: '띄어쓰기',
    re: /([가-힣])(\s?)수(\s?)(있|없)(?=[가-힣])/g,
    test: (m) => jongIndex(m[1]) === 8 && (!m[2] || !m[3]),
    sug: (m) => `${m[1]} 수 ${m[4]}`,
    msg: '의존 명사 "수"는 앞뒤를 띄어 씁니다(할 수 있다).',
  },
  {
    id: 'geot-gat', cat: '띄어쓰기',
    re: /([가-힣])(것|거)(같|같은|같다|같아|같습)/g,
    test: (m) => jongIndex(m[1]) === 8 || jongIndex(m[1]) === 4,
    sug: (m) => `${m[1]} ${m[2]} ${m[3]}`,
    msg: '"-ㄹ 것 같다"는 띄어 씁니다.',
  },
  {
    id: 'neunde', cat: '띄어쓰기',
    // 과거·미래 시제 뒤의 "-는데"는 어미이므로 붙여 씀: 설명했는 데도 → 설명했는데도
    re: /([가-힣](?:었|았|였|했|됐|겠|셨))는 (데도|데)(?=[\s,.]|$)/g,
    sug: (m) => `${m[1]}는${m[2]}`,
    msg: '"-는데"는 어미이므로 앞말에 붙여 씁니다(설명했는데도).',
  },
  {
    id: 'lji', cat: '띄어쓰기',
    // "-ㄹ지"는 어미이므로 붙여 씀: 할 지 모르겠다 → 할지 모르겠다
    re: /([가-힣]) 지(\s+)(모르|몰라|몰랐|결정|알|궁금|검토|판단|논의|정하|정할|의문|확신|확인|여부|고민|생각)/g,
    test: (m) => jongIndex(m[1]) === 8 || jongIndex(m[1]) === 4,
    sug: (m) => `${m[1]}지${m[2]}${m[3]}`,
    msg: '"-ㄹ지", "-는지"는 어미이므로 앞말에 붙여 씁니다(할지 모르겠다).',
  },
  {
    id: 'ttae', cat: '띄어쓰기',
    re: /([가-힣])(때)(?=[에는도가를의]|\s|$|[,.])/g,
    test: (m) => jongIndex(m[1]) === 8,
    sug: (m) => `${m[1]} ${m[2]}`,
    msg: '"때"는 앞말과 띄어 씁니다(예: 할 때, 갈 때).',
    level: 'warn',
  },
  {
    id: 'double-space', cat: '문장부호',
    re: /(?<=\S) {2,}(?=\S)/g,
    sug: () => ' ',
    msg: '빈칸이 두 번 이상 들어갔습니다.',
  },
  {
    id: 'space-before-punct', cat: '문장부호',
    re: /(?<=[가-힣A-Za-z0-9)」’”]) +([,.?!])(?=\s|$)/g,
    sug: (m) => m[1],
    msg: '쉼표·마침표·물음표 앞에는 띄우지 않습니다.',
  },
  {
    id: 'comma-space', cat: '문장부호',
    re: /,(?=[가-힣])/g,
    sug: () => ', ',
    msg: '쉼표 뒤에는 한 칸 띄웁니다.',
  },
];

export function runRules(text, rules = RULES) {
  const out = [];
  for (const r of rules) {
    r.re.lastIndex = 0;
    let m;
    while ((m = r.re.exec(text))) {
      if (!m[0]) { r.re.lastIndex++; continue; }
      if (r.test && !r.test(m, text)) continue;
      const suggestion = r.sug(m);
      if (suggestion == null || suggestion === m[0]) continue;
      out.push({ start: m.index, end: m.index + m[0].length, original: m[0], suggestions: [suggestion], message: r.msg, category: r.cat, rule: r.id, level: r.level || 'error' });
    }
  }
  return out;
}

/** replace.tsv 사전 적용 */
export function compileReplaceDict(entries) {
  const list = entries
    .filter((e) => e.wrong && e.right != null)
    .sort((a, b) => b.wrong.length - a.wrong.length);
  if (!list.length) return () => [];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s');
  const anywhere = list.filter((e) => e.anywhere);
  const start = list.filter((e) => !e.anywhere);
  const parts = [];
  if (start.length) parts.push(`(?<![가-힣])(?:${start.map((e) => esc(e.wrong)).join('|')})`);
  if (anywhere.length) parts.push(`(?:${anywhere.map((e) => esc(e.wrong)).join('|')})`);
  const re = new RegExp(parts.join('|'), 'g');
  const byWrong = new Map(list.map((e) => [e.wrong.replace(/\s+/g, ' '), e]));
  return (text) => {
    const out = [];
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      const e = byWrong.get(m[0].replace(/\s+/g, ' '));
      if (!e) continue;
      let right = e.right;
      // *므로써 → ㅁ으로써 같은 자모 결합
      if (right.startsWith('ㅁ') && m.index > 0 && isSyllable(text[m.index - 1]) && jongIndex(text[m.index - 1]) === 0) {
        const prev = text[m.index - 1];
        const merged = String.fromCharCode(prev.charCodeAt(0) + 16);
        out.push({ start: m.index - 1, end: m.index + m[0].length, original: prev + m[0], suggestions: [merged + right.slice(1)], message: e.message || `"${e.wrong}"은(는) "${e.right}"(으)로 씁니다.`, category: '맞춤법', rule: 'dict', level: 'error' });
        continue;
      }
      out.push({ start: m.index, end: m.index + m[0].length, original: m[0], suggestions: [right], message: e.message || `"${m[0]}"은(는) "${right}"(으)로 씁니다.`, category: e.category || '맞춤법', rule: 'dict', level: 'error' });
    }
    return out;
  };
}
