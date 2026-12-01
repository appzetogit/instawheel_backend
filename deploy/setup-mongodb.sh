#!/usr/bin/env bash
# Installs MongoDB 8.0 on this server (auth on, localhost only), creates the app
# user, and schedules the nightly backup at 00:00 IST. Run as root, safe to re-run:
#   bash /opt/instaawheels/deploy/setup-mongodb.sh
# Optional: MONGO_ALLOW_IP=<your public IP> also opens 27017 to that one IP
# (for connecting from a local machine). Without it MongoDB is reachable only
# from this server - use an SSH tunnel from your machine instead.
# Credentials are generated once and kept in /root/mongodb-credentials (mode 600).
set -euo pipefail
APP=/opt/instaawheels
ENV_FILE=$APP/Backend/.env
CREDS=/root/mongodb-credentials
[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }

# --- credentials + database name (kept the same as the current Atlas DB) ---
if [ ! -f "$CREDS" ]; then
  envval() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | tr -d "\"'\r"; }
  DB=$(envval MONGODB_DB_NAME)
  # unset MONGODB_DB_NAME -> the app uses the DB in the URI path (see Backend/src/config/env.js)
  [ -n "$DB" ] || DB=$(envval MONGODB_URI | sed -E 's#^mongodb(\+srv)?://[^/]+/?([^?]*).*#\2#')
  [ -n "$DB" ] || { echo "Could not tell the database name from $ENV_FILE - set MONGODB_DB_NAME there"; exit 1; }
  # hex passwords: no URL-encoding needed in the connection string
  umask 077
  cat > "$CREDS" <<EOF
MONGO_DB=$DB
MONGO_ADMIN_PASSWORD=$(openssl rand -hex 24)
MONGO_APP_USER=instawheel
MONGO_APP_PASSWORD=$(openssl rand -hex 24)
EOF
fi
. "$CREDS"
export MONGO_ADMIN_PASSWORD MONGO_APP_PASSWORD

# --- install ---
if ! command -v mongod >/dev/null; then
  grep -qw avx /proc/cpuinfo || { echo "CPU has no AVX - MongoDB 5+ will not run here"; exit 1; }
  . /etc/os-release
  curl -fsSL https://www.mongodb.org/static/pgp/server-8.0.asc | gpg --dearmor --yes -o /usr/share/keyrings/mongodb-server-8.0.gpg
  echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-8.0.gpg ] https://repo.mongodb.org/apt/ubuntu $VERSION_CODENAME/mongodb-org/8.0 multiverse" \
    > /etc/apt/sources.list.d/mongodb-org-8.0.list
  apt-get update -y
  DEBIAN_FRONTEND=noninteractive apt-get install -y mongodb-org
fi

# --- config: auth always on; public bind only when an allowed IP is given ---
NET="  bindIp: 127.0.0.1"
[ -n "${MONGO_ALLOW_IP:-}" ] && NET="  bindIpAll: true"
cat > /etc/mongod.conf <<EOF
storage:
  dbPath: /var/lib/mongodb
systemLog:
  destination: file
  logAppend: true
  path: /var/log/mongodb/mongod.log
net:
  port: 27017
$NET
processManagement:
  timeZoneInfo: /usr/share/zoneinfo
security:
  authorization: enabled
EOF
systemctl enable mongod
systemctl restart mongod
for i in $(seq 1 30); do mongosh --quiet --eval 'db.runCommand({ping:1}).ok' >/dev/null 2>&1 && break; sleep 1; done

# --- users (first one via the localhost exception, which only works while no user exists) ---
ADMIN="mongosh --quiet -u admin -p $MONGO_ADMIN_PASSWORD --authenticationDatabase admin"
if ! $ADMIN --eval 1 >/dev/null 2>&1; then
  mongosh --quiet admin --eval "db.createUser({user:'admin', pwd:process.env.MONGO_ADMIN_PASSWORD, roles:['root']})"
fi
$ADMIN "$MONGO_DB" --eval "
  const u = '$MONGO_APP_USER';
  if (db.getUser(u)) db.updateUser(u, {pwd: process.env.MONGO_APP_PASSWORD});
  else db.createUser({user: u, pwd: process.env.MONGO_APP_PASSWORD, roles: [{role: 'readWrite', db: '$MONGO_DB'}]});"

# --- firewall ---
if [ -n "${MONGO_ALLOW_IP:-}" ]; then
  ufw allow from "$MONGO_ALLOW_IP" to any port 27017 proto tcp
fi

# --- nightly backup at 00:00 IST, whatever this server's timezone is ---
# root runs a copy, not the repo file: the repo is writable by the app user
install -m 700 -o root -g root "$APP/deploy/backup-mongodb.sh" /usr/local/bin/instaawheels-mongo-backup
read -r MIN HOUR < <(date -d 'TZ="Asia/Kolkata" 00:00' +'%-M %-H')
printf '%s %s * * * root /usr/local/bin/instaawheels-mongo-backup >> /var/log/instaawheels-mongo-backup.log 2>&1\n' "$MIN" "$HOUR" \
  > /etc/cron.d/instaawheels-mongo-backup
chmod 644 /etc/cron.d/instaawheels-mongo-backup

echo
echo "MongoDB ready. Database: $MONGO_DB"
echo "App connection string (goes into Backend/.env via migrate-atlas-to-local.sh):"
echo "  mongodb://$MONGO_APP_USER:$MONGO_APP_PASSWORD@127.0.0.1:27017/$MONGO_DB?authSource=$MONGO_DB"
echo "Backup cron: $(cat /etc/cron.d/instaawheels-mongo-backup)"
echo "Next: bash $APP/deploy/migrate-atlas-to-local.sh"
