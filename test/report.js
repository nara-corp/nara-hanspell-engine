// 테스트·성능 리포트 만들기: npm run report -- "작업 제목" ["바뀐 점1" "바뀐 점2" …]
// reports/<시각>.json 과 reports/index.json 을 갱신합니다. 엔진 시험 화면(/)의 [리포트] 탭에서 봅니다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createEngine, VERSION } from '../src/index.js';
import { loadSet, score, pct } from './lib-eval.js';
import { corpusFalseAlarms } from './corpus.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const OUT = path.join(ROOT, 'reports');
const [title = '측정', ...changes] = process.argv.slice(2);

const SETS = [
  { id: 'sealed', name: '봉인 평가(개선 전에 작성·문장별로 보지 않음)', file: 'sealed.tsv', primary: true },
  { id: 'coverage', name: '범주별 범위(상용 엔진 비교용)', file: 'coverage.tsv' },
  { id: 'blind', name: '블라인드(1차)', file: 'blind.tsv' },
  { id: 'holdout', name: '사전 외 오류', file: 'holdout.tsv' },
  { id: 'cases', name: '개발용', file: 'cases.tsv' },
];

function sh(cmd, args) { try { return execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { return (e.stdout || '').toString().trim(); } }

// 1) 단위·통합 테스트
const testOut = sh(process.execPath, ['test/run-tests.js']);
const tm = testOut.match(/(\d+)개 통과, (\d+)개 실패/);
const tests = { passed: tm ? +tm[1] : 0, failed: tm ? +tm[2] : -1, failures: testOut.split('\n').filter((l) => l.includes('✗')).map((l) => l.trim()) };

// 2) 엔진 준비
const mem0 = process.memoryUsage().rss;
const tLoad = Date.now();
const engine = await createEngine();
const loadMs = Date.now() - tLoad;
const memAfterLoad = process.memoryUsage().rss;

// 3) 정확도
const sets = {};
for (const s of SETS) {
  const r = score(engine, loadSet(path.join(here, s.file)));
  sets[s.id] = { name: s.name, primary: !!s.primary, total: r.total, byCat: r.byCat, ms: Math.round(r.ms),
    // 봉인 묶음은 문장별 결과를 남기지 않음(튜닝 방지)
    items: s.primary ? undefined : r.items.filter((it) => it.results.some((x) => x.status !== 'fixed') || it.falses.length) };
  console.log(`${s.id.padEnd(9)} 잡음 ${pct(r.total.recall).padStart(6)}  첫제안 ${pct(r.total.firstCorrect).padStart(6)}  정밀도 ${pct(r.total.precision).padStart(6)}  오탐문장 ${r.total.cleanWithFalse}/${r.total.cleanSentences}`);
}

// 3-2) 법령 원문 오탐률(검증용 법령 3개, 개발에 쓰지 않음)
const tc = Date.now();
const lawFp = corpusFalseAlarms(engine, 'holdout');
const law = { chars: lawFp.chars, flags: lawFp.flags, per10k: +lawFp.per10k.toFixed(2), ms: Date.now() - tc, charsPerSec: Math.round(lawFp.chars / ((Date.now() - tc) / 1000)) };
console.log(`법령 검증 ${law.chars.toLocaleString()}자: 지적 ${law.flags}건(1만 자당 ${law.per10k}), ${law.charsPerSec.toLocaleString()}자/초`);

// 4) 속도
engine.clearCache();
const docFiles = ['bench-doc.txt'].map((f) => path.join(here, f)).filter((f) => fs.existsSync(f));
const doc = docFiles.length ? fs.readFileSync(docFiles[0], 'utf8') : '';
const timeIt = (fn) => { const t = process.hrtime.bigint(); fn(); return Number(process.hrtime.bigint() - t) / 1e6; };
const coldMs = timeIt(() => engine.check(doc));
const warmMs = timeIt(() => engine.check(doc));
const lines = doc.split('\n');
const editIdx = Math.floor(lines.length / 2);
const edited = [...lines]; edited[editIdx] = `${edited[editIdx]} 추가로 확인하여야한다`;
const editMs = timeIt(() => engine.check(edited.join('\n')));
engine.clearCache();
const sentences = doc.split(/(?<=[.?!다])\s+/).filter((s) => s.length > 5).slice(0, 200);
const lat = sentences.map((s) => timeIt(() => engine.check(s))).sort((a, b) => a - b);
const q = (p) => +(lat[Math.min(lat.length - 1, Math.floor(lat.length * p))] || 0).toFixed(1);
const speed = {
  loadMs, docChars: doc.length, coldMs: Math.round(coldMs), warmMs: +warmMs.toFixed(1), oneLineEditMs: +editMs.toFixed(1),
  charsPerSecCold: Math.round(doc.length / (coldMs / 1000)), sentenceP50Ms: q(0.5), sentenceP95Ms: q(0.95), sentenceMaxMs: q(0.999),
  rssMB: Math.round(process.memoryUsage().rss / 1048576), engineMemMB: Math.round((memAfterLoad - mem0) / 1048576),
};
console.log(`속도: 준비 ${loadMs}ms · 문서 ${doc.length}자 첫 검사 ${speed.coldMs}ms(${speed.charsPerSecCold}자/초) · 한 줄 수정 후 ${speed.oneLineEditMs}ms · 문장 p50 ${speed.sentenceP50Ms}ms p95 ${speed.sentenceP95Ms}ms · 메모리 ${speed.rssMB}MB`);

// 5) 저장
const now = new Date();
const id = now.toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
const report = {
  id, title, changes, version: VERSION, createdAt: now.toISOString(),
  commit: sh('git', ['rev-parse', '--short', 'HEAD']) || null, dirty: !!sh('git', ['status', '--porcelain']),
  env: { node: process.version, cpu: os.cpus()[0]?.model, cores: os.cpus().length, os: `${os.type()} ${os.release()}` },
  tests, sets, law, speed, info: engine.info(),
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, `${id}.json`), JSON.stringify(report, null, 2));
const idxFile = path.join(OUT, 'index.json');
const idx = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, 'utf8')) : [];
const summary = (s) => s && { recall: s.total.recall, firstCorrect: s.total.firstCorrect, precision: s.total.precision, cleanWithFalse: s.total.cleanWithFalse, cleanSentences: s.total.cleanSentences };
idx.push({ id, title, version: VERSION, createdAt: report.createdAt, commit: report.commit, tests: { passed: tests.passed, failed: tests.failed },
  sealed: summary(sets.sealed), coverage: summary(sets.coverage), law: { per10k: law.per10k, flags: law.flags, chars: law.chars }, speed: { coldMs: speed.coldMs, docChars: speed.docChars, charsPerSecCold: speed.charsPerSecCold, sentenceP95Ms: speed.sentenceP95Ms, loadMs, rssMB: speed.rssMB } });
fs.writeFileSync(idxFile, JSON.stringify(idx, null, 2));
console.log(`리포트 저장: reports/${id}.json  (테스트 ${tests.passed}개 통과, ${tests.failed}개 실패)`);
