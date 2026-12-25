#!/bin/bash
# 11.1 VM 隔离验证：后端 18959 临时内存 H2 + 前端 5270 生产构建预览，串行跑指定浏览器测试。
# 用法: bash scripts/verify-111.sh [日志目录] [测试名...]   例: bash scripts/verify-111.sh /tmp/v111 muse-111 muse-9b
# 仅在无业务数据的独立副本运行；不连接正式 5200/18950。
set -uo pipefail
cd "$(dirname "$0")/.."
[[ ! -e .env && ! -e storage/frame.mv.db ]] || { echo "请在无业务数据的测试副本执行"; exit 1; }
export JAVA_HOME="${JAVA_HOME:-$HOME/workspace/tools/jdk-21.0.13.1+2}"
export PATH="$JAVA_HOME/bin:$HOME/workspace/tools/apache-maven-3.9.9/bin:$PATH"
out="${1:-$(mktemp -d /tmp/verify111-XXXXXX)}"; shift || true
tests=("$@"); [[ ${#tests[@]} -eq 0 ]] && tests=(muse-111)
mkdir -p "$out/screens"
echo "验证日志 $out 测试: ${tests[*]}"
for port in 18959 5270; do
  if python3 -c "import socket,sys; s=socket.socket(); sys.exit(0 if s.connect_ex(('127.0.0.1',$port))==0 else 1)"; then echo "端口占用 $port"; exit 1; fi
done
if [[ "${SKIP_BUILD:-}" != "1" ]]; then
  # VM 离线缺 spring-boot repackage 插件依赖（tomlj），改 test-compile + classpath 启动主类（与 9D 起做法一致）
  (cd backend && mvn -o -q -Dmaven.repo.local="$HOME/.m2/repository" test-compile >"$out/package.log" 2>&1) || { echo "后端编译失败，见 $out/package.log"; tail -n 20 "$out/package.log"; exit 1; }
  (cd frontend && npm run build >"$out/build.log" 2>&1) || { echo "前端构建失败，见 $out/build.log"; tail -n 20 "$out/build.log"; exit 1; }
fi
cp=$(python3 - "$HOME/.m2/repository" <<'PY'
import os, re, sys
best = {}
for root, _, files in os.walk(sys.argv[1]):
    for f in files:
        if not f.endswith(".jar") or "sources" in f or "javadoc" in f: continue
        parts = root.split(os.sep)
        artifact, version = parts[-2], parts[-1]
        key = (os.sep.join(parts[:-1]))
        def vk(v): return [int(x) if x.isdigit() else x for x in re.split(r"[.\-]", v)]
        if key not in best or vk(version) > vk(best[key][0]): best[key] = (version, os.path.join(root, f))
print(":".join(sorted(v[1] for v in best.values())))
PY
)
java -cp "backend/target/classes:backend/src/main/resources:$cp" com.videoworkflow.WorkflowApplication --spring.profiles.active=default --server.address=127.0.0.1 --server.port=18959 \
  '--spring.datasource.url=jdbc:h2:mem:studio111;MODE=MySQL' --app.upload-dir="$out/uploads" \
  --app.cors-origins=http://127.0.0.1:5270 >"$out/java.log" 2>&1 &
j=$!
(cd frontend && exec node --input-type=module -e 'import {preview} from "vite"; await preview({configFile:false,preview:{host:"127.0.0.1",strictPort:true,port:5270,proxy:{"/api":"http://127.0.0.1:18959"}}})' >"$out/web.log" 2>&1) &
v=$!
cleanup(){ kill "$v" "$j" 2>/dev/null || true; }
trap cleanup EXIT
for i in $(seq 1 90); do
  kill -0 "$j" 2>/dev/null && kill -0 "$v" 2>/dev/null || { echo "服务提前退出"; tail -n 20 "$out/java.log" "$out/web.log"; exit 1; }
  if curl -fsS http://127.0.0.1:5270/api/auth/setup 2>/dev/null | grep -q '"needsSetup":true'; then
    export FRAME_ISOLATED_TEST=yes FRAME_SHOT_DIR="$out/screens"
    export FRAME_BROWSER_PATH="${FRAME_BROWSER_PATH:-$HOME/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome}"
    fail=0
    for t in "${tests[@]}"; do
      if (cd frontend && timeout 900 node "tests/$t.mjs") >"$out/$t.txt" 2>&1; then echo "OK $t"; else echo "FAIL $t"; fail=1; fi
      grep -E "^(PASS|FAIL)" "$out/$t.txt" || true
    done
    exit $fail
  fi
  sleep 1
done
echo "服务启动超时"; tail -n 20 "$out/java.log"; exit 1
