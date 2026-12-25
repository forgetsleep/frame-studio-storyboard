#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
for tool in java mvn node npm curl lsof; do
  command -v "$tool" >/dev/null || { echo "缺少 $tool"; exit 1; }
done
java -version
node -v
mvn -v
if [[ -f .env ]]; then
  set -a
  source .env
  set +a
fi
case "${SPRING_PROFILES_ACTIVE:-default}" in
  mysql) : "${DB_URL:?请配置数据库地址}" "${DB_USERNAME:?请配置数据库账号}" "${DB_PASSWORD:?请配置数据库密码}" ;;
  default) ;;
  *) echo "仅支持 default 或 mysql"; exit 1 ;;
esac
# 本地个人创作默认使用已安装的 Ollama。显式配置始终优先。
if [[ -z "${APP_AI_PROVIDER:-}" && -z "${AI_CHAT_URL:-}" ]] && command -v ollama >/dev/null; then
  if ! curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
    ollama serve >storage/ollama.log 2>&1 &
    sleep 2
  fi
  export APP_AI_PROVIDER=ollama AI_MODEL="${AI_MODEL:-qwen3:4b}"
fi
for port in 18950 5200; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then
    echo "端口 $port 正在使用，未停止任何服务。"
    exit 1
  fi
done
mkdir -p storage
export APP_AI_LOCAL_DRAWING="${APP_AI_LOCAL_DRAWING:-true}"
ai="$HOME/FrameStudioAI"
if [[ "$APP_AI_LOCAL_DRAWING" == true && -x "$ai/venv/bin/python" && -f "$ai/ComfyUI/models/checkpoints/sd_xl_base_1.0.safetensors" ]] &&
   ! lsof -nP -iTCP:8188 -sTCP:LISTEN >/dev/null; then
  (cd "$ai" && exec venv/bin/python -u ComfyUI/main.py --listen 127.0.0.1 --port 8188 --fp32-vae) >storage/comfy.log 2>&1 &
fi
# 首次启动 4D-1 前，保留默认 H2 文件与素材的离线副本。失败则不启动升级。
if [[ "${SPRING_PROFILES_ACTIVE:-default}" == default && -f storage/frame.mv.db &&
      ! -e storage/.4d1-ready && -z "${SPRING_DATASOURCE_URL:-}" ]]; then
  if lsof storage/frame.mv.db >/dev/null 2>&1; then
    echo "绘镜数据库仍在使用，请先停止原实例"
    exit 1
  fi
  mkdir -p backups
  snapshot=$(mktemp -d "$root/backups/pre-4D1.XXXXXX")
  cp -p storage/frame.mv.db "$snapshot/"
  cmp storage/frame.mv.db "$snapshot/frame.mv.db"
  uploads=${UPLOAD_DIR:-../storage/uploads}
  [[ "$uploads" == /* ]] || uploads="$root/backend/$uploads"
  if [[ -d "$uploads" ]]; then cp -Rp "$uploads" "$snapshot/uploads"; fi
  echo "升级前离线副本已保存到 $snapshot"
fi
(cd frontend && { [[ -x node_modules/.bin/vite ]] || npm ci; })
(cd backend && mvn package -DskipTests)
backend=""
frontend=""
cleanup() {
  if [[ -n "$frontend" ]]; then kill "$frontend" 2>/dev/null || true; fi
  if [[ -n "$backend" ]]; then kill "$backend" 2>/dev/null || true; fi
}
trap cleanup EXIT
trap 'exit 0' INT TERM
echo $$ > storage/launcher.pid
(cd backend && exec java -jar "$root/backend/target/video-workflow-0.6.0.jar" --server.port=18950 --server.address=127.0.0.1 --server.servlet.session.cookie.name=FRAMESESSION) &
backend=$!
for i in {1..90}; do
  kill -0 "$backend" || exit 1
  if curl -fsS --max-time 2 http://127.0.0.1:18950/api/auth/setup 2>/dev/null | grep -q needsSetup; then
    if [[ "${SPRING_PROFILES_ACTIVE:-default}" == default ]]; then touch storage/.4d1-ready; fi
    (cd frontend && exec node "$root/frontend/node_modules/vite/bin/vite.js" --strictPort) &
    frontend=$!
    echo "绘镜 http://127.0.0.1:5200/  请保留窗口，按 Ctrl+C 停止"
    while kill -0 "$backend" && kill -0 "$frontend"; do sleep 1; done
    exit 0
  fi
  sleep 1
done
echo "后端启动超时"
exit 1
