#!/bin/bash
# Push fresh zSide data to the server: start the read-only filter (proxy.mjs),
# forward it to the server's 127.0.0.1:6098, run one zSide index pass there,
# then close everything. Does nothing if the zSide node isn't running here.
#   ZSIDE_SSH_TARGET  user@host   ZSIDE_SSH_KEY  key file   (from config.env)
DIR="$(cd "$(dirname "$0")" && pwd)"
[ -f "$DIR/config.env" ] && . "$DIR/config.env"
: "${ZSIDE_SSH_TARGET:?set it in config.env}" "${ZSIDE_SSH_KEY:?set it in config.env}"
NODE="${NODE:-/opt/homebrew/bin/node}"
PORT="${ZSIDE_PROXY_PORT:-6198}"
REMOTE="${ZSIDE_REMOTE_CMD:-systemctl start ecashmeter-zside.service}"
LOG="$DIR/sync.log"
say() { echo "$(date -u +%FT%TZ) $1" >> "$LOG"; }

/usr/bin/curl -s -m 10 -o /dev/null -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getblockcount","params":[]}' \
  http://127.0.0.1:6098 || exit 0

ZSIDE_PROXY_PORT="$PORT" "$NODE" "$DIR/proxy.mjs" 2>>"$LOG" &
PROXY=$!
trap 'kill $PROXY 2>/dev/null' EXIT
sleep 1
kill -0 $PROXY 2>/dev/null || { say "filter failed to start"; exit 1; }

if out=$(/usr/bin/ssh -i "$ZSIDE_SSH_KEY" -o BatchMode=yes -o ConnectTimeout=20 \
  -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -o ExitOnForwardFailure=yes \
  -R "127.0.0.1:6098:127.0.0.1:$PORT" "$ZSIDE_SSH_TARGET" "$REMOTE" 2>&1); then
  say "ok $out"
else
  say "FAILED: $out"
fi
tail -n 500 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
