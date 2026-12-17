# 제3자 구성 요소와 라이선스

이 엔진은 아래 오픈소스를 수정하지 않고 사용합니다. 배포(오프라인 묶음 포함) 시 이 파일과 각 패키지의 라이선스 파일(`node_modules/*/LICENSE*`)을 함께 둡니다.

| 구성 요소 | 용도 | 라이선스 | 출처 |
|---|---|---|---|
| Kiwi (`kiwi-nlp` 0.26.0, WebAssembly) | 형태소 분석, 띄어쓰기 교정 | Apache License 2.0 | https://github.com/bab2min/Kiwi |
| Kiwi 언어 모델 (`kiwi_model_v0.26.0_base`) | Kiwi 분석용 모델 파일(`models/kiwi`) | Apache License 2.0 (Kiwi 저장소 배포물) | https://github.com/bab2min/Kiwi/releases |
| hunspell-asm 4.0.2 | Hunspell의 WebAssembly 바인딩 | MIT | https://github.com/kwonoj/hunspell-asm |
| Hunspell (hunspell-asm에 포함) | 맞춤법 사전 엔진 | MPL 1.1 / GPL 2.0 / LGPL 2.1 중 선택 | https://github.com/hunspell/hunspell |
| hunspell-dict-ko 0.6.1 (`hunspell-dict-ko` 0.1.0 패키지) | 한국어 맞춤법 사전 | MPL 1.1 / GPL 2.0 / LGPL 2.1 중 선택 | https://github.com/spellcheck-ko/hunspell-dict-ko |

- Hunspell과 한국어 사전은 **MPL 1.1** 조건을 선택해 사용합니다. 원본 파일을 수정하지 않았으며, 수정할 경우 해당 파일의 소스를 같은 라이선스로 공개해야 합니다.
- 기관 사전(`dict/`)과 이 저장소의 코드(`src/`, `server/`, `scripts/`, `test/`)는 위 구성 요소와 별개의 저작물입니다.
