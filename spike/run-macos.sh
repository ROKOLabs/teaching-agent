#!/usr/bin/env bash
# M0 spike, macOS checks. Run from the repo root on a Mac with a signed-in `claude` CLI and Node 20+:
#   bash spike/run-macos.sh > m0-macos.txt 2>&1
# Paste m0-macos.txt back into the session. The script cleans up after itself.
set -u
echo "== versions"; sw_vers 2>/dev/null; node --version; claude --version; git --version

echo "== node visible to GUI apps (Cursor/Claude Desktop started from the Dock)"
echo "shell PATH node: $(command -v node)"
echo "launchctl PATH: $(launchctl getenv PATH || echo '<unset>')"
for p in /usr/local/bin/node /opt/homebrew/bin/node; do [ -x "$p" ] && echo "found $p"; done
[ -d "$HOME/.nvm" ] && echo "nvm installed: GUI apps usually do NOT see nvm's node"

echo "== git credentials for private GitHub marketplace"
git config --show-origin --get-all credential.helper || echo "no credential.helper"
ssh -T -o BatchMode=yes git@github.com 2>&1 | head -1
command -v gh >/dev/null && gh auth status 2>&1 | head -4

echo "== automated matrix (--plugin-dir)"
node spike/run-auto.mjs --only repo-root,subdir,non-git,worktree,path-with-spaces,hard-kill,skill-manual-namespaced

echo "== private marketplace install"
claude plugin marketplace add ROKOLabs/teaching-agent#spike/marketplace
claude plugin install learning-probe@teaching-spike --scope user -y
claude plugin list
node spike/run-auto.mjs --installed --only repo-root
claude plugin uninstall learning-probe@teaching-spike
claude plugin marketplace remove teaching-spike
rm -rf "$HOME/.roko-learning-spike"
echo "== done"
