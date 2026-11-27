#!/usr/bin/env bash
set -Eeuo pipefail
# Collect an Kira evidence package and send it to the owner's chat with the bot.
# User-facing entrypoint (nothing to type but this line):
#   curl -fsSL https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/diagnose.sh | bash
# Secrets are cut by `kira diagnose` itself; on an Kira older than 0.4.1 (no `kira diagnose`)
# the package is the service journal instead. The file goes ONLY to the bot owner's chat.
INSTALL_DIR="${KIRA_INSTALL_DIR:-${HOME}/kira}"
say() { printf '%s\n' "$*"; }
die() { printf 'Kira diagnose failed: %s\n' "$*" >&2; exit 1; }

[ -d "$INSTALL_DIR" ] || die "Kira was not found at $INSTALL_DIR"
ENV_FILE="$INSTALL_DIR/.env"
[ -f "$ENV_FILE" ] || die ".env was not found at $ENV_FILE"
if [ -d "$INSTALL_DIR/current" ]; then ROOT="$INSTALL_DIR/current"; else ROOT="$INSTALL_DIR"; fi
env_value() { grep -E "^$1=" "$ENV_FILE" | head -n1 | cut -d= -f2- | tr -d '"' || true; }
DATA_DIR="$(env_value ASSISTANT_DATA_DIR)"; DATA_DIR="${DATA_DIR:-data}"
case "$DATA_DIR" in /*) ;; *) DATA_DIR="$ROOT/$DATA_DIR" ;; esac
BOT="$(env_value TELEGRAM_BOT_TOKEN)"
CHAT="$(env_value TELEGRAM_ALLOWED_USER_IDS | cut -d, -f1)"
[ -n "$BOT" ] && [ -n "$CHAT" ] || die "TELEGRAM_BOT_TOKEN or TELEGRAM_ALLOWED_USER_IDS is missing in .env"

KIRA="$(command -v kira || true)"
[ -n "$KIRA" ] || KIRA="$HOME/.local/bin/kira"
PACKAGE=""
if [ -x "$KIRA" ] && "$KIRA" diagnose >/dev/null 2>&1; then
  PACKAGE="$(ls -t "$DATA_DIR"/diagnose/*.md 2>/dev/null | head -n1 || true)"
fi
if [ -z "$PACKAGE" ]; then
  # Older Kira: no `kira diagnose`. The journal of the three units is the next best thing.
  mkdir -p "$DATA_DIR/diagnose"
  PACKAGE="$DATA_DIR/diagnose/journal-$(date +%Y%m%d-%H%M%S).txt"
  {
    say "# Kira journal package (kira diagnose is not available on this version)"
    say "root: $ROOT"; say "version: $(cat "$ROOT/package.json" 2>/dev/null | grep '"version"' || true)"
    if [ "$(uname -s)" = Darwin ]; then
      say; say "## launchctl"; launchctl list | grep 'app.kira' || true
      say; say "## journal (launchd)"
      for log in "$HOME"/Library/Logs/Kira/*.log; do [ ! -f "$log" ] || tail -n 300 "$log"; done
      say "Transient launchd updaters have no separate journal."
    else
    say; say "## systemctl"; systemctl --user status kira.service kira-telegram-poll.service --no-pager 2>&1 | head -40 || true
    say; say "## journal (kira.service, kira-telegram-poll.service, kira-self-update*, last 300 lines)"
    journalctl --user -u kira.service -u kira-telegram-poll.service -u 'kira-self-update*' -n 300 --no-pager 2>&1 || true
    fi
    say; say "## last update log"
    LAST_LOG="$(ls -t "$DATA_DIR"/logs/update-*.log 2>/dev/null | head -n1 || true)"
    [ -n "$LAST_LOG" ] && tail -n 200 "$LAST_LOG" || say "(none)"
  } | sed -E 's/(TOKEN|KEY|SECRET|BEARER)=[^ ]*/\1=<cut>/g; s#bot[0-9]+:[A-Za-z0-9_-]+#bot<cut>#g' > "$PACKAGE"
fi

# Extras every package needs and older `kira diagnose` versions do not collect yet:
# plugins, the reminders pulse, schedule lines of the journal. Appended to the same file.
{
  say; say "## Plugins (data/custom/plugins.json)"
  [ -f "$DATA_DIR/custom/plugins.json" ] && cat "$DATA_DIR/custom/plugins.json" || say "(none)"
  say; say "## Reminders pulse (data/reminders.tick, written every minute by the dispatcher)"
  ls -la "$DATA_DIR"/reminders.tick "$DATA_DIR"/reminders.json 2>&1 || true
  say "now: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  say; say "## Schedules and reminders in the journal (last 24h)"
  if [ "$(uname -s)" = Darwin ]; then
    for log in "$HOME"/Library/Logs/Kira/kira.{out,err}.log; do [ ! -f "$log" ] || tail -n 1000 "$log"; done | grep -iE "schedule|remind" | tail -n 60 || say "(nothing)"
  else
  journalctl --user -u kira.service --since "-24h" --no-pager 2>&1 | grep -iE "schedule|remind" | tail -n 60 || say "(nothing)"
  fi
} | sed -E 's/(TOKEN|KEY|SECRET|BEARER)=[^ ]*/\1=<cut>/g; s#bot[0-9]+:[A-Za-z0-9_-]+#bot<cut>#g' >> "$PACKAGE"

RESPONSE="$(curl -s -F "chat_id=$CHAT" -F "document=@$PACKAGE" -F "caption=Kira diagnose $(date +%Y-%m-%d\ %H:%M)" "https://api.telegram.org/bot$BOT/sendDocument" || true)"
case "$RESPONSE" in
  *'"ok":true'*) say "Sent to your chat with the bot: $(basename "$PACKAGE"). Forward it to the maintainer." ;;
  *) die "could not send the package: $(printf '%s' "$RESPONSE" | head -c 200). The file is here: $PACKAGE" ;;
esac
