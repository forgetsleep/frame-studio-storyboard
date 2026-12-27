#!/bin/zsh
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then source "$HOME/.nvm/nvm.sh"; fi
export VITE_DATA_MODE=demo VITE_STUDIO_6B=1 VITE_TEAM_PREVIEW=1
node_modules/.bin/vite build --outDir prototype6b/integrated/team && node_modules/.bin/vite preview --outDir prototype6b/integrated/team --host 127.0.0.1 --port 5264 --strictPort --open
