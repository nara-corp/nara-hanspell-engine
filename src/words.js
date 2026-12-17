// 낱말(어절) 단위 맞춤법 판정: Hunspell 사전 + 법령 어휘 + Kiwi 형태소 분석
import { jamoDistance, hasHangul, jongIndex, edits1 } from './hangul.js';

class OverBudget extends Error {}

const CONTENT_NOUN = /^(NNG|NNP|NNB|NR|NP|MAG|MAJ|MM|XR)$/;
const CONTENT_PRED = /^(VV|VA|VX|VCN)(-[IR])?$/;
// 합성어 뒤에 붙는 한 음절 한자어(출장+비, 부서+장, 감사+실 …)
const SUFFIX1 = new Set([...'비장실과팀부원금료법권자표서액율률제화성적안관청처국소단회반계품물층별형식용상내외간후전중시일월년차급직등명건점측분인가세기지도론학사감력량값난문란선철판함행']);
// 조사(겹조사 포함)만으로 된 어절
const PARTICLES = new Set(('은 는 이 가 을 를 에 에서 에게 께 께서 한테 로 으로 와 과 도 만 까지 부터 마저 조차 보다 처럼 만큼 밖에 이나 나 이며 며 의 이라도 라도 이야 야 '
  + '에는 에서는 에게는 으로는 로는 까지는 부터는 에도 에서도 에게도 으로도 로도 까지도 부터도 에만 에서만 으로만 로만 까지만 과의 와의 에서의 으로의 로의 에의 부터의 까지의 이란 란 이라 라').split(' '));
// 앞말과 떨어져 있으면 붙여 쓰라고 할 수 있는, 뜻이 하나뿐인 조사(이·만·밖에·도처럼 다른 품사로도 쓰이는 말은 제외)
const DETACHED_PARTICLES = new Set('에서 에게 께서 한테 까지 부터 마저 조차 처럼 에서는 에게는 까지는 부터는 에서도 에게도 까지도 부터도 에서만 까지만 에서의 부터의 까지의 으로서 으로써'.split(' '));
const DERIV = /^(하|한|할|함|합|해|했|되|된|될|됨|됩|돼|됐|시키|시킨|시켜|시켰|드리|드린|드려|드렸|받|당하|당한|당해|당했|스럽|스러|롭|적)/;

export class WordChecker {
  constructor({ kiwi, hs, userWords, ignoreWords, maxDistance = 2, cacheSize = 80000, lexEojeol = new Set(), lexNouns = new Set() }) {
    this.kiwi = kiwi;
    this.hs = hs;
    this.user = new Set(userWords.map((w) => w.word));
    this.ignore = new Set(ignoreWords);
    this.lexEojeol = lexEojeol;
    this.lexNouns = lexNouns;
    this.maxDistance = maxDistance;
    this.cache = new Map();
    this.cacheSize = cacheSize;
    this.spellCache = new Map();
    this.sugCache = new Map();
  }

  /** 사전(Hunspell·사용자·법령 어휘)에 있는 말인지 */
  spell(w) {
    if (this.user.has(w) || this.lexEojeol.has(w) || this.lexNouns.has(w)) return true;
    let v = this.spellCache.get(w);
    if (v === undefined) {
      v = this.hs.spell(w);
      if (this.spellCache.size > 300000) this.spellCache.clear();
      this.spellCache.set(w, v);
    }
    return v;
  }

  /** 형태소 하나가 사전에 있는 말인지 */
  morphOk(t) {
    const f = t.str;
    if (!hasHangul(f)) return true;
    if (CONTENT_NOUN.test(t.tag)) return this.spell(f) || (t.tag === 'XR' && this.spell(`${f}하다`)) || (/^NN/.test(t.tag) && this.compoundOk(f));
    if (CONTENT_PRED.test(t.tag)) return this.spell(`${f}다`);
    return true; // 조사·어미·접사·기호
  }

  /** 조사만으로 된 어절인지(처럼, 에서, 까지 …) */
  isParticleOnly(w) {
    return PARTICLES.has(w);
  }

  /** 앞 어절(명사로 끝남)과 떨어진 조사인지: "서울 에서" */
  isDetachedParticle(prev, w) {
    if (!DETACHED_PARTICLES.has(w) || !/^[가-힣]+$/.test(prev)) return false;
    const toks = this.kiwi.analyze(prev).tokens;
    const last = toks[toks.length - 1];
    return !!last && /^(NNG|NNP|NNB|NR|NP|XSN)$/.test(last.tag);
  }

  /** 사전에 있는 낱말들로 나뉘는 합성 명사인지(앞 덩어리는 2음절 이상) */
  compoundOk(w, depth = 0) {
    if (depth > 3 || w.length < 3) return false;
    for (let i = 2; i <= w.length - 1; i++) {
      const a = w.slice(0, i), b = w.slice(i);
      if (!this.spell(a)) continue;
      if (b.length === 1 ? SUFFIX1.has(b) : (this.spell(b) || this.compoundOk(b, depth + 1))) return true;
    }
    return false;
  }

  /**
   * @returns null(문제 없음) | { suggestions:string[], message, level, reason }
   */
  check(word) {
    if (this.cache.has(word)) return this.cache.get(word);
    let r;
    try { r = this.#check(word); } catch (e) { if (e instanceof OverBudget) { this.skipped = (this.skipped || 0) + 1; return null; } throw e; }
    if (this.cache.size >= this.cacheSize) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(word, r);
    return r;
  }

  #check(w) {
    if (!/^[가-힣]+$/.test(w) || w.length < 2) return null;     // 숫자·영문·한자 섞인 말은 건너뜀
    if (this.ignore.has(w) || PARTICLES.has(w)) return null;
    if (this.spell(w)) return null;

    // 0) 알려진 말 + 조사·어미(대리 명사로 확인): 법령 어휘에 있는 명사, 항에서, 아니하다고, 산입한다
    if (this.#splitOk(w)) return null;

    const res = this.kiwi.analyze(w);
    const toks = res.tokens;
    // 1) Kiwi가 표준형으로 되돌린 결과가 다르고 그것이 사전에 있으면 → 오류(됬다→됐다, 사겼다→사귀었다)
    const joined = this.kiwi.joinSent(toks.map((t) => ({ form: t.str, tag: t.tag }))).str.replace(/\s+/g, '');
    if (joined !== w && this.hsOrLex(joined) && jamoDistance(w, joined) <= 3 && !this.#allomorphOnly(w, joined)) {
      return { suggestions: [joined], message: `"${joined}"(으)로 적어야 합니다.`, level: 'error', reason: 'normalize' };
    }
    // 1-1) 형태소로 나눈 뒤 그대로 다시 붙여도 같은 꼴이고, 내용 형태소(줄기·명사)가 모두 사전에 있으면 통과
    //      (켰다, 꺼져간다, 오늘따라). 오타는 Kiwi가 다른 꼴로 되돌리므로(됬다→됐다) 여기서 걸리지 않음
    //      단, 조사·어미가 Kiwi 오타 사전의 이형태(엇→었 등, 높은 형태소 번호)로 분석되거나
    //      보조 용언 앞에 어미가 빠진 분석(되+버리)이면 통과시키지 않음
    const typoVariant = toks.some((t) => /^(E|J|XS)/.test(t.tag) && t.morphId > 150000);
    const missingEnding = toks.some((t, i) => t.tag === 'VX' && i > 0 && !/^E/.test(toks[i - 1].tag));
    if (!typoVariant && !missingEnding && joined === w && toks.length > 1 && toks.every((t) => this.morphOk(t) && (!/^(NN|MAG|XR)/.test(t.tag) || t.str.length >= 2))) return null;
    // 1-2) 어미 뒤에 붙은 보조사(관하여는, 하고는, 받아서도): 보조사를 떼고 다시 확인
    const firstJ = toks.findIndex((t, i) => i > 0 && /^J/.test(t.tag) && /^E/.test(toks[i - 1].tag) && toks.slice(i).every((x) => /^J/.test(x.tag)));
    if (firstJ > 0) {
      const stem = w.slice(0, toks[firstJ].position);
      if (stem.length >= 2 && (this.spell(stem) || this.check(stem) === null)) return null;
    }
    // 2) 명사(합성어 포함) + 조사·어미로 나누어 각각 판정
    const head = this.#nounHead(w, toks);
    if (head) {
      const noun = w.slice(0, head.end);
      const rest = w.slice(head.end);
      const nouns = head.toks.filter((t) => /^NN/.test(t.tag));
      const nounOk = this.spell(noun) || this.compoundOk(noun)
        || head.toks.every((t) => this.morphOk(t) && (t.str.length >= 2 || t.tag === 'XSN' || t.tag === 'XPN'))
        || (nouns.length >= 2 && nouns.every((t) => t.str.length >= 2) && nouns.some((t) => this.spell(t.str)));
      const restOk = !rest || this.#restOk(noun, rest);
      if (nounOk && restOk) return null;
      const whole = this.#suggest(w, toks);
      if (whole && (whole.reason === 'spacing' || jamoDistance(w, whole.suggestions[0].replace(/\s/g, '')) <= 1)) return whole;
      const split = this.#splitFix(w, noun, rest, nounOk, restOk);
      return split || whole;
    } else if (toks.length > 1 && toks.every((t) => this.morphOk(t)) && this.#predicateLooksFine(w)) {
      return null;
    }
    // 3) 사전의 비슷한 말 제안(가까운 것만)
    return this.#suggest(w, toks);
  }

  hsOrLex(w) { return this.spell(w); }

  /** 빠른 후보: 자모 한 개 고친 말 중 사전에 있는 것 */
  fastSuggest(w) {
    const key = `#${w}`;
    let v = this.sugCache.get(key);
    if (!v) {
      v = w.length <= 8 ? edits1(w).filter((c) => this.spell(c)) : [];
      this.sugCache.set(key, v);
    }
    return v;
  }

  /** Hunspell 제안(느림): 요청마다 시간 예산 안에서만 */
  suggest(w) {
    let v = this.sugCache.get(w);
    if (!v) {
      if (this.deadline && Date.now() > this.deadline) throw new OverBudget();
      v = this.hs.suggest(w);
      if (this.sugCache.size > 50000) this.sugCache.clear();
      this.sugCache.set(w, v);
    }
    return v;
  }

  /** 앞부분이 알려진 말(2음절 이상)이고 뒷부분이 조사·어미로 맞으면 통과 */
  #splitOk(w) {
    for (let i = w.length - 1; i >= 2; i--) {
      const noun = w.slice(0, i);
      if (!this.spell(noun)) continue;
      if (this.#restOk(noun, w.slice(i))) return true;
    }
    return false;
  }

  /** 명사 뒤 조사·어미가 맞는지: 대리 명사를 붙여 사전으로 확인 */
  #restOk(noun, rest) {
    if (PARTICLES.has(rest)) {
      // 받침에 맞는 조사인지(을/를, 이/가, 은/는, 과/와, 으로/로)
      const j = jongIndex(noun[noun.length - 1]);
      const pair = { 을: 1, 이: 1, 은: 1, 과: 1, 으로: 2, 이나: 1, 이며: 1, 이라도: 1, 이야: 1, 이란: 1, 이라: 1, 를: 0, 가: 0, 는: 0, 와: 0, 로: 3, 나: 0, 며: 0, 라도: 0, 야: 0, 란: 0, 라: 0 }[rest];
      if (pair === undefined) return true;
      if (pair === 1) return j > 0;
      if (pair === 0) return j === 0;
      if (pair === 2) return j > 0 && j !== 8;
      if (pair === 3) return j === 0 || j === 8;
    }
    const derivational = DERIV.test(rest);
    const j = jongIndex(noun[noun.length - 1]);
    const special = /^받/.test(rest) ? ['교육', '인정', '허가', '선고'] : /^드리|^드린|^드려|^드렸/.test(rest) ? ['말씀', '감사', '부탁'] : /^당하|^당한|^당해|^당했/.test(rest) ? ['무시', '거절', '해고'] : /^시키|^시킨|^시켜|^시켰/.test(rest) ? ['공부', '출발', '정지'] : null;
    const proxies = special || derivational
      ? [...(special || []), '공부', '사용', '연구', '과학', '조사', '정리']
      : j === 0 ? ['나무', '회의', '자료'] : j === 8 ? ['물', '규칙', '서울'] : ['책', '사람', '공원'];
    return proxies.some((p) => this.hs.spell(p + rest) || this.lexEojeol.has(p + rest));
  }

  #suggest(w, toks) {
    const fast = this.fastSuggest(w);
    if (fast.length) return { suggestions: fast.slice(0, 8), message: `"${fast[0]}"의 잘못으로 보입니다.`, level: 'error', reason: 'dictionary' };
    // 느린 Hunspell 제안은 띄어쓰기가 의심되는 긴 어절에만(짧은 말은 고유명사·전문어인 경우가 대부분)
    if (!this.thorough) {
      if (w.length < 5) return null;
      // 조사·어미 뒤에 다른 말이 바로 붙은 자리가 없으면 띄어쓰기 제안도 쓸 수 없으므로 건너뜀
      const tk = toks || this.kiwi.analyze(w).tokens;
      const inner = tk.some((t, i) => i < tk.length - 1 && /^(J|E)/.test(t.tag) && /^(N|V|M|X[PR]|IC)/.test(tk[i + 1].tag));
      if (!inner) return null;
    }
    const sugs = this.suggest(w);
    const close = sugs.filter((s) => !/\s/.test(s) && jamoDistance(w, s) <= 1);
    if (close.length) return { suggestions: close.slice(0, 5), message: `"${close[0]}"의 잘못으로 보입니다.`, level: 'error', reason: 'dictionary' };
    const spaceOnly = sugs.filter((s) => /\s/.test(s) && s.replace(/\s/g, '') === w);
    if (spaceOnly.length) {
      // 조사·어미 뒤에서만 띄어 쓰라고 함(명사+명사, 접두사, 파생어는 붙여 써도 됨)
      const ends = new Map((toks || this.kiwi.analyze(w).tokens).map((t) => [t.position + t.length, t.tag]));
      const cuts = new Set();
      for (const s of spaceOnly) {
        let k = 0;
        for (const ch of s) { if (ch === ' ') { if (/^(E|J)/.test(ends.get(k) || '')) cuts.add(k); } else k++; }
      }
      if (cuts.size) {
        let fixed = '';
        [...w].forEach((ch, i) => { if (cuts.has(i)) fixed += ' '; fixed += ch; });
        return { suggestions: [fixed], message: '띄어 써야 합니다.', level: 'error', reason: 'spacing' };
      }
    }
    const near = sugs.filter((s) => !/\s/.test(s) && jamoDistance(w, s) <= this.maxDistance);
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
    if (out[0].tag !== 'XPN' && out[0].str.length < 2 && !this.spell(nounText)) return null;
    return { toks: out, end };
  }

  #proxiesFor(noun, rest) {
    const j = jongIndex(noun[noun.length - 1]);
    return DERIV.test(rest) ? ['공부', '사용'] : j === 0 ? ['나무'] : j === 8 ? ['물'] : ['책'];
  }

  #splitFix(w, noun, rest, nounOk, restOk) {
    const nounCands = nounOk ? [noun] : (this.fastSuggest(noun).length || !this.thorough ? this.fastSuggest(noun) : this.suggest(noun).filter((s) => !/\s/.test(s) && jamoDistance(noun, s) <= 1)).slice(0, 4);
    let restCands = [rest];
    if (rest && !restOk) {
      restCands = [];
      for (const p of this.#proxiesFor(noun, rest)) {
        const cands = this.fastSuggest(p + rest);
        for (const s of (cands.length || !this.thorough ? cands : this.suggest(p + rest))) {
          if (s.startsWith(p) && !/\s/.test(s) && jamoDistance(rest, s.slice(p.length)) <= 2) restCands.push(s.slice(p.length));
        }
        if (restCands.length) break;
      }
      restCands = restCands.slice(0, 3);
    }
    const combos = [];
    for (const n of nounCands) for (const r of restCands) {
      const c = n + r;
      if (c !== w && jamoDistance(w, c) <= 3 && (this.spell(c) || (n === noun && nounOk) || this.#splitOk(c))) combos.push(c);
    }
    if (!combos.length) return null;
    return { suggestions: [...new Set(combos)].slice(0, 5), message: `"${combos[0]}"의 잘못으로 보입니다.`, level: 'error', reason: 'dictionary' };
  }

  /** 명사로 시작하지 않는 말(부사·용언): 사전에 없으면 대부분 오류지만, 가까운 제안이 없으면 넘어감 */
  #predicateLooksFine(w) {
    if (this.fastSuggest(w).length) return false;
    if (!this.thorough) return true;
    const sugs = this.suggest(w).filter((s) => jamoDistance(w, s.replace(/\s/g, '')) <= this.maxDistance);
    return sugs.length === 0;
  }

  // 하여→해, 되어→돼 같은 준말 차이만 있는 경우는 오류가 아님
  #allomorphOnly(a, b) {
    const norm = (s) => s.replace(/하여/g, '해').replace(/되어/g, '돼').replace(/하였/g, '했').replace(/되었/g, '됐');
    return norm(a) === norm(b);
  }
}
