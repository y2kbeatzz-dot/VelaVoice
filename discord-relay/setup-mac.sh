#!/bin/bash
set -euo pipefail
umask 077
here="$(cd -- "$(dirname -- "$0")" && pwd -P)"
node_path="$(command -v node || true)"
case "$node_path" in "") for option in /opt/homebrew/bin/node /usr/local/bin/node; do if [ -x "$option" ]; then node_path="$option"; break; fi; done;; esac
if [ -z "$node_path" ] || ! "$node_path" -e 'require("node:sqlite")' >/dev/null 2>&1; then
  echo "Vela Link needs Node.js 22.13 or later on this Mac."
  exit 1
fi
root="$HOME/Library/Application Support/Vela Link"
mkdir -p "$root" "$HOME/Library/LaunchAgents"
label="io.github.y2kbeatzz.vela-link"
plist="$HOME/Library/LaunchAgents/$label.plist"
if [ "${1:-}" = "pair" ]; then exec "$node_path" "$root/local-mac.cjs" pair; fi
if [ "${1:-}" = "stop" ]; then
  launchctl bootout "gui/$(id -u)" "$plist" 2>/dev/null || true
  rm -f -- "$plist"
  echo "Vela Link stopped. Paired devices stay saved."
  exit
fi
guild="${1:-}"
if [[ -z "$guild" ]]; then read -r -p "Paste your Discord server ID: " guild; fi
if ! [[ "$guild" =~ ^[0-9]{17,20}$ ]]; then echo "Enter a valid Discord server ID."; exit 1; fi
/usr/bin/swift "$here/store-token.swift"
cp "$here/local-mac.cjs" "$here/presence.cjs" "$root/"
"$node_path" "$root/local-mac.cjs" configure "$guild"
if [ -f "$plist" ]; then launchctl bootout "gui/$(id -u)" "$plist" 2>/dev/null || true; fi
/usr/bin/plutil -create xml1 "$plist"
/usr/bin/plutil -insert Label -string "$label" "$plist"
/usr/bin/plutil -insert ProgramArguments -json '[]' "$plist"
/usr/bin/plutil -insert ProgramArguments.0 -string "$node_path" "$plist"
/usr/bin/plutil -insert ProgramArguments.1 -string "$root/local-mac.cjs" "$plist"
/usr/bin/plutil -insert RunAtLoad -bool YES "$plist"
/usr/bin/plutil -insert StandardOutPath -string "$root/relay.log" "$plist"
/usr/bin/plutil -insert StandardErrorPath -string "$root/relay.log" "$plist"
launchctl bootstrap "gui/$(id -u)" "$plist"
tries=0
until /usr/bin/curl --silent --fail --insecure --max-time 2 https://127.0.0.1:47281/health | /usr/bin/grep -q vela-link-local; do
  tries=$((tries+1))
  if [ "$tries" -ge 12 ]; then echo "The local relay hasn’t started. Check Presence Intent, the bot’s server membership and $root/relay.log."; exit 1; fi
  sleep 1
done
echo "Vela Link is running. Copy this one-time code into Connect Discord on the device you want to pair:"
"$node_path" "$root/local-mac.cjs" pair
