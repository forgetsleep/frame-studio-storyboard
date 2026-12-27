#!/bin/bash
# Use only in a source-only test copy. Build and run with an isolated database.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ! -e .env && ! -e storage/frame.mv.db ]] || { echo "请在无业务数据的测试副本执行"; exit 1; }
for port in 18959 5270; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then echo "端口占用 $port"; exit 1; fi
done
out=$(mktemp -d)
echo "验证日志 $out"
(cd backend && mvn -o package -DskipTests >"$out/package.log")
(cd frontend && npm run build >"$out/build.log")
(cd backend && exec java -jar target/video-workflow-0.6.0.jar --spring.profiles.active=default --server.address=127.0.0.1 --server.port=18959 '--spring.datasource.url=jdbc:h2:mem:studio9b;MODE=MySQL' --app.upload-dir="$out/uploads" --app.cors-origins=http://127.0.0.1:5270 >"$out/java.log" 2>&1) &
j=$!
v=""
cleanup(){ if [[ -n "$v" ]];then kill "$v" 2>/dev/null || true; fi; kill "$j" 2>/dev/null || true; }
trap cleanup EXIT
trap 'exit 1' INT TERM
cd frontend
(cd . && exec node --input-type=module -e 'import {preview} from "vite"; await preview({configFile:false,preview:{host:"127.0.0.1",strictPort:true,port:5270,proxy:{"/api":"http://127.0.0.1:18959"}}})' >"$out/web.log" 2>&1) &
v=$!
for i in {1..60};do
  kill -0 "$j" && kill -0 "$v" || exit 1
  if curl -fsS http://127.0.0.1:5270/api/auth/setup 2>/dev/null |grep -q '"needsSetup":true'; then
    export FRAME_ISOLATED_TEST=yes FRAME_BROWSER_CHANNEL=chrome FRAME_SHOT_DIR="$out/screens"
    mkdir -p "$FRAME_SHOT_DIR"
    run_group(){
      for test in "$@";do
        if node "tests/$test.mjs" >"$out/$test.txt" 2>&1;then echo "OK $test";else echo "FAIL $test"; touch "$out/failed";fi
      done
    }
    run_group muse-104 muse-102 muse-103 muse-105 muse-106 studio9b muse-9d2 muse-9e1 muse-9e2 muse-9b muse-9c muse-101b muse-9d muse-10a muse-10b
    [[ ! -e "$out/failed" ]]
    exit 0
  fi
  sleep 1
done
exit 1
