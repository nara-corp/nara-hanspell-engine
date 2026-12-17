// 폐쇄망 설치용 묶음 만들기: node scripts/pack-offline.js [--with-node]
//   dist/nara-hanspell-engine/  (엔진 + 모델 + 필요한 node_modules + 실행 파일)
//   dist/nara-hanspell-engine-offline.zip
// --with-node: 지금 쓰는 node.exe를 함께 넣어, 폐쇄망 서버에 Node를 설치하지 않아도 되게 합니다.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist', 'nara-hanspell-engine');
const withNode = process.argv.includes('--with-node');

if (!fs.existsSync(path.join(ROOT, 'models', 'kiwi'))) {
  console.error('models/kiwi 가 없습니다. 먼저 "npm run fetch-model"을 실행하세요.');
  process.exit(1);
}
fs.rmSync(path.join(ROOT, 'dist'), { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const copy = (rel) => fs.cpSync(path.join(ROOT, rel), path.join(OUT, rel), { recursive: true });
['src', 'server', 'dict', 'models', 'licenses', 'package.json', 'README.md', 'THIRD_PARTY_NOTICES.md', 'start.bat', 'start.sh'].forEach(copy);

// 실행에 필요한 패키지만 복사(의존성은 모두 순수 JS·WASM이라 운영체제와 무관)
const deps = Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).dependencies);
const seen = new Set();
function copyDep(name) {
  if (seen.has(name)) return;
  seen.add(name);
  const dir = path.join(ROOT, 'node_modules', name);
  if (!fs.existsSync(dir)) throw new Error(`node_modules/${name} 이 없습니다. "npm install"을 먼저 실행하세요.`);
  fs.cpSync(dir, path.join(OUT, 'node_modules', name), { recursive: true });
  const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  Object.keys(pj.dependencies || {}).forEach(copyDep);
}
deps.forEach(copyDep);

if (withNode) {
  fs.copyFileSync(process.execPath, path.join(OUT, process.platform === 'win32' ? 'node.exe' : 'node'));
  console.log(`node 실행 파일 포함: ${process.version}`);
}

// Windows는 내장 tar.exe(bsdtar)로 zip, 그 밖에는 tar.gz
const dist = path.join(ROOT, 'dist');
const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
const isWin = process.platform === 'win32' && fs.existsSync(winTar);
const archive = path.join(dist, isWin ? 'nara-hanspell-engine-offline.zip' : 'nara-hanspell-engine-offline.tar.gz');
try {
  if (isWin) execFileSync(winTar, ['-a', '-c', '-f', path.basename(archive), 'nara-hanspell-engine'], { cwd: dist });
  else execFileSync('tar', ['-czf', path.basename(archive), 'nara-hanspell-engine'], { cwd: dist });
  console.log(`완료: ${archive} (${Math.round(fs.statSync(archive).size / 1024 / 1024)}MB)`);
} catch (e) {
  console.log(`압축은 건너뛰었습니다(${e.message.split('\n')[0]}). 폴더를 그대로 옮기세요: ${OUT}`);
}
