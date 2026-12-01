# Deployment

InstaaWheels runs on its own server (`189.72.159.166`, Ubuntu) at **https://instaawheels.com**.

| What | Where |
|---|---|
| Code (git clone of `appzetogit/instawheel_backend`) | `/opt/instaawheels`, owned by user `instawheel` |
| Backend process | PM2 `instaawheels-backend` (user `instawheel`) -> `127.0.0.1:5025` (`Backend/ecosystem.config.cjs`) |
| Database | MongoDB 8.0 on this server, `127.0.0.1:27017`, auth on (`deploy/setup-mongodb.sh`). Credentials in `/root/mongodb-credentials` |
| DB backups | `/var/backups/mongodb`, every night 00:00 IST, kept 14 days. Log: `/var/log/instaawheels-mongo-backup.log` |
| Redis | local `redis-server`, bound to 127.0.0.1 |
| Frontend | static build served from `/opt/instaawheels/frontend/dist` |
| nginx site | `deploy/nginx/instaawheels.com.conf` -> `/etc/nginx/sites-available/` |
| SSL | Let's Encrypt via certbot, auto-renewed by `certbot.timer` |
| Secrets | `Backend/.env`, `frontend/.env.production` - on the server only, git-ignored |

## DNS

| Type | Host | Value |
|---|---|---|
| A | `@` | `189.72.159.166` |
| A | `www` | `189.72.159.166` |

## First-time setup (fresh server)

```
bash deploy/setup-server.sh        # as root
# copy Backend/.env and frontend/.env.production into /opt/instaawheels
/opt/instaawheels/deploy.sh
certbot --nginx -d instaawheels.com -d www.instaawheels.com   # once DNS points here
```

## MongoDB (moving off Atlas)

As root on the server, once:

```
bash /opt/instaawheels/deploy/setup-mongodb.sh          # install, users, nightly backup cron
bash /opt/instaawheels/deploy/migrate-atlas-to-local.sh # stop backend, copy Atlas -> local, verify counts, switch .env, restart
```

The migration rolls back to Atlas on its own if any step fails. Keep the Atlas
cluster for a few days afterwards.

Run a backup now: `/usr/local/bin/instaawheels-mongo-backup`. Restore one:

```
. /root/mongodb-credentials
mongorestore --uri "mongodb://admin:$MONGO_ADMIN_PASSWORD@127.0.0.1:27017/?authSource=admin" --gzip --archive=/var/backups/mongodb/<file> --drop
```

Connecting from a local machine (MongoDB is not exposed to the internet):

```
ssh -N -L 27018:127.0.0.1:27017 root@189.72.159.166
# local Backend/.env:
MONGODB_URI=mongodb://instawheel:<MONGO_APP_PASSWORD>@127.0.0.1:27018/<MONGO_DB>?authSource=<MONGO_DB>
```

## Deploying an update

Push to `main`, then on the server:

```
/opt/instaawheels/deploy.sh
```

It pulls `origin/main`, runs the injected-code scanner (aborts if it finds
anything), builds the frontend, installs backend deps, reloads PM2 and waits for
`/health`.

## Why `index.html` must not be cached

`index.html` names the hashed chunks, and each build replaces them. A stale
`index.html` requests chunk filenames that no longer exist and renders a blank
page, so nginx serves it with `no-cache`.
