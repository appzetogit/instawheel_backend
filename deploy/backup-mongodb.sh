#!/usr/bin/env bash
# Nightly dump of the app database. setup-mongodb.sh installs a copy as
# /usr/local/bin/instaawheels-mongo-backup and runs it from /etc/cron.d at 00:00 IST.
# Restore one:
#   mongorestore --uri "mongodb://admin:<pw>@127.0.0.1:27017/?authSource=admin" --gzip --archive=<file> --drop
set -euo pipefail
DIR=${BACKUP_DIR:-/var/backups/mongodb}
KEEP_DAYS=${KEEP_DAYS:-14}
. /root/mongodb-credentials

mkdir -p "$DIR"; chmod 700 "$DIR"
F="$DIR/$MONGO_DB-$(date +%F_%H%M).archive.gz"
trap 'rm -f "$F.tmp"' EXIT
mongodump --quiet --uri "mongodb://admin:$MONGO_ADMIN_PASSWORD@127.0.0.1:27017/?authSource=admin" \
  --db "$MONGO_DB" --gzip --archive="$F.tmp"
mv "$F.tmp" "$F"   # only a complete dump gets the real name
find "$DIR" -name "$MONGO_DB-*.archive.gz" -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) backup ok: $F ($(du -h "$F" | cut -f1))"
