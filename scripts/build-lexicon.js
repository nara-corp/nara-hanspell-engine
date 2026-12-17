// 법령 원문에서 "검증된 낱말" 목록 만들기(개발 PC에서 실행)
//   node scripts/build-lexicon.js <legalize-kr 저장소 경로>
// 결과: dict/lexicon/law-eojeol.txt (법령 여러 곳에 나온 어절), dict/lexicon/law-nouns.txt (명사)
// 법령은 저작권 보호 대상이 아니며(저작권법 제7조), 꼼꼼히 교정된 글이라 오탐을 줄이는 기준 어휘로 씁니다.
// 오탐 검증용 법령(test/corpus.js의 HOLDOUT)이 속한 법령 폴더는 통째로 제외합니다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clean } from '../test/corpus.js';
import { words } from '../src/hangul.js';
import { loadKiwi } from '../src/analyzers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2];
if (!src || !fs.existsSync(path.join(src, 'kr'))) { console.error('사용법: node scripts/build-lexicon.js <legalize-kr 경로>'); process.exit(1); }
const EXCLUDE = new Set(['지방공무원법', '행정절차법', '근로기준법']);
const MIN_LAWS = 2;

const eoj = new Map(); // 어절 → [출현 수, 법령 수]
let files = 0, chars = 0;
for (const law of fs.readdirSync(path.join(src, 'kr'))) {
  if (EXCLUDE.has(law)) continue;
  const seen = new Set();
  const dir = path.join(src, 'kr', law);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    files++;
    for (const line of clean(fs.readFileSync(path.join(dir, f), 'utf8'))) {
      chars += line.length;
      for (const w of words(line)) {
        const m = w.word.match(/^[가-힣]{2,}$/);
        if (!m) continue;
        const e = eoj.get(w.word) || [0, 0];
        e[0]++;
        if (!seen.has(w.word)) { e[1]++; seen.add(w.word); }
        eoj.set(w.word, e);
      }
    }
  }
}
const kept = [...eoj].filter(([, [, laws]]) => laws >= MIN_LAWS).map(([w]) => w).sort();
console.log(`파일 ${files}개, ${(chars / 1e6).toFixed(1)}백만 자, 서로 다른 어절 ${eoj.size.toLocaleString()}개 → 법령 ${MIN_LAWS}곳 이상 ${kept.length.toLocaleString()}개`);

// 명사 추출(Kiwi)
const kiwi = await loadKiwi({ modelDir: path.join(ROOT, 'models', 'kiwi') });
const nouns = new Map();
let n = 0;
for (const w of kept) {
  for (const t of kiwi.analyze(w).tokens) {
    if ((t.tag === 'NNG' || t.tag === 'NNP') && t.str.length >= 2 && /^[가-힣]+$/.test(t.str)) nouns.set(t.str, (nouns.get(t.str) || 0) + 1);
  }
  if (++n % 50000 === 0) console.log(`  명사 분석 ${n.toLocaleString()}/${kept.length.toLocaleString()}`);
}
const nounList = [...nouns].filter(([, c]) => c >= 2).map(([w]) => w).sort();
const out = path.join(ROOT, 'dict', 'lexicon');
fs.mkdirSync(out, { recursive: true });
const head = (what) => `# ${what} — 법령 원문(국가법령정보센터, legalize-kr 정리본)에서 자동 추출. 법령 ${MIN_LAWS}곳 이상에 나온 것만. 생성: ${new Date().toISOString().slice(0, 10)}\n`;
fs.writeFileSync(path.join(out, 'law-eojeol.txt'), head('법령 어절') + kept.join('\n') + '\n');
fs.writeFileSync(path.join(out, 'law-nouns.txt'), head('법령 명사') + nounList.join('\n') + '\n');
console.log(`저장: 어절 ${kept.length.toLocaleString()}개, 명사 ${nounList.length.toLocaleString()}개`);
