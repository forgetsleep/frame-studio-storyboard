#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
(cd backend && mvn package -DskipTests)
cd frontend
npm run build
echo "将打开四个账号窗口和两个独立访客窗口，使用临时数据库和上传目录。"
node tests/browser4d1.mjs --shares "${1:---manual}"
