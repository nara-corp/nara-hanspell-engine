// Kiwi(형태소 분석·띄어쓰기)와 Hunspell(낱말 사전) 불러오기 — 모두 로컬 파일만 읽습니다.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function pkgDir(name) {
  return path.dirname(require.resolve(`${name}/package.json`));
}

export async function loadKiwi({ modelDir, userWords = [] }) {
  if (!fs.existsSync(modelDir) || !fs.readdirSync(modelDir).length) {
    throw new Error(`Kiwi 모델 폴더가 없습니다: ${modelDir}\n인터넷이 되는 PC에서 "npm run fetch-model"을 실행해 models/kiwi 폴더를 만든 뒤 복사하세요.`);
  }
  const { KiwiBuilder } = await import('kiwi-nlp');
  const wasm = path.join(pkgDir('kiwi-nlp'), 'dist', 'kiwi-wasm.wasm');
  const builder = await KiwiBuilder.create(wasm);
  const modelFiles = {};
  for (const f of fs.readdirSync(modelDir)) {
    const p = path.join(modelDir, f);
    if (fs.statSync(p).isFile()) modelFiles[f] = new Uint8Array(fs.readFileSync(p));
  }
  // Kiwi가 "Quantization is not supported…" 안내를 출력하므로 잠시 숨김
  const origLog = console.log;
  console.log = (...a) => { if (!String(a[0]).startsWith('Quantization')) origLog(...a); };
  try {
    return await builder.build({ modelFiles, userWords: userWords.map((w) => ({ word: w.word, tag: w.tag || 'NNG', score: 0 })) });
  } finally {
    console.log = origLog;
  }
}

export async function loadHunspell({ userWords = [] } = {}) {
  const { loadModule } = await import('hunspell-asm');
  const dir = pkgDir('hunspell-dict-ko');
  const factory = await loadModule();
  const aff = factory.mountBuffer(fs.readFileSync(path.join(dir, 'ko.aff')), 'ko.aff');
  const dic = factory.mountBuffer(fs.readFileSync(path.join(dir, 'ko.dic')), 'ko.dic');
  const hs = factory.create(aff, dic);
  for (const w of userWords) hs.addWord(w.word);
  return hs;
}
