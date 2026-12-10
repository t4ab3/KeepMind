#!/bin/bash
# KeepMind on macOS: setup from scratch — the app and the Claude Code skill.
# Start it from Terminal:  bash install.command   (or double-click it once it is executable).
# Node.js, if missing, is downloaded to the "tools" folder next to this file; nothing is installed
# system-wide and no administrator password is needed. Run it again at any time to update:
# the app is rebuilt from the current code, your notes are not touched.
#
#   --app-only        only build and install the app
#   --skill-only      only install the Claude Code skill (the app must already be installed)
#   --force-portable  for testing: ignore Node.js already installed on this Mac
#   --quiet           no questions, nothing is opened; the Claude Code rule is not added

set -u -o pipefail
APP_STEP=1; SKILL_STEP=1; FORCE_PORTABLE=0; QUIET=0
for a in "$@"; do
  case "$a" in
    --app-only) SKILL_STEP=0 ;;
    --skill-only) APP_STEP=0 ;;
    --force-portable) FORCE_PORTABLE=1 ;;
    --quiet) QUIET=1 ;;
  esac
done

ROOT="$(cd "$(dirname "$0")" && pwd)"
TOOLS="$ROOT/tools"
SKILL_DIR="$HOME/.claude/skills/keepmind"
CLAUDE_MD="$HOME/.claude/CLAUDE.md"
BUNDLE_ID="local.keepmind.app"

C='\033[36m'; G='\033[32m'; Y='\033[33m'; R='\033[31m'; N='\033[0m'
# messages go to stderr: functions that find Node.js return the path on stdout
step() { printf "\n${C}[%s/5] %s${N}\n" "$1" "$2" >&2; }
ok() { printf "${G}  OK  %s${N}\n" "$1" >&2; }
info() { printf "      %s\n" "$1" >&2; }
warn() { printf "${Y}  !!  %s${N}\n" "$1" >&2; }
fail() {
  printf "\n${R}ОШИБКА: %s${N}\n" "$1" >&2
  echo "Исправьте причину и запустите install.command ещё раз." >&2
  [ "$QUIET" = 1 ] || read -r -p "Нажмите Enter, чтобы закрыть окно…" _
  exit 1
}
sha256() { shasum -a 256 "$1" | awk '{print $1}'; }
ask_yes() { [ "$QUIET" = 1 ] && return 1; read -r -p "      $1 (Y/n) " answer; [[ ! "$answer" =~ ^[nNнНтТ] ]]; }

[ "$(uname -s)" = "Darwin" ] || fail "KeepMind собирается только на macOS."
case "$(uname -m)" in
  arm64) NODE_ARCH=arm64 ;;
  x86_64) NODE_ARCH=x64 ;;
  *) fail "Неизвестный процессор: $(uname -m)." ;;
esac

# files from a downloaded zip carry the quarantine flag: without this macOS refuses to run the scripts
xattr -dr com.apple.quarantine "$ROOT" 2>/dev/null
chmod +x "$ROOT/install.command" "$ROOT/scripts/build-mac.sh" "$ROOT/skill/keepmind/km" 2>/dev/null

# ---------------------------------------------------------------- Node.js
test_node() {
  local v
  v=$("$1" --version 2>/dev/null) || return 1
  [[ "$v" =~ ^v([0-9]+)\. ]] && [ "${BASH_REMATCH[1]}" -ge 20 ]
}

find_node() {
  local d n
  for d in "$TOOLS"/node-v*-darwin-"$NODE_ARCH"; do
    [ -x "$d/bin/node" ] && test_node "$d/bin/node" && { echo "$d/bin"; return 0; }
  done
  [ "$FORCE_PORTABLE" = 1 ] && return 1
  n=$(command -v node 2>/dev/null) || return 1
  test_node "$n" && [ -x "$(dirname "$n")/npm" ] && { dirname "$n"; return 0; }
  return 1
}

install_node() {
  # the current LTS release from nodejs.org, checked against the published SHA-256
  local version name file want
  mkdir -p "$TOOLS"
  # index.json has one release per line, newest first
  version=$(curl -L --fail --silent https://nodejs.org/dist/index.json | grep '"lts":"' | grep "osx-$NODE_ARCH-tar" | head -1 | sed -E 's/.*"version":"([^"]+)".*/\1/')
  [[ "$version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Не удалось узнать актуальную версию Node.js на nodejs.org. Проверьте интернет."
  name="node-$version-darwin-$NODE_ARCH"
  file="$TOOLS/$name.tar.gz"
  info "Скачиваю Node.js $version"
  curl -L --fail --silent --show-error --retry 3 -o "$file" "https://nodejs.org/dist/$version/$name.tar.gz" || fail "Не удалось скачать Node.js."
  want=$(curl -L --fail --silent "https://nodejs.org/dist/$version/SHASUMS256.txt" | awk -v f="$name.tar.gz" '$2 == f {print $1}')
  if [ -z "$want" ] || [ "$(sha256 "$file")" != "$want" ]; then rm -f "$file"; fail "Контрольная сумма Node.js не совпала. Файл удалён."; fi
  tar -xzf "$file" -C "$TOOLS" || fail "Не удалось распаковать Node.js."
  rm -f "$file"
  test_node "$TOOLS/$name/bin/node" || fail "Скачанный Node.js не запускается."
  echo "$TOOLS/$name/bin"
}

find_app() {
  local p
  for p in "/Applications/KeepMind.app" "$HOME/Applications/KeepMind.app"; do
    [ -x "$p/Contents/MacOS/KeepMind" ] && { echo "$p"; return 0; }
  done
  return 1
}

echo "KeepMind: установка на macOS"
info "Папка проекта: $ROOT"

if [ "$APP_STEP" = 1 ]; then
  # 1. Node.js
  step 1 "Node.js (нужен только для сборки)"
  if NODE_BIN=$(find_node); then ok "найден: $NODE_BIN"
  else
    info "Node.js 20+ нет. Скачиваю Node.js LTS в папку tools (~50 МБ)."
    NODE_BIN=$(install_node) || exit 1
    ok "установлен: $NODE_BIN"
  fi
  export PATH="$NODE_BIN:$PATH"

  # 2. build
  step 2 "Сборка программы"
  cd "$ROOT" || fail "Нет папки проекта."
  lock_hash=$(sha256 package-lock.json)
  if [ ! -f node_modules/.installed-lock ] || [ "$(cat node_modules/.installed-lock 2>/dev/null)" != "$lock_hash" ]; then
    info "Устанавливаю зависимости (npm ci), 1–3 минуты, ~600 МБ…"
    npm ci --no-audit --no-fund --loglevel=error || fail "npm ci не удался. Проверьте интернет."
    echo "$lock_hash" > node_modules/.installed-lock
  fi
  info "Собираю KeepMind.app, около минуты…"
  BUILT=$(bash scripts/build-mac.sh | tail -1) || fail "Сборка не удалась. Запустите «npm run dist:mac» в папке проекта, чтобы увидеть ошибку."
  [ -x "$BUILT/Contents/MacOS/KeepMind" ] || fail "После сборки нет KeepMind.app."
  ok "собрано: $BUILT"

  # 3. install
  step 3 "Установка в «Программы»"
  if pgrep -f "KeepMind.app/Contents/MacOS/KeepMind$" >/dev/null; then
    info "Закрываю запущенный KeepMind (несохранённые правки он допишет сам)…"
    osascript -e "tell application id \"$BUNDLE_ID\" to quit" >/dev/null 2>&1
    for _ in $(seq 1 20); do pgrep -f "KeepMind.app/Contents/MacOS/KeepMind$" >/dev/null || break; sleep 0.5; done
    pgrep -f "KeepMind.app/Contents/MacOS/KeepMind$" >/dev/null && fail "KeepMind не закрылся. Закройте его (Cmd+Q) и запустите установку ещё раз."
  fi
  DEST_DIR="/Applications"
  [ -w "$DEST_DIR" ] || { DEST_DIR="$HOME/Applications"; mkdir -p "$DEST_DIR"; }
  rm -rf "$DEST_DIR/KeepMind.app"
  ditto "$BUILT" "$DEST_DIR/KeepMind.app" || fail "Не удалось скопировать KeepMind.app в $DEST_DIR."
  xattr -dr com.apple.quarantine "$DEST_DIR/KeepMind.app" 2>/dev/null
  ok "установлено: $DEST_DIR/KeepMind.app (заметки хранятся отдельно и не затрагиваются)"
fi

if [ "$SKILL_STEP" = 1 ]; then
  # 4. skill
  step 4 "Навык для Claude Code"
  find_app >/dev/null || fail "KeepMind.app не установлен. Запустите install.command без --skill-only."
  mkdir -p "$HOME/.claude/skills"
  rm -rf "$SKILL_DIR"
  cp -R "$ROOT/skill/keepmind" "$SKILL_DIR" && chmod +x "$SKILL_DIR/km" || fail "Не удалось скопировать навык в $SKILL_DIR."
  ok "навык установлен: $SKILL_DIR"
  info "Команда для терминала: $SKILL_DIR/km --help"

  if grep -qs "keepmind" "$CLAUDE_MD"; then ok "правило в $CLAUDE_MD уже есть"
  else
    info "Чтобы Claude документировал проекты сам, при каждом создании или изменении проекта,"
    info "нужно правило в $CLAUDE_MD (его читают все сессии Claude Code)."
    if ask_yes "Добавить правило?"; then
      mkdir -p "$HOME/.claude"
      [ -s "$CLAUDE_MD" ] && printf '\n' >> "$CLAUDE_MD"
      cat "$ROOT/skill/claude-rule.md" >> "$CLAUDE_MD"
      ok "правило добавлено (удалить — стереть строку про keepmind в $CLAUDE_MD)"
    else
      warn "правило не добавлено: Claude будет документировать, когда вы попросите или упомянете KeepMind"
    fi
  fi
fi

# 5. check
step 5 "Проверка"
if APP=$(find_app); then
  if [ "$QUIET" = 1 ]; then ok "программа: $APP"
  else
    open -a "$APP"
    if [ "$SKILL_STEP" = 1 ] && "$SKILL_DIR/km" ping >/dev/null 2>&1; then ok "KeepMind запущен, навык с ним связан"
    else ok "KeepMind запущен"
    fi
  fi
fi

echo
printf "${G}Готово.${N}\n"
echo "KeepMind — в «Программах», ищите через Spotlight или Launchpad."
echo "Обновление: скачайте новую версию проекта и снова запустите install.command."
exit 0
