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
    node tests/muse-10a.mjs
    node tests/muse-10b.mjs
    node tests/muse-9e1.mjs
    node tests/muse-9e2.mjs
    node tests/muse-9d.mjs
    node tests/muse-9d2.mjs
    node tests/muse-9b.mjs
    node tests/muse-9c.mjs
    node tests/studio9b.mjs
    exit 0
  fi
  sleep 1
done
exit 1
