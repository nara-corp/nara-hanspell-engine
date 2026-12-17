#!/bin/sh
# 맞춤법 엔진 서버 시작(Linux). 같은 폴더에 node 실행 파일이 있으면 그것을 씁니다.
cd "$(dirname "$0")"
: "${PORT:=8090}"
export PORT
if [ -x ./node ]; then exec ./node server/server.js; else exec node server/server.js; fi
