// 사용자 사전(검사 제외 낱말) 파일 관리: dict/custom-words.tsv
//   형식: 낱말<TAB>종류<TAB>메모<TAB>등록일  (# 으로 시작하는 줄은 설명)
// 파일은 임시 파일에 쓴 뒤 바꿔 넣어(원자적 저장) 쓰는 도중에 끊겨도 깨지지 않게 합니다.
import fs from 'node:fs';
import path from 'node:path';

export const TYPES = ['법률용어', '행정용어', '신조어', '기관명', '고유명사', '전문용어', '외래어', '기타'];
const HEADER = [
  '# 검사 제외 낱말(사용자 사전) — 엔진 시험 화면의 [사용자 사전]에서 등록·조회·삭제합니다.',
  '# 메모장으로 직접 고쳐도 되며, 고친 뒤에는 엔진 서버를 다시 시작하세요.',
  '# 형식: 낱말<TAB>종류<TAB>메모<TAB>등록일',
];

export class UserDict {
  constructor(file, baseFile) {
    this.file = file;
    this.baseFile = baseFile;
    this.items = this.#read();
  }

  #read() {
    if (!fs.existsSync(this.file)) return [];
    return fs.readFileSync(this.file, 'utf8').replace(/^﻿/, '').split(/\r?\n/)
      .filter((l) => l.trim() && !l.startsWith('#'))
      .map((l) => { const [word, type = '기타', memo = '', date = ''] = l.split('\t'); return { word: word.trim(), type, memo, date }; })
      .filter((x) => x.word);
  }

  /** 기본 사용자 사전(dict/user-words.txt, 읽기 전용으로 보여 줌) */
  baseWords() {
    if (!this.baseFile || !fs.existsSync(this.baseFile)) return [];
    return fs.readFileSync(this.baseFile, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
      .map((l) => ({ word: l.split(/\s+/)[0], type: '기본 사전', memo: '엔진에 함께 들어 있는 기관·법령 용어', date: '', readonly: true }));
  }

  #save() {
    const body = [...HEADER, ...this.items.map((x) => [x.word, x.type, x.memo, x.date].join('\t'))].join('\n') + '\n';
    const tmp = `${this.file}.tmp`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, body, 'utf8');
    fs.renameSync(tmp, this.file);
  }

  static validate({ word, type, memo }) {
    const w = String(word ?? '').trim();
    if (!w) return '낱말을 입력하세요.';
    if (w.length > 40) return '낱말은 40자 이하로 입력하세요.';
    if (/\s/.test(w)) return '띄어쓰기가 없는 낱말 하나만 등록할 수 있습니다.';
    if (!/^[가-힣A-Za-z0-9ㆍ·\-_.()]+$/.test(w)) return '한글·영문·숫자로 된 낱말만 등록할 수 있습니다.';
    if (type && !TYPES.includes(type)) return `종류는 ${TYPES.join(', ')} 중 하나여야 합니다.`;
    if (memo && String(memo).length > 200) return '메모는 200자 이하로 입력하세요.';
    return null;
  }

  has(word) { return this.items.some((x) => x.word === word); }

  add({ word, type = '기타', memo = '' }) {
    const err = UserDict.validate({ word, type, memo });
    if (err) return { error: err };
    const w = String(word).trim();
    if (this.has(w)) return { error: `"${w}"은(는) 이미 등록되어 있습니다.`, duplicate: true };
    const item = { word: w, type: type || '기타', memo: String(memo || '').replace(/[\t\r\n]+/g, ' ').trim(), date: new Date().toISOString().slice(0, 10) };
    this.items.push(item);
    this.items.sort((a, b) => a.word.localeCompare(b.word, 'ko'));
    this.#save();
    return { item };
  }

  remove(word) {
    const i = this.items.findIndex((x) => x.word === word);
    if (i < 0) return false;
    this.items.splice(i, 1);
    this.#save();
    return true;
  }

  search({ q = '', type = '', includeBase = true, limit = 500 } = {}) {
    const query = String(q).trim();
    let list = [...this.items, ...(includeBase ? this.baseWords() : [])];
    if (type) list = list.filter((x) => x.type === type);
    if (query) list = list.filter((x) => x.word.includes(query) || x.memo.includes(query));
    return { total: list.length, items: list.slice(0, limit) };
  }

  exportTsv() {
    return fs.existsSync(this.file) ? fs.readFileSync(this.file, 'utf8') : `${HEADER.join('\n')}\n`;
  }
}
