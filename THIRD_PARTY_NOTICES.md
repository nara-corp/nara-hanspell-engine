# 제3자 구성 요소와 라이선스

이 엔진은 아래 오픈소스를 **수정하지 않고** 사용합니다. 배포할 때(오프라인 묶음 포함) 이 파일, `licenses/` 폴더, 각 패키지의 라이선스 파일(`node_modules/*/LICENSE*`)을 함께 둡니다. `npm run pack:offline`은 이것들을 자동으로 넣습니다.

| 구성 요소 | 용도 | 라이선스 | 원문 |
|---|---|---|---|
| Kiwi 0.26.0 (`kiwi-nlp`, WebAssembly) | 형태소 분석, 띄어쓰기 교정 | Apache License 2.0 | `licenses/Kiwi-LICENSE.txt`, `licenses/Kiwi-NOTICE.txt` |
| Kiwi 언어 모델 `kiwi_model_v0.26.0_base` | `models/kiwi` | Apache License 2.0 (Kiwi와 동일) | 같음 |
| Kiwi에 함께 링크된 라이브러리 | Eigen(MPL-2.0), cpp-btree·streamvbyte(Apache-2.0), cpuinfo(BSD-2), mimalloc·nlohmann/json(MIT) | 각 라이선스 | `licenses/Kiwi-NOTICE.txt` |
| hunspell-asm 4.0.2 | Hunspell WebAssembly 바인딩 | MIT | `node_modules/hunspell-asm/LICENSE` |
| Hunspell (hunspell-asm에 포함) | 맞춤법 사전 엔진 | MPL 1.1 / GPL 2.0 / LGPL 2.1 중 **MPL 1.1 선택** | `licenses/Hunspell-license.txt`, `licenses/Hunspell-COPYING.MPL.txt` |
| Emscripten 런타임 (WebAssembly 파일에 포함) | wasm 실행 지원 코드 | MIT / University of Illinois NCSA | `licenses/Emscripten-LICENSE.txt` |
| emscripten-wasm-loader 3.0.3 | wasm 불러오기 | MIT | `licenses/emscripten-wasm-loader-LICENSE.txt` |
| getroot, nanoid, normalize-path, unixify | 보조 패키지 | MIT | 각 패키지 폴더 |
| remove-trailing-separator / tslib | 보조 패키지 | ISC / 0BSD | 각 패키지 폴더 |
| hunspell-dict-ko 0.6.1 (npm `hunspell-dict-ko` 0.1.0) | 한국어 맞춤법 사전 | 코드와 일부 사전: MPL 1.1 / GPL 2.0 / LGPL 2.1 중 **MPL 1.1 선택**. 나머지 사전 데이터: **CC BY 4.0** | `node_modules/hunspell-dict-ko/LICENSE*` |
| Node.js 22 (`--with-node` 묶음의 node.exe) | 실행 환경 | MIT 및 포함 구성 요소 라이선스 | `licenses/Node.js-LICENSE.txt` |

## 출처 표시(CC BY 4.0)

한국어 맞춤법 사전의 일부 낱말 데이터는 다음 저작물을 이용했습니다.

> 한국어 맞춤법 사전(hunspell-dict-ko) — © 2008-2017 spellcheck-ko contributors, https://github.com/spellcheck-ko/hunspell-dict-ko — Creative Commons Attribution 4.0 International (https://creativecommons.org/licenses/by/4.0/). 원본을 변경하지 않고 사용함.

## 학습 데이터

Kiwi 모델은 국립국어원의 21세기 세종계획 말뭉치와 모두의 말뭉치로 학습되었습니다. 모델에는 말뭉치 원문이 들어 있지 않으며 원문을 재구성할 수 없습니다(Kiwi NOTICE). 말뭉치 원문은 이 엔진에 포함되어 있지 않습니다.

## 이 저장소의 저작물

기관 사전(`dict/`)과 코드(`src/`, `server/`, `scripts/`, `test/`)는 위 구성 요소와 별개로 nara-corp가 작성한 것입니다.
