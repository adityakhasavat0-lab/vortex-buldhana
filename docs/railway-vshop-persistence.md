# V-Shop persistence on Railway

V-Shop's catalog, orders, seller metadata, and primary product images are stored
in SQLite. Additional listing photos and videos uploaded in local-storage mode
are stored under the same data directory. These files are not stored in
Firestore or Telegram.

Owner-onboarded seller profiles and their uploaded images are stored in the
`vortex_seller_profiles` table. Order commission snapshots and owner-marked
return timestamps are stored additively on `shop_orders`; existing Railway
orders keep a zero commission snapshot and remain unchanged by the migration.

## Required Railway setup

Attach a Railway Volume to the VORTEX API service and set its mount path. Railway
provides `RAILWAY_VOLUME_MOUNT_PATH` automatically when the volume is attached;
the application uses that path for SQLite and local uploads unless
`VORTEX_DATA_DIR` or `AADI_DB_PATH` is explicitly configured.

Do not set either override to a path outside the mounted volume. On Railway the
server now refuses to start when it cannot verify that the database and listing
media directories are under the volume. This avoids silently accepting orders
or listings that would disappear with the container filesystem.

The Docker image no longer pins SQLite to `/app/data`; this lets the app use the
actual volume mount path. Temporary upload staging and Telegram download cache
remain under `/tmp` and are not the source of catalog data.

## Recovery and backups

Deploying this change does not recreate a lost Railway database or copy a local
database to production. Before switching storage or changing a mount path,
download and back up the existing database and media. Use Railway's volume
backup/restore or `railway volume files` tools; verify product counts and media
before and after a migration.

Schema additions for V-Shop must use additive migrations. Do not drop or
recreate `shop_products` to add columns. Demo cleanup is limited to known demo
IDs marked `is_demo`; do not run it against real listings or orders.
