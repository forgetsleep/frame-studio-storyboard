#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
for port in 15204 19874; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then
    echo "端口 $port 正被占用，已取消验收。"
    exit 1
  fi
done
(cd backend && mvn package -DskipTests)
cd frontend
npm run build
echo '输入 1 进行手动验收，输入 2 自动检查并截图。'
read -r choice
case "$choice" in
  1) node tests/browser4cr.mjs --manual ;;
  2) node tests/browser4cr.mjs ;;
  *) echo '已取消。' ;;
esac
