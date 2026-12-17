// 낱말(어절) 단위 맞춤법 판정: Hunspell 사전 + Kiwi 형태소 분석
import { jamoDistance, hasHangul, jongIndex } from './hangul.js';

const CONTENT_NOUN = /^(NNG|NNP|NNB|NR|NP|MAG|MAJ|MM|XR)$/;
const CONTENT_PRED = /^(VV|VA|VX|VCN)(-[IR])?$/;
// 합성어 뒤에 붙는 한 음절 한자어(출장+비, 부서+장, 감사+실 …)
const SUFFIX1 = new Set([...'비장실과팀부원금료법권자표서액율률제화성적안관청처국소단회반계품물층별형식용상내외간후전중시일월년차급직등명건점측분인가세기지도론학사감력량값난문란선철판함행']);

export class WordChecker {
  constructor({ kiwi, hs, userWords, ignoreWords, maxDistance = 2, cacheSize = 50000 }) {
    this.kiwi = kiwi;
    this.hs = hs;
    this.user = new Set(userWords.map((w) => w.word));
    this.ignore = new Set(ignoreWords);
    this.maxDistance = maxDistance;
    this.cache = new Map();
    this.cacheSize = cacheSize;
    this.spellCache = new Map();
    this.sugCache = new Map();
  }

  spell(w) {
    let v = this.spellCache.get(w);
    if (v === undefined) {
      v = this.user.has(w) || this.hs.spell(w);
      if (this.spellCache.size > 200000) this.spellCache.clear();
      this.spellCache.set(w, v);
    }
    return v;
  }

  /** 형태소 하나가 사전에 있는 말인지 */
  morphOk(t) {
    const f = t.str;
    if (!hasHangul(f)) return true;
    if (CONTENT_NOUN.test(t.tag)) return this.user.has(f) || this.spell(f) || (t.tag === 'XR' && this.spell(`${f}하다`)) || (/^NN/.test(t.tag) && this.compoundOk(f));
    if (CONTENT_PRED.test(t.tag)) return this.spell(`${f}다`);
    return true; // 조사·어미·접사·기호
  }

  /** 조사만으로 된 어절인지(처럼, 에서, 까지 …) */
  isParticleOnly(w) {
    if (!/^[가-힣]+$/.test(w)) return false;
    const toks = this.kiwi.analyze(w).tokens;
    return toks.length > 0 && toks.every((t) => /^J/.test(t.tag));
  }

  /** 사전에 있는 낱말들로 나뉘는 합성 명사인지(앞 덩어리는 2음절 이상) */
  compoundOk(w, depth = 0) {
    if (depth > 3 || w.length < 3) return false;
    for (let i = 2; i <= w.length - 1; i++) {
      const a = w.slice(0, i), b = w.slice(i);
      if (!(this.user.has(a) || this.spell(a))) continue;
      if (b.length === 1 ? SUFFIX1.has(b) : (this.user.has(b) || this.spell(b) || this.compoundOk(b, depth + 1))) return true;
    }
    return false;
  }

  /**
   * @returns null(문제 없음) | { suggestions:string[], message, level, reason }
   */
  check(word) {
    if (this.cache.has(word)) return this.cache.get(word);
    const r = this.#check(word);
    if (this.cache.size >= this.cacheSize) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(word, r);
    return r;
  }

  #check(w) {
    if (!/^[가-힣]+$/.test(w) || w.length < 2) return null;     // 숫자·영문·한자 섞인 말은 건너뜀
    if (this.ignore.has(w) || this.user.has(w)) return null;
    if (this.spell(w)) return null;

    const res = this.kiwi.analyze(w);
    const toks = res.tokens;
    // 1) Kiwi가 표준형으로 되돌린 결과가 다르고 그것이 사전에 있으면 → 오류(됬다→됐다, 사겼다→사귀었다)
    const joined = this.kiwi.joinSent(toks.map((t) => ({ form: t.str, tag: t.tag }))).str.replace(/\s+/g, '');
    if (joined !== w && this.spell(joined) && jamoDistance(w, joined) <= 3 && !this.#allomorphOnly(w, joined)) {
      return { suggestions: [joined], message: `"${joined}"(으)로 적어야 합니다.`, level: 'error', reason: 'normalize' };
    }
    // 1-2) 어미 뒤에 붙은 보조사(관하여는, 하고는, 받아서도): 보조사를 떼고 다시 확인
    const firstJ = toks.findIndex((t, i) => i > 0 && /^J/.test(t.tag) && /^E/.test(toks[i - 1].tag) && toks.slice(i).every((x) => /^J/.test(x.tag)));
    if (firstJ > 0) {
      const stem = w.slice(0, toks[firstJ].position);
      if (stem.length >= 2 && (this.spell(stem) || this.check(stem) === null)) return null;
    }
    // 2) 명사(합성어 포함) + 조사·어미로 나누어 각각 판정
    //    명사 부분: 사전·사용자 사전·합성어 규칙 / 뒷부분: 익숙한 대리 명사(공부, 책, 나무…)를 붙여 사전으로 확인
    const head = this.#nounHead(w, toks);
    if (head) {
      const noun = w.slice(0, head.end);
      const rest = w.slice(head.end);
      const nouns = head.toks.filter((t) => /^NN/.test(t.tag));
      const nounOk = this.user.has(noun) || this.spell(noun) || this.compoundOk(noun)
        || head.toks.every((t) => this.morphOk(t) && (t.str.length >= 2 || t.tag === 'XSN' || t.tag === 'XPN'))
        || (nouns.length >= 2 && nouns.every((t) => t.str.length >= 2) && nouns.some((t) => this.spell(t.str) || this.user.has(t.str)));
      const restOk = !rest || this.#restOk(noun, rest, toks, head);
      if (nounOk && restOk) return null;
      // 사전의 어절 전체 제안이 띄어쓰기이거나 한 글자 차이면 그것을 우선
      const whole = this.#suggest(w);
      if (whole && (whole.reason === 'spacing' || jamoDistance(w, whole.suggestions[0].replace(/\s/g, '')) <= 1)) return whole;
      // 아니면 명사와 뒷부분을 따로 고쳐서 다시 붙여 봄(작셩하엿다 → 작성 + 하였다)
      const split = this.#splitFix(w, noun, rest, nounOk, restOk, toks, head);
      return split || whole;
    } else if (toks.length > 1 && toks.every((t) => this.morphOk(t)) && this.#predicateLooksFine(w, toks)) {
      return null;
    }
    // 3) 사전의 비슷한 말 제안(가까운 것만)
    return this.#suggest(w);
  }

  suggest(w) {
    let v = this.sugCache.get(w);
    if (!v) {
      v = this.hs.suggest(w);
      if (this.sugCache.size > 20000) this.sugCache.clear();
      this.sugCache.set(w, v);
    }
    return v;
  }

  #suggest(w) {
    const sugs = this.suggest(w);
    const close = sugs.filter((s) => !/\s/.test(s) && jamoDistance(w, s) <= 1);
    if (close.length) return { suggestions: close.slice(0, 5), message: `"${close[0]}"의 잘못으로 보입니다.`, level: 'error', reason: 'dictionary' };
    const spaceOnly = sugs.filter((s) => /\s/.test(s) && s.replace(/\s/g, '') === w);
    if (spaceOnly.length) {
      // 띄어쓰기 제안이 여러 개면 빈칸 위치를 합침(처리하는 데있어 + 처리하는데 있어 → 처리하는 데 있어)
      const cuts = new Set();
      for (const s of spaceOnly) { let k = 0; for (const ch of s) { if (ch === ' ') cuts.add(k); else k++; } }
      let fixed = '';
      [...w].forEach((ch, i) => { if (cuts.has(i)) fixed += ' '; fixed += ch; });
      return { suggestions: [fixed, ...spaceOnly.filter((s) => s !== fixed)].slice(0, 5), message: '띄어 써야 합니다.', level: 'error', reason: 'spacing' };
    }
    const near = sugs.filter((s) => jamoDistance(w, s.replace(/\s/g, '')) <= this.maxDistance);
    if (!near.length) return null; // 비슷한 말도 없음 → 고유명사 등으로 보고 넘어감
    return { suggestions: near.slice(0, 5), message: `사전에 없는 말입니다. "${near[0]}"이(가) 맞는지 확인하세요.`, level: 'error', reason: 'dictionary' };
  }

  /** 앞쪽의 명사 덩어리(접두사·명사·명사 파생 접미사) 범위. 한 음절짜리 명사로 시작하면 믿지 않음 */
  #nounHead(w, toks) {
    const out = [];
    for (const t of toks) {
      if (/^(NNG|NNP|NNB|NR|NP|XPN|XR)$/.test(t.tag) || (t.tag === 'XSN' && out.length)) out.push(t);
      else break;
    }
    if (!out.length) return null;
    const last = out[out.length - 1];
    const end = last.position + last.length;
    const nounText = w.slice(0, end);
    if (nounText.length < 2) return null;
    if (out[0].tag !== 'XPN' && out[0].str.length < 2 && !this.spell(nounText) && !this.user.has(nounText)) return null;
    return { toks: out, end };
  }

  /** 명사 뒤 조사·어미가 맞는지: 대리 명사를 붙여 사전으로 확인 */
  #restOk(noun, rest, toks, head) {
    const next = toks[head.toks.length];
    const derivational = /^(XSV|XSA|XSN|VCP)$/.test(next?.tag || '') || /^(하|한|할|함|합|해|했|되|된|될|됨|됩|돼|됐|시키|시킨|시켜|드리|드린|받|당하|당한|스럽|스러|롭|적)/.test(rest);
    const j = jongIndex(noun[noun.length - 1]);
    const special = /^받/.test(rest) ? ['교육', '인정', '허가', '선고'] : /^드리|^드린|^드려|^드렸/.test(rest) ? ['말씀', '감사', '부탁'] : /^당하|^당한|^당해|^당했/.test(rest) ? ['무시', '거절', '해고'] : /^시키|^시킨|^시켜|^시켰/.test(rest) ? ['공부', '출발', '정지'] : null;
    const proxies = special || derivational
      ? [...(special || []), '공부', '사용', '연구', '과학', '조사', '정리']
      : j === 0 ? ['나무', '회의', '자료'] : j === 8 ? ['물', '규칙', '서울'] : ['책', '사람', '공원'];
    return proxies.some((p) => this.spell(p + rest));
  }

  #proxiesFor(noun, rest, toks, head) {
    const next = toks[head.toks.length];
    const derivational = /^(XSV|XSA|XSN|VCP)$/.test(next?.tag || '') || /^(하|한|할|함|합|해|했|되|된|될|됨|됩|돼|됐)/.test(rest);
    const j = jongIndex(noun[noun.length - 1]);
    return derivational ? ['공부', '사용'] : j === 0 ? ['나무'] : j === 8 ? ['물'] : ['책'];
  }

  #splitFix(w, noun, rest, nounOk, restOk, toks, head) {
    const nounCands = nounOk ? [noun] : this.suggest(noun).filter((s) => !/\s/.test(s) && jamoDistance(noun, s) <= 1).slice(0, 3);
    let restCands = [rest];
    if (rest && !restOk) {
      restCands = [];
      for (const p of this.#proxiesFor(noun, rest, toks, head)) {
        for (const s of this.suggest(p + rest)) {
          if (s.startsWith(p) && !/\s/.test(s) && jamoDistance(rest, s.slice(p.length)) <= 2) restCands.push(s.slice(p.length));
        }
        if (restCands.length) break;
      }
      restCands = restCands.slice(0, 3);
    }
    const combos = [];
    for (const n of nounCands) for (const r of restCands) {
      const c = n + r;
      if (c !== w && jamoDistance(w, c) <= 3 && (this.spell(c) || (n === noun && nounOk))) combos.push(c);
    }
    if (!combos.length) return null;
    return { suggestions: [...new Set(combos)].slice(0, 5), message: `"${combos[0]}"의 잘못으로 보입니다.`, level: 'error', reason: 'dictionary' };
  }

  /** 명사로 시작하지 않는 말(부사·용언): 사전에 없으면 대부분 오류지만, 가까운 제안이 없으면 넘어감 */
  #predicateLooksFine(w, toks) {
    // 용언 활용형은 사전이 대부분 알고 있으므로, 여기까지 왔다면 의심. 가까운 제안이 없을 때만 통과
    const sugs = this.suggest(w).filter((s) => jamoDistance(w, s.replace(/\s/g, '')) <= this.maxDistance);
    return sugs.length === 0;
  }

  // 하여→해, 되어→돼 같은 준말 차이만 있는 경우는 오류가 아님
  #allomorphOnly(a, b) {
    const norm = (s) => s.replace(/하여/g, '해').replace(/되어/g, '돼').replace(/하였/g, '했').replace(/되었/g, '됐');
    return norm(a) === norm(b);
  }
}
