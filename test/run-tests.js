// 엔진 테스트: node test/run-tests.js
//  1) 규칙·한글 처리 단위 테스트(모델 없이 실행)
//  2) 엔진 통합 테스트와 정확도 하한선(모델 필요)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jamoDistance, jongIndex, words } from '../src/hangul.js';
import { runRules, compileReplaceDict } from '../src/rules.js';
import { loadDictionaries, createEngine } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n    ${String(e.message).split('\n').join('\n    ')}`); }
}
const fixes = (issues) => issues.map((i) => `${i.original}→${i.suggestions[0]}`);

console.log('한글 처리');
await test('받침·자모 거리', () => {
  assert.equal(jongIndex('일'), 8); assert.equal(jongIndex('가'), 0); assert.equal(jongIndex('산'), 4);
  assert.equal(jamoDistance('역활', '역할'), 1);
  assert.equal(jamoDistance('설겆이', '설거지'), 1);
});
await test('어절 나누기(문장부호 제외)', () => {
  assert.deepEqual(words('「민법」 제3조에 따라, 한다.').map((w) => w.word), ['민법', '제3조에', '따라', '한다']);
});

console.log('문맥 규칙');
await test('율/률', () => {
  assert.deepEqual(fixes(runRules('합격율이 높고 출산률은 낮다. 비율과 확률은 맞다.')), ['격율→격률', '산률→산율']);
});
await test('-어야 하다, -ㄹ 수 있다 띄어쓰기', () => {
  const f = fixes(runRules('제출하여야한다. 할수있다. 갈 수있다.'));
  assert.ok(f.includes('여야한다→여야 한다'), f.join());
  assert.ok(f.includes('할수있→할 수 있'), f.join());
  assert.ok(f.includes('갈 수있→갈 수 있'), f.join());
});
await test('-지 않다, 이중 피동, -ㄹ게, -ㄹ는지', () => {
  const f = fixes(runRules('하지 안았다. 생각되어진다. 내가 할께. 비가 올런지'));
  for (const x of ['하지 안았→하지 않았', '되어진→된', '할께→할게', '올런지→올는지']) assert.ok(f.includes(x), `${x} 없음: ${f.join()}`);
});
await test('맞는 문장에는 규칙 오탐 없음', () => {
  const t = '질적 수준을 높이고, 말대로 처리하며, 유지안은 검토한다. 분야별 계획을 세워야 하며 비율과 법률을 지킨다.';
  assert.deepEqual(runRules(t), []);
});
await test('오류 사전', () => {
  const { replace } = loadDictionaries(path.join(here, '..', 'dict'));
  const f = fixes(compileReplaceDict(replace)('몇일 뒤 안됬다고 했으며 왠만하면 금새 끝난다.'));
  for (const x of ['몇일→며칠', '안됬→안 됐', '왠만→웬만', '금새→금세']) assert.ok(f.includes(x), `${x} 없음: ${f.join()}`);
});

const hasModel = fs.existsSync(path.join(here, '..', 'models', 'kiwi'));
if (!hasModel) {
  console.log('\n(models/kiwi 가 없어 엔진 통합 테스트는 건너뜁니다. "npm run fetch-model" 후 다시 실행하세요.)');
} else {
  console.log('엔진 통합');
  const engine = await createEngine();
  await test('낱말 오류와 고침', () => {
    const f = fixes(engine.check('담당자의 역활을 정하고 서류를 작셩하였다. 아버지가방에들어가신다.').errors);
    for (const x of ['역활→역할', '작셩하였다→작성하였다', '아버지가방에들어가신다→아버지가 방에 들어가신다']) assert.ok(f.includes(x), `${x} 없음: ${f.join()}`);
  });
  await test('행정 문장 오탐 없음', () => {
    const t = '이사장은 임용권의 일부를 본부장 또는 부서의 장에게 위임할 수 있다. 결격사유에 해당하는 사람은 직위해제한다. 다른 규정에 관하여는 따로 정한다.';
    assert.deepEqual(engine.check(t).errors, []);
  });
  await test('위치(start/end)가 원문과 일치', () => {
    const t = '첫 줄입니다.\n둘째 줄에 몇일 남았다.';
    const e = engine.check(t).errors.find((x) => x.original === '몇일');
    assert.equal(t.slice(e.start, e.end), '몇일');
  });
  await test('사용자 사전: 실행 중 등록·삭제가 바로 반영(조사 붙은 꼴 포함)', () => {
    const t = '상사의 갑질을 신고했다.';
    assert.ok(engine.check(t).errors.length > 0, '등록 전에는 지적되어야 함');
    engine.addUserWord('갑질');
    assert.deepEqual(engine.check(t).errors, []);
    assert.equal(engine.lookup('갑질').userDictionary, true);
    engine.removeUserWord('갑질');
    assert.ok(engine.check(t).errors.length > 0, '삭제 후에는 다시 지적되어야 함');
  });
  await test('정확도 하한선(holdout): 정밀도 95% 이상, 재현율 80% 이상', () => {
    const lines = fs.readFileSync(path.join(here, 'holdout.tsv'), 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
    let exp = 0, hit = 0, rep = 0;
    for (const l of lines) {
      const [text, e = ''] = l.split('\t');
      const pairs = e.split('|').filter((p) => p.includes('→')).map((p) => p.split('→')[0]);
      const errs = engine.check(text).errors;
      rep += errs.length;
      for (const w of pairs) { exp++; const at = text.indexOf(w); if (errs.some((x) => x.start < at + w.length && at < x.end)) hit++; }
    }
    assert.ok(hit / rep >= 0.95, `정밀도 ${(hit / rep * 100).toFixed(1)}%`);
    assert.ok(hit / exp >= 0.8, `재현율 ${(hit / exp * 100).toFixed(1)}%`);
  });
}

console.log(`\n${pass}개 통과, ${fail}개 실패`);
process.exit(fail ? 1 : 0);
