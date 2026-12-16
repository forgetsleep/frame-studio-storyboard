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
echo "将打开四个隔离账号窗口，项目负责人窗口打开 AI 分镜，使用临时数据库和上传目录。"
node tests/browser4d1.mjs --starter "${1:---manual}"
