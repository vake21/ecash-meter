#!/bin/bash
# zSide 0.19.3 does not retry a seed peer that refused it (e.g. "already connected" after a restart).
# Reconnect any built-in seed peer that is not in the peer list. Run by zside-reconnect.timer.
RPC=http://127.0.0.1:6098 PRIV=http://127.0.0.1:6099
peers=$(curl -s -m 10 -H "content-type: application/json" -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"list_peers\",\"params\":[]}" $RPC) || exit 0
for p in 89.167.45.85:4098 65.109.148.184:4098 157.180.96.24:4098; do
  echo "$peers" | grep -q "\"$p\"" && continue
  curl -s -m 10 -o /dev/null -H "content-type: application/json" -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"connect_peer\",\"params\":[\"$p\"]}" $PRIV && echo "reconnecting $p"
done
