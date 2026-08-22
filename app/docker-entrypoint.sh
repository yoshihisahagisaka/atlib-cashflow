#!/bin/sh
set -e

mkdir -p "$(dirname "$DB_PATH")"

if [ -n "$LITESTREAM_GCS_BUCKET" ]; then
  echo "Restoring DB from gs://${LITESTREAM_GCS_BUCKET} (if a replica exists)..."
  litestream restore -if-replica-exists -config /etc/litestream.yml "$DB_PATH" || true
  exec litestream replicate -config /etc/litestream.yml -exec "node dist/server.js"
else
  echo "LITESTREAM_GCS_BUCKET not set - running without replication (local/dev container only, data will not persist across restarts)"
  exec node dist/server.js
fi
