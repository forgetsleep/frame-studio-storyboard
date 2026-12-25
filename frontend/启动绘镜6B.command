#!/bin/zsh
cd "${0:A:h}/prototype6b"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then source "$HOME/.nvm/nvm.sh"; fi
../node_modules/.bin/vite build && ../node_modules/.bin/vite preview --host 127.0.0.1 --port 5262 --strictPort --open
