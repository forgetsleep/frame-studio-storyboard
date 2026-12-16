#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
pid=$(cat storage/launcher.pid 2>/dev/null || true)
if [[ "$pid" =~ ^[0-9]+$ ]] && [[ "$(ps -p "$pid" -o command=)" == "/bin/bash $PWD/scripts/start.sh" ]]; then
  kill -TERM "$pid"
  echo "已通知绘镜停止"
else
  echo "没有找到本工程启动的进程"
fi
