import argparse
import base64
import binascii
from contextlib import closing
import datetime
import hashlib
import json
import logging
import os
from pathlib import Path, PurePosixPath
import shutil
import sqlite3
import sys
import tempfile
import threading
import time
import zipfile
import stat

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import agent


BACKUP_MAGIC = b"VORTEX-GCS-BACKUP-V1\n"
BACKUP_ASSOCIATED_DATA = b"VORTEX Railway data backup v1"
NONCE_BYTES = 12
TAG_BYTES = 16
CHUNK_BYTES = 1024 * 1024
BACKUP_ROOT = "vortex-backups"
LOGGER = logging.getLogger("vortex.backup")


def backup_encryption_key(value=None):
    encoded = (value if value is not None else os.environ.get("VORTEX_BACKUP_ENCRYPTION_KEY", "")).strip()
    if not encoded:
        raise ValueError("Set VORTEX_BACKUP_ENCRYPTION_KEY to a private 32-byte URL-safe base64 key.")
    try:
        raw = encoded.encode("ascii")
        key = base64.b64decode(raw + b"=" * (-len(raw) % 4), altchars=b"-_", validate=True)
    except (UnicodeEncodeError, ValueError, binascii.Error) as error:
        raise ValueError("VORTEX_BACKUP_ENCRYPTION_KEY must be valid URL-safe base64.") from error
    if len(key) != 32:
        raise ValueError("VORTEX_BACKUP_ENCRYPTION_KEY must decode to exactly 32 bytes.")
    return key


def encrypt_backup_file(source_path, destination_path, key):
    nonce = os.urandom(NONCE_BYTES)
    encryptor = Cipher(algorithms.AES(key), modes.GCM(nonce)).encryptor()
    encryptor.authenticate_additional_data(BACKUP_ASSOCIATED_DATA)
    with Path(source_path).open("rb") as source, Path(destination_path).open("wb") as destination:
        destination.write(BACKUP_MAGIC)
        destination.write(nonce)
        while chunk := source.read(CHUNK_BYTES):
            destination.write(encryptor.update(chunk))
        destination.write(encryptor.finalize())
        destination.write(encryptor.tag)


def decrypt_backup_file(source_path, destination_path, key):
    with Path(source_path).open("rb") as source:
        if source.read(len(BACKUP_MAGIC)) != BACKUP_MAGIC:
            raise ValueError("The selected object is not a supported VORTEX backup.")
        nonce = source.read(NONCE_BYTES)
        source.seek(0, os.SEEK_END)
        encrypted_length = source.tell() - len(BACKUP_MAGIC) - NONCE_BYTES - TAG_BYTES
        if len(nonce) != NONCE_BYTES or encrypted_length < 0:
            raise ValueError("The VORTEX backup is incomplete.")
        source.seek(-TAG_BYTES, os.SEEK_END)
        tag = source.read(TAG_BYTES)
        source.seek(len(BACKUP_MAGIC) + NONCE_BYTES)
        decryptor = Cipher(algorithms.AES(key), modes.GCM(nonce, tag)).decryptor()
        decryptor.authenticate_additional_data(BACKUP_ASSOCIATED_DATA)
        try:
            with Path(destination_path).open("wb") as destination:
                remaining = encrypted_length
                while remaining:
                    chunk = source.read(min(CHUNK_BYTES, remaining))
                    if not chunk:
                        raise ValueError("The VORTEX backup ended before decryption completed.")
                    remaining -= len(chunk)
                    destination.write(decryptor.update(chunk))
                destination.write(decryptor.finalize())
        except InvalidTag as error:
            Path(destination_path).unlink(missing_ok=True)
            raise ValueError("The backup key is incorrect or the encrypted backup was changed.") from error
        except Exception:
            Path(destination_path).unlink(missing_ok=True)
            raise


def firebase_admin_app():
    from firebase_admin import credentials, get_app, initialize_app

    try:
        return get_app("vortex")
    except ValueError:
        service_account_json = agent.load_firebase_service_account_json()
        if not service_account_json:
            raise ValueError("Firebase Admin credentials are required for backup tombstone handling.")
        service_account = json.loads(service_account_json)
        client_config = json.loads(os.environ.get("VORTEX_FIREBASE_CONFIG_JSON", "{}"))
        if (
            not isinstance(service_account, dict)
            or not isinstance(client_config, dict)
            or not client_config.get("databaseURL")
            or service_account.get("project_id") != client_config.get("projectId")
        ):
            raise ValueError("Firebase Admin and client configuration must use the same project and database.")
        options = {"databaseURL": client_config["databaseURL"]}
        storage_bucket = os.environ.get("VORTEX_STORAGE_BUCKET", "").strip()
        if storage_bucket:
            options["storageBucket"] = storage_bucket
        return initialize_app(
            credentials.Certificate(service_account),
            name="vortex",
            options=options,
        )


def deletion_tombstone_hashes(now_ms=None):
    from firebase_admin import db

    now_ms = now_ms if now_ms is not None else int(datetime.datetime.now(datetime.timezone.utc).timestamp() * 1000)
    reference = db.reference("accountDeletionTombstones", app=firebase_admin_app())
    records = reference.get() or {}
    if not isinstance(records, dict):
        raise ValueError("The account deletion recovery records are invalid.")
    active_hashes = set()
    for uid_hash, record in records.items():
        if not isinstance(uid_hash, str) or not isinstance(record, dict):
            raise ValueError("An account deletion recovery record is invalid.")
        expiry = record.get("expiresAt")
        if isinstance(expiry, bool) or not isinstance(expiry, int):
            raise ValueError("An account deletion recovery record has an invalid expiry.")
        if expiry <= now_ms:
            reference.child(uid_hash).delete()
        else:
            active_hashes.add(uid_hash)
    return active_hashes


def create_backup_archive(destination_path, created_at=None):
    database_file = agent.database_path()
    if not database_file.is_file():
        raise FileNotFoundError("The VORTEX SQLite database does not exist; no backup was created.")
    destination_path = Path(destination_path)
    snapshot_path = destination_path.with_suffix(".sqlite")
    with closing(sqlite3.connect(database_file)) as source:
        with closing(sqlite3.connect(snapshot_path)) as snapshot:
            source.backup(snapshot)
            integrity = snapshot.execute("PRAGMA integrity_check").fetchone()
            if not integrity or integrity[0] != "ok":
                raise sqlite3.DatabaseError("The SQLite snapshot failed its integrity check.")

    staging_directory = agent.UPLOAD_STAGING_DIR.resolve()
    upload_files = []
    if agent.UPLOAD_DIR.is_dir():
        for path in sorted(agent.UPLOAD_DIR.rglob("*")):
            if not path.is_file() or path.is_symlink():
                continue
            try:
                path.resolve().relative_to(staging_directory)
            except ValueError:
                pass
            else:
                continue
            upload_files.append(path)

    manifest = {
        "format": "vortex-railway-backup-v1",
        "createdAt": (created_at or datetime.datetime.now(datetime.timezone.utc)).isoformat(),
        "databaseFile": database_file.name,
        "uploadFileCount": len(upload_files),
    }
    with zipfile.ZipFile(destination_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        archive.write(snapshot_path, f"database/{database_file.name}")
        for path in upload_files:
            relative_path = path.relative_to(agent.UPLOAD_DIR).as_posix()
            archive.write(path, f"uploads/{relative_path}")
        archive.writestr("backup-manifest.json", json.dumps(manifest, separators=(",", ":")))
    snapshot_path.unlink()
    return manifest


def backup_bucket():
    bucket_name = os.environ.get("VORTEX_BACKUP_BUCKET", "").strip()
    if not bucket_name:
        raise ValueError("Set VORTEX_BACKUP_BUCKET to a private Google Cloud Storage bucket.")
    service_account_json = agent.load_firebase_service_account_json()
    if not service_account_json:
        raise ValueError("Firebase service-account credentials are required for off-site backups.")
    service_account = json.loads(service_account_json)
    if not isinstance(service_account, dict):
        raise ValueError("Firebase service-account credentials must be a JSON object.")
    from google.cloud import storage

    client = storage.Client.from_service_account_info(service_account)
    return client.bucket(bucket_name)


def validate_backup_bucket(bucket):
    bucket.reload()
    if getattr(bucket, "versioning_enabled", False):
        raise ValueError("Disable GCS object versioning or configure noncurrent-version expiry for the backup bucket.")
    soft_delete = getattr(bucket, "soft_delete_policy", None)
    if soft_delete and getattr(soft_delete, "retention_duration_seconds", None) not in (None, 0):
        raise ValueError("Disable GCS soft-delete for the backup bucket to enforce the published retention period.")
    if getattr(bucket, "retention_period", None) not in (None, 0):
        raise ValueError("Remove the GCS bucket retention policy so expired backups can be deleted.")
    if getattr(bucket, "retention_policy_locked", False):
        raise ValueError("The backup bucket has a locked retention policy that prevents scheduled expiry.")


def prune_backup_objects(bucket, prefix, keep):
    objects = sorted(bucket.list_blobs(prefix=prefix), key=lambda blob: blob.name, reverse=True)
    for blob in objects[keep:]:
        blob.delete(if_generation_match=blob.generation)
    return max(0, len(objects) - keep)


def _replace_path_with_retry(source, destination):
    for attempt in range(5):
        try:
            os.replace(source, destination)
            return
        except PermissionError:
            if attempt == 4:
                raise
            time.sleep(0.05 * (attempt + 1))


def run_scheduled_backup(now=None, bucket=None, key=None):
    now = now or datetime.datetime.now(datetime.timezone.utc)
    if now.tzinfo is None:
        raise ValueError("Backup timestamps must include a timezone.")
    now = now.astimezone(datetime.timezone.utc)
    bucket = bucket or backup_bucket()
    key = key or backup_encryption_key()
    validate_backup_bucket(bucket)

    daily_name = f"{BACKUP_ROOT}/daily/{now.strftime('%Y-%m-%d')}.vortex.enc"
    monthly_name = f"{BACKUP_ROOT}/monthly/{now.strftime('%Y-%m')}.vortex.enc"
    daily_blob = bucket.blob(daily_name)
    monthly_blob = bucket.blob(monthly_name)
    create_daily = not daily_blob.exists()
    create_monthly = not monthly_blob.exists()
    if create_daily or create_monthly:
        with tempfile.TemporaryDirectory(prefix="vortex-backup-") as temporary:
            temporary_path = Path(temporary)
            archive_path = temporary_path / "vortex-data.zip"
            encrypted_path = temporary_path / "vortex-data.vortex.enc"
            create_backup_archive(archive_path, now)
            encrypt_backup_file(archive_path, encrypted_path, key)
            metadata = {
                "format": "vortex-railway-backup-v1",
                "createdAt": now.isoformat(),
                "encryption": "AES-256-GCM",
            }
            if create_daily:
                daily_blob.metadata = {**metadata, "retention": "daily"}
                daily_blob.upload_from_filename(
                    str(encrypted_path),
                    content_type="application/octet-stream",
                    if_generation_match=0,
                )
            if create_monthly:
                monthly_blob.metadata = {**metadata, "retention": "monthly"}
                monthly_blob.upload_from_filename(
                    str(encrypted_path),
                    content_type="application/octet-stream",
                    if_generation_match=0,
                )

    pruned_daily = prune_backup_objects(bucket, f"{BACKUP_ROOT}/daily/", 30)
    pruned_monthly = prune_backup_objects(bucket, f"{BACKUP_ROOT}/monthly/", 12)
    deletion_tombstone_hashes(int(now.timestamp() * 1000))
    return {
        "dailyObject": daily_name,
        "monthlyObject": monthly_name,
        "dailyCreated": create_daily,
        "monthlyCreated": create_monthly,
        "prunedDaily": pruned_daily,
        "prunedMonthly": pruned_monthly,
    }


def _backup_worker(bucket, key):
    while True:
        try:
            result = run_scheduled_backup(bucket=bucket, key=key)
            LOGGER.info("Encrypted backup rotation completed: %s", json.dumps(result, sort_keys=True))
        except Exception:
            LOGGER.exception("Encrypted backup rotation failed; it will retry in 24 hours.")
        time.sleep(24 * 60 * 60)


def start_scheduled_backup():
    if not os.environ.get("VORTEX_BACKUP_BUCKET", "").strip():
        return None
    key = backup_encryption_key()
    bucket = backup_bucket()
    validate_backup_bucket(bucket)
    thread = threading.Thread(
        target=_backup_worker,
        args=(bucket, key),
        name="vortex-encrypted-backup",
        daemon=True,
    )
    thread.start()
    return thread


def _safe_archive_members(archive):
    for member in archive.infolist():
        relative = PurePosixPath(member.filename)
        mode = member.external_attr >> 16
        if (
            relative.is_absolute()
            or not relative.parts
            or ".." in relative.parts
            or "\\" in member.filename
            or stat.S_ISLNK(mode)
            or relative.parts[0] not in {"database", "uploads", "backup-manifest.json"}
        ):
            raise ValueError("The encrypted backup contains an unsafe archive path.")
        yield member


def _local_account_uids():
    queries = (
        "SELECT firebase_uid FROM vortex_accounts",
        "SELECT firebase_uid FROM vortex_account_devices",
        "SELECT requester_uid FROM seller_access_requests",
        "SELECT user_id FROM approved_sellers",
        "SELECT user_id FROM blocked_sellers",
        "SELECT recipient_uid FROM owner_notifications",
        "SELECT sender_uid FROM owner_messages",
        "SELECT recipient_uid FROM owner_messages",
        "SELECT reporter_uid FROM vortex_content_reports",
        "SELECT target_uid FROM vortex_content_reports",
        "SELECT firebase_uid FROM vortex_telegram_media",
        "SELECT seller_uid FROM shop_products",
        "SELECT buyer_uid FROM shop_orders",
        "SELECT seller_uid FROM shop_orders",
        "SELECT buyer_uid FROM shop_checkout_rate_limits",
    )
    uids = set()
    with agent.connect_database() as connection:
        for query in queries:
            uids.update(row[0] for row in connection.execute(query) if row[0])
    for directory in (agent.UPLOAD_DIR, agent.UPLOAD_STAGING_DIR):
        if not directory.is_dir():
            continue
        for path in directory.glob("*.json"):
            try:
                value = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError) as error:
                raise ValueError("An upload record could not be inspected while replaying deletion records.") from error
            if isinstance(value, dict) and isinstance(value.get("firebaseUid"), str):
                uids.add(value["firebaseUid"])
    return uids


def reapply_account_deletion_tombstones():
    tombstones = deletion_tombstone_hashes()
    deleted = 0
    for uid in sorted(_local_account_uids()):
        uid_hash = hashlib.sha256(uid.encode("utf-8")).hexdigest()
        if uid_hash not in tombstones:
            continue
        agent.delete_vortex_account_local_data(uid)
        agent.delete_local_account_upload_files(uid)
        deleted += 1
    return deleted


def restore_backup(object_name, confirm=False, bucket=None, key=None):
    if confirm is not True:
        raise ValueError("Pass --confirm-replace only after stopping VORTEX and verifying the target volume.")
    if not isinstance(object_name, str) or not object_name.startswith(f"{BACKUP_ROOT}/"):
        raise ValueError("Choose a VORTEX backup object from the configured backup bucket.")
    bucket = bucket or backup_bucket()
    key = key or backup_encryption_key()
    database_file = agent.database_path()
    database_file.parent.mkdir(parents=True, exist_ok=True)
    database_rollback = database_file.with_name(f".{database_file.name}.pre-restore")
    uploads_rollback = agent.UPLOAD_DIR.with_name(f".{agent.UPLOAD_DIR.name}.pre-restore")
    sidecars = [Path(f"{database_file}{suffix}") for suffix in ("-wal", "-shm", "-journal")]
    sidecar_rollbacks = [
        path.with_name(f".{path.name}.pre-restore")
        for path in sidecars
    ]
    rollback_paths = [database_rollback, uploads_rollback, *sidecar_rollbacks]
    if any(path.exists() for path in rollback_paths):
        raise FileExistsError("A previous restore rollback directory exists; resolve it before restoring again.")

    with tempfile.TemporaryDirectory(prefix="vortex-restore-") as temporary:
        temporary_path = Path(temporary)
        encrypted_path = temporary_path / "backup.vortex.enc"
        archive_path = temporary_path / "backup.zip"
        extracted_path = temporary_path / "extracted"
        extracted_path.mkdir()
        bucket.blob(object_name).download_to_filename(str(encrypted_path))
        decrypt_backup_file(encrypted_path, archive_path, key)
        with zipfile.ZipFile(archive_path) as archive:
            members = list(_safe_archive_members(archive))
            archive.extractall(extracted_path, members=members)
        manifest_path = extracted_path / "backup-manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if not isinstance(manifest, dict) or manifest.get("format") != "vortex-railway-backup-v1":
            raise ValueError("The backup manifest is missing or unsupported.")
        database_name = manifest.get("databaseFile")
        if not isinstance(database_name, str) or Path(database_name).name != database_name:
            raise ValueError("The backup database filename is invalid.")
        restored_database = extracted_path / "database" / database_name
        restored_uploads = extracted_path / "uploads"
        restored_uploads.mkdir(exist_ok=True)
        if not restored_database.is_file():
            raise ValueError("The backup does not contain its SQLite database.")
        with closing(sqlite3.connect(restored_database)) as connection:
            integrity = connection.execute("PRAGMA integrity_check").fetchone()
            if not integrity or integrity[0] != "ok":
                raise sqlite3.DatabaseError("The restored SQLite database failed its integrity check.")

        moved_database = moved_uploads = installed_database = installed_uploads = False
        moved_sidecars = []
        try:
            if database_file.exists():
                _replace_path_with_retry(database_file, database_rollback)
                moved_database = True
            for sidecar, rollback_path in zip(sidecars, sidecar_rollbacks):
                if sidecar.exists():
                    _replace_path_with_retry(sidecar, rollback_path)
                    moved_sidecars.append((sidecar, rollback_path))
            if agent.UPLOAD_DIR.exists():
                _replace_path_with_retry(agent.UPLOAD_DIR, uploads_rollback)
                moved_uploads = True
            agent.UPLOAD_DIR.parent.mkdir(parents=True, exist_ok=True)
            _replace_path_with_retry(restored_database, database_file)
            installed_database = True
            _replace_path_with_retry(restored_uploads, agent.UPLOAD_DIR)
            installed_uploads = True
            agent.initialize_database()
            reapply_account_deletion_tombstones()
        except Exception:
            if installed_database and database_file.exists():
                database_file.unlink()
            if installed_uploads and agent.UPLOAD_DIR.exists():
                shutil.rmtree(agent.UPLOAD_DIR)
            if moved_database:
                _replace_path_with_retry(database_rollback, database_file)
            if moved_uploads:
                _replace_path_with_retry(uploads_rollback, agent.UPLOAD_DIR)
            for sidecar, rollback_path in moved_sidecars:
                _replace_path_with_retry(rollback_path, sidecar)
            raise

    if database_rollback.exists():
        database_rollback.unlink()
    if uploads_rollback.exists():
        shutil.rmtree(uploads_rollback)
    for rollback_path in sidecar_rollbacks:
        if rollback_path.exists():
            rollback_path.unlink()
    return {"restored": object_name}


def main(argv=None):
    parser = argparse.ArgumentParser(description="Create or restore encrypted VORTEX Railway data backups.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("backup", help="Create today's encrypted daily and monthly snapshots.")
    restore_parser = commands.add_parser("restore", help="Restore one encrypted snapshot while the service is stopped.")
    restore_parser.add_argument("object_name", help="GCS object name, e.g. vortex-backups/daily/2026-10-01.vortex.enc")
    restore_parser.add_argument("--confirm-replace", action="store_true")
    arguments = parser.parse_args(argv)
    if arguments.command == "backup":
        try:
            result = run_scheduled_backup()
        except ValueError as error:
            parser.error(str(error))
    else:
        if not arguments.confirm_replace:
            parser.error("restore requires --confirm-replace after stopping the VORTEX service.")
        try:
            result = restore_backup(arguments.object_name, confirm=True)
        except (FileNotFoundError, OSError, ValueError, sqlite3.Error, zipfile.BadZipFile) as error:
            parser.error(str(error))
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
