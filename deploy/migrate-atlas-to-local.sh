#!/usr/bin/env bash
# One-time move of the live data from MongoDB Atlas to this server's MongoDB,
# then points Backend/.env at it. Run as root after setup-mongodb.sh:
#   bash /opt/instaawheels/deploy/migrate-atlas-to-local.sh
# The backend is stopped while copying (a few minutes) so no write is lost.
# If anything fails, the backend is started again on Atlas, unchanged.
set -euo pipefail
APP=/opt/instaawheels
ENV_FILE=$APP/Backend/.env
APP_USER=$(stat -c %U "$APP")
[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }
. /root/mongodb-credentials

ATLAS_URI=$(grep -E '^MONGODB_URI=' "$ENV_FILE" | tail -1 | cut -d= -f2- | tr -d "\"'\r")
case "$ATLAS_URI" in *127.0.0.1*|*localhost*) echo "Backend/.env already points at local MongoDB - nothing to do"; exit 0 ;; esac
ATLAS_BASE=$(printf '%s' "$ATLAS_URI" | sed -E 's#^(mongodb(\+srv)?://[^/?]+)/?[^?]*#\1/#')   # drop the db path, keep options
LOCAL_ADMIN="mongodb://admin:$MONGO_ADMIN_PASSWORD@127.0.0.1:27017/?authSource=admin"
NEW_URI="mongodb://$MONGO_APP_USER:$MONGO_APP_PASSWORD@127.0.0.1:27017/$MONGO_DB?authSource=$MONGO_DB"

pm2u() { sudo -u "$APP_USER" -H pm2 "$@"; }
healthy() { for i in $(seq 1 20); do curl -fsS http://127.0.0.1:5025/health >/dev/null && return 0; sleep 2; done; return 1; }
SWITCHED=0
on_exit() {
  [ $? = 0 ] && return
  if [ $SWITCHED = 1 ]; then cp -p "$ENV_BAK" "$ENV_FILE"; echo "!! rolled Backend/.env back to Atlas"; fi
  pm2u restart instaawheels-backend || true
  echo "!! migration failed - backend is running on Atlas as before"
}
trap on_exit EXIT

echo "== stopping backend (no writes during the copy)"
pm2u stop instaawheels-backend

mkdir -p /var/backups/mongodb; chmod 700 /var/backups/mongodb
DUMP=/var/backups/mongodb/atlas-final-$(date +%F_%H%M).archive.gz
echo "== dumping Atlas db '$MONGO_DB' -> $DUMP"
mongodump --uri "$ATLAS_BASE" --db "$MONGO_DB" --gzip --archive="$DUMP"
echo "== restoring into local MongoDB (indexes included)"
mongorestore --uri "$LOCAL_ADMIN" --gzip --archive="$DUMP" --nsInclude "$MONGO_DB.*" --drop

echo "== comparing document counts per collection"
counts() { D=$MONGO_DB mongosh "$1" --quiet --eval '
  const d = db.getSiblingDB(process.env.D);
  d.getCollectionNames().filter(c => !c.startsWith("system.")).sort()
   .forEach(c => print(c, d.getCollection(c).countDocuments()))'; }
diff <(counts "$ATLAS_BASE") <(counts "$LOCAL_ADMIN") || { echo "!! counts differ (left: Atlas, right: local)"; exit 1; }
echo "   all collections match"

echo "== switching Backend/.env to local MongoDB"
ENV_BAK="$ENV_FILE.atlas-backup-$(date +%F_%H%M)"
cp -p "$ENV_FILE" "$ENV_BAK"
SWITCHED=1
sed -i "s#^MONGODB_URI=.*#MONGODB_URI=$NEW_URI#" "$ENV_FILE"
if grep -q '^MONGODB_DB_NAME=' "$ENV_FILE"; then
  sed -i "s#^MONGODB_DB_NAME=.*#MONGODB_DB_NAME=$MONGO_DB#" "$ENV_FILE"
else
  echo "MONGODB_DB_NAME=$MONGO_DB" >> "$ENV_FILE"
fi

pm2u restart instaawheels-backend
healthy || { echo "!! backend unhealthy on local MongoDB"; exit 1; }
pm2u save
trap - EXIT
echo "== done. Backend runs on local MongoDB. Old .env kept at $ENV_BAK, Atlas dump at $DUMP"
echo "   Keep the Atlas cluster for a few days before deleting it."
