// Kiwi 모델 내려받기(인터넷이 되는 PC에서 한 번만): node scripts/fetch-model.js
// models/kiwi 폴더가 만들어지며, 폐쇄망에는 오프라인 묶음(npm run pack:offline)으로 옮깁니다.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = '0.26.0'; // kiwi-nlp 버전과 같아야 합니다
const URL_ = `https://github.com/bab2min/Kiwi/releases/download/v${VERSION}/kiwi_model_v${VERSION}_base.tgz`;
const dest = path.join(ROOT, 'models', 'kiwi');
const tmp = path.join(ROOT, 'models', '_download');

if (fs.existsSync(dest) && fs.readdirSync(dest).length) {
  console.log(`이미 있습니다: ${dest}`);
  process.exit(0);
}
fs.mkdirSync(tmp, { recursive: true });
const tgz = path.join(tmp, 'model.tgz');
console.log(`내려받는 중: ${URL_}`);
const r = await fetch(URL_);
if (!r.ok) throw new Error(`내려받기 실패: ${r.status}`);
fs.writeFileSync(tgz, Buffer.from(await r.arrayBuffer()));
console.log(`${Math.round(fs.statSync(tgz).size / 1024 / 1024)}MB 받음. 압축을 푸는 중…`);
execFileSync('tar', ['-xzf', tgz, '-C', tmp]);
const src = path.join(tmp, 'models', 'cong', 'base');
if (!fs.existsSync(src)) throw new Error('모델 압축 파일 구조가 예상과 다릅니다.');
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.renameSync(src, dest);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`완료: ${dest}`);
