#!/bin/bash
# 9E 隔离回归验证：后端 18959（内存 H2、临时上传目录、classpath 启动主类）+ 前端 5270。
# 仅在源码副本执行，禁止正式端口 5200/18950。
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ! -e .env && ! -e storage/frame.mv.db ]] || { echo "请在无业务数据的测试副本执行"; exit 1; }
for port in 18959 5270; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then echo "端口占用 $port"; exit 1; fi
done
export JAVA_HOME=/home/hatch/workspace/tools/jdk-21.0.13.1+2
export PATH="$JAVA_HOME/bin:/home/hatch/workspace/tools/apache-maven-3.9.9/bin:$PATH"
out=$(mktemp -d)
echo "验证日志 $out"
(cd backend && mvn -o -Dmaven.repo.local=/home/hatch/.m2/repository test-compile >"$out/compile.log" 2>&1)
(cd frontend && npm run build >"$out/build.log" 2>&1)
# classpath：~/.m2 全部 jar 按构件去重取最高语义版本，antlr 固定 4.13.0。
CP="$(pwd)/backend/target/classes"
CP="$CP:$(python3 - "$HOME/.m2/repository" <<'PY'
import os, re, sys
from collections import defaultdict
root = sys.argv[1]
best = {}
for dirpath, _, files in os.walk(root):
    for f in files:
        if not f.endswith(".jar") or f.endswith("-sources.jar") or f.endswith("-javadoc.jar"):
            continue
        m = re.match(r"(.+)-([0-9][0-9A-Za-z.\-+]*)\.jar$", f)
        if not m:
            continue
        name, ver = m.group(1), m.group(2)
        if name == "antlr4-runtime":
            ver = "4.13.0" if os.path.exists(os.path.join(dirpath, "antlr4-runtime-4.13.0.jar")) else ver
        key = os.path.join(os.path.dirname(dirpath), name)
        def semver(v):
            parts = []
            for p in re.split(r"[.\-+]", v):
                parts.append((0, int(p), "") if p.isdigit() else (1, 0, p))
            return parts
        cur = best.get(key)
        cand = os.path.join(dirpath, f)
        if cur is None or semver(ver) > semver(cur[0]):
            best[key] = (ver, cand)
print(":".join(v[1] for v in best.values()))
PY
)"
(cd backend && exec java -cp "$CP" com.videoworkflow.WorkflowApplication --spring.profiles.active=default --server.address=127.0.0.1 --server.port=18959 '--spring.datasource.url=jdbc:h2:mem:studio9e1;MODE=MySQL' --app.upload-dir="$out/uploads" --app.cors-origins=http://127.0.0.1:5270 >"$out/java.log" 2>&1) &
j=$!
v=""
cleanup(){ if [[ -n "$v" ]];then kill "$v" 2>/dev/null || true; fi; kill "$j" 2>/dev/null || true; }
trap cleanup EXIT
trap 'exit 1' INT TERM
cd frontend
(cd . && exec node --input-type=module -e 'import {preview} from "vite"; await preview({configFile:false,preview:{host:"127.0.0.1",strictPort:true,port:5270,proxy:{"/api":"http://127.0.0.1:18959"}}})' >"$out/web.log" 2>&1) &
v=$!
for i in {1..90};do
  kill -0 "$j" && kill -0 "$v" || { echo "服务启动失败，见 $out"; exit 1; }
  if curl -fsS http://127.0.0.1:5270/api/auth/setup 2>/dev/null |grep -q '"needsSetup":true'; then
    export FRAME_ISOLATED_TEST=yes FRAME_BROWSER_PATH="$HOME/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome" FRAME_SHOT_DIR="$out/screens"
    mkdir -p "$FRAME_SHOT_DIR"
    node tests/muse-9e2.mjs
    node tests/muse-9e1.mjs
    node tests/muse-9b.mjs
    node tests/muse-9c.mjs
    node tests/muse-9d.mjs
    node tests/muse-9d2.mjs
    echo studio9b-skip-vm-no-chrome
    exit 0
  fi
  sleep 1
done
echo "服务未就绪，见 $out"; exit 1
