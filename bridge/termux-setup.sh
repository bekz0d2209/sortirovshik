#!/data/data/com.termux/files/usr/bin/bash
# Установка моста «Сортировщик» в Termux (Android).
# Внутри Termux ставится Debian (proot), а в нём официальные Claude Code и Codex.
# Запуск:  curl -fsSL https://raw.githubusercontent.com/bekz0d2209/sortirovshik/main/bridge/termux-setup.sh | bash
set -e
REPO=https://raw.githubusercontent.com/bekz0d2209/sortirovshik/main/bridge
echo "== 1/4 Пакеты Termux =="
pkg update -y >/dev/null 2>&1 || true
pkg install -y proot-distro curl termux-api >/dev/null 2>&1 || pkg install -y proot-distro curl

echo "== 2/4 Debian (один раз, ~300 МБ) =="
proot-distro list 2>/dev/null | grep -q "debian.*installed" || [ -d "$PREFIX/var/lib/proot-distro/installed-rootfs/debian" ] || proot-distro install debian

echo "== 3/4 Node.js, poppler, Claude Code, Codex =="
proot-distro login debian -- bash -c '
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl ca-certificates poppler-utils nodejs npm >/dev/null
npm i -g --silent @anthropic-ai/claude-code @openai/codex
CC=$(npm root -g)/@anthropic-ai/claude-code
claude --version >/dev/null 2>&1 || node "$CC/install.cjs"
mkdir -p /root/sortbridge
curl -fsSL '"$REPO"'/bridge.js -o /root/sortbridge/bridge.js
echo "Claude Code: $(claude --version 2>&1 | head -1)"
echo "Codex:       $(codex --version 2>&1 | head -1)"
'

echo "== 4/4 Команды =="
cat > "$PREFIX/bin/sortbridge" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
termux-wake-lock 2>/dev/null || true
exec proot-distro login debian -- node /root/sortbridge/bridge.js "$@"
EOF
cat > "$PREFIX/bin/sort-login-claude" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
echo "Откроется Claude Code. Если не предложит вход сам — введите /login, выберите «Claude account with subscription»,"
echo "откройте ссылку в браузере, войдите и вставьте код обратно. Затем /exit."
exec proot-distro login debian -- claude
EOF
cat > "$PREFIX/bin/sort-login-gpt" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
echo "Откройте ссылку, войдите в ChatGPT и введите показанный код."
exec proot-distro login debian -- codex login --device-auth
EOF
cat > "$PREFIX/bin/sort-update" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
proot-distro login debian -- bash -c 'npm i -g --silent @anthropic-ai/claude-code@latest @openai/codex@latest; curl -fsSL https://raw.githubusercontent.com/bekz0d2209/sortirovshik/main/bridge/bridge.js -o /root/sortbridge/bridge.js'
echo "Обновлено"
EOF
chmod +x "$PREFIX/bin/sortbridge" "$PREFIX/bin/sort-login-claude" "$PREFIX/bin/sort-login-gpt" "$PREFIX/bin/sort-update"

echo
echo "✅ Готово. Дальше:"
echo "   sort-login-claude   — войти в Claude (подписка Pro/Max)"
echo "   sort-login-gpt      — войти в ChatGPT (подписка Plus/Pro)"
echo "   sortbridge          — запустить мост (держите Termux открытым в фоне)"
