// 한글 자모 처리
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

export const isSyllable = (ch) => {
  const c = ch.charCodeAt(0);
  return c >= 0xac00 && c <= 0xd7a3;
};
export const hasHangul = (s) => /[가-힣]/.test(s);

/** 받침 번호(0이면 받침 없음, 8은 ㄹ, 4는 ㄴ) */
export function jongIndex(ch) {
  if (!ch || !isSyllable(ch)) return -1;
  return (ch.charCodeAt(0) - 0xac00) % 28;
}

export function decompose(str) {
  const out = [];
  for (const ch of str) {
    if (!isSyllable(ch)) { out.push(ch); continue; }
    const c = ch.charCodeAt(0) - 0xac00;
    out.push(CHO[Math.floor(c / 588)], JUNG[Math.floor((c % 588) / 28)]);
    if (c % 28) out.push(JONG[c % 28]);
  }
  return out;
}

/** 자모 단위 편집 거리 */
export function jamoDistance(a, b) {
  const A = decompose(a), B = decompose(b);
  const dp = Array.from({ length: A.length + 1 }, (_, i) => [i, ...new Array(B.length).fill(0)]);
  for (let j = 1; j <= B.length; j++) dp[0][j] = j;
  for (let i = 1; i <= A.length; i++) {
    for (let j = 1; j <= B.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    }
  }
  return dp[A.length][B.length];
}

/** 어절(공백으로 나뉜 덩어리) 목록과 위치. 앞뒤 문장부호는 떼어 낸 핵심 낱말도 함께 */
export function words(text) {
  const out = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(text))) {
    const raw = m[0];
    const lead = raw.match(/^[("'“‘「『《〈\[{<·ㆍ,]+/u)?.[0].length || 0;
    const trail = raw.slice(lead).match(/[)"'”’」』》〉\]}>.,;:!?…·ㆍ~]+$/u)?.[0].length || 0;
    const core = raw.slice(lead, raw.length - trail);
    if (core) out.push({ start: m.index + lead, end: m.index + raw.length - trail, word: core, raw, rawStart: m.index });
  }
  return out;
}
