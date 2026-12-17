// 법령 원문 말뭉치(오탐 측정용). 법령은 저작권 보호 대상이 아닙니다(저작권법 제7조).
// 출처: legalize-kr/legalize-kr (국가법령정보센터 법령을 Markdown으로 정리한 공개 저장소)
//  - 개발용: 오탐 원인 분석과 수정에 사용
//  - 검증용(HOLDOUT): 오탐률 측정에만 사용, 문장별 결과를 보고 엔진을 고치지 않음
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'corpus');
export const HOLDOUT = ['지방공무원법_법률.md', '행정절차법_시행령.md', '근로기준법_시행령.md'];

/** Markdown 법령 → 본문 줄(머리말·표시·개정 연혁 제거) */
export function clean(md) {
  const body = md.replace(/^---[\s\S]*?---\s*/, '');
  return body.split(/\r?\n/)
    .map((l) => l
      .replace(/^#+\s*/, '')
      .replace(/\*\*/g, '')
      .replace(/\\([.\-*_#()[\]+!])/g, '$1')
      .replace(/<[^>]*(개정|신설|삭제|시행일|전문개정|본조신설|제목개정|타법개정)[^>]*>/g, '')
      .replace(/\[[^\]]*(개정|신설|이동|시행일|전문개정|본조신설|종전)[^\]]*\]/g, '')
      .replace(/\s+/g, ' ')
      .trim())
    .filter((l) => /[가-힣]{2}/.test(l) && !/^\|/.test(l));
}

export function loadCorpus(which = 'dev') {
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).filter((f) => (which === 'holdout') === HOLDOUT.includes(f));
  return files.map((f) => ({ file: f, lines: clean(fs.readFileSync(path.join(dir, f), 'utf8')) }));
}

/** 엔진으로 검사해 1만 자당 지적 수와 지적 목록 */
export function corpusFalseAlarms(engine, which = 'dev') {
  let chars = 0;
  const flags = [];
  for (const { file, lines } of loadCorpus(which)) {
    for (const line of lines) {
      chars += line.length;
      for (const e of engine.check(line).errors) flags.push({ file, rule: e.rule, original: e.original, suggestion: e.suggestions?.[0], line });
    }
  }
  return { chars, flags: flags.length, per10k: chars ? (flags.length / chars) * 10000 : 0, items: flags };
}
