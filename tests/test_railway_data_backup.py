import base64
from contextlib import closing
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import zipfile

import agent
from scripts import railway_data_backup as backups


class FakeBlob:
    def __init__(self, bucket, name):
        self.bucket = bucket
        self.name = name
        self.generation = 1
        self.metadata = None

    def exists(self):
        return self.name in self.bucket.objects

    def delete(self, if_generation_match=None):
        self.bucket.objects.pop(self.name, None)

    def download_to_filename(self, filename):
        Path(filename).write_bytes(self.bucket.objects[self.name])


class FakeBucket:
    def __init__(self):
        self.objects = {}
        self.versioning_enabled = False

    def reload(self):
        return None

    def blob(self, name):
        return FakeBlob(self, name)

    def list_blobs(self, prefix):
        return [FakeBlob(self, name) for name in self.objects if name.startswith(prefix)]


class RailwayBackupTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.database = self.root / "app.sqlite3"
        self.uploads = self.root / "uploads"
        self.staging = self.uploads / ".staging"
        self.uploads.mkdir()
        self.staging.mkdir()
        with closing(sqlite3.connect(self.database)) as connection:
            with connection:
                connection.execute("CREATE TABLE example (value TEXT)")
                connection.execute("INSERT INTO example VALUES ('snapshot')")
        self.patches = [
            patch.object(agent, "database_path", return_value=self.database),
            patch.object(agent, "UPLOAD_DIR", self.uploads),
            patch.object(agent, "UPLOAD_STAGING_DIR", self.staging),
        ]
        for active_patch in self.patches:
            active_patch.start()
        self.key = bytes(range(32))

    def tearDown(self):
        for active_patch in reversed(self.patches):
            active_patch.stop()
        self.temporary.cleanup()

    def test_key_parser_requires_exactly_32_bytes(self):
        encoded = base64.urlsafe_b64encode(self.key).decode("ascii")
        self.assertEqual(backups.backup_encryption_key(encoded), self.key)
        with self.assertRaises(ValueError):
            backups.backup_encryption_key("not valid base64!")
        with self.assertRaises(ValueError):
            backups.backup_encryption_key(base64.urlsafe_b64encode(b"short").decode("ascii"))

    def test_encryption_round_trip_and_authentication_failure(self):
        source = self.root / "plain.zip"
        encrypted = self.root / "backup.enc"
        decrypted = self.root / "decrypted.zip"
        source.write_bytes(b"backup payload" * 1000)
        backups.encrypt_backup_file(source, encrypted, self.key)
        backups.decrypt_backup_file(encrypted, decrypted, self.key)
        self.assertEqual(decrypted.read_bytes(), source.read_bytes())

        damaged = bytearray(encrypted.read_bytes())
        damaged[-1] ^= 1
        encrypted.write_bytes(damaged)
        with self.assertRaisesRegex(ValueError, "incorrect or the encrypted backup was changed"):
            backups.decrypt_backup_file(encrypted, decrypted, self.key)
        self.assertFalse(decrypted.exists())

    def test_archive_contains_database_and_completed_uploads_but_not_staging(self):
        (self.uploads / "photo.jpg").write_bytes(b"image bytes")
        (self.staging / "unfinished.part").write_bytes(b"partial")
        archive_path = self.root / "backup.zip"
        manifest = backups.create_backup_archive(archive_path)
        with zipfile.ZipFile(archive_path) as archive:
            self.assertEqual(
                set(archive.namelist()),
                {"database/app.sqlite3", "uploads/photo.jpg", "backup-manifest.json"},
            )
            snapshot = self.root / "snapshot.sqlite"
            snapshot.write_bytes(archive.read("database/app.sqlite3"))
        with closing(sqlite3.connect(snapshot)) as connection:
            self.assertEqual(connection.execute("SELECT value FROM example").fetchone()[0], "snapshot")
        self.assertEqual(manifest["uploadFileCount"], 1)

    def test_rotation_retains_newest_objects(self):
        bucket = FakeBucket()
        for day in range(5):
            name = f"vortex-backups/daily/2026-10-0{day + 1}.vortex.enc"
            bucket.objects[name] = b"backup"
        removed = backups.prune_backup_objects(bucket, "vortex-backups/daily/", 2)
        self.assertEqual(removed, 3)
        self.assertEqual(
            sorted(bucket.objects),
            [
                "vortex-backups/daily/2026-10-04.vortex.enc",
                "vortex-backups/daily/2026-10-05.vortex.enc",
            ],
        )

    def test_bucket_retention_features_that_break_expiry_are_rejected(self):
        bucket = FakeBucket()
        bucket.versioning_enabled = True
        with self.assertRaisesRegex(ValueError, "object versioning"):
            backups.validate_backup_bucket(bucket)
        bucket.versioning_enabled = False
        bucket.soft_delete_policy = SimpleNamespace(retention_duration_seconds=604800)
        with self.assertRaisesRegex(ValueError, "soft-delete"):
            backups.validate_backup_bucket(bucket)

    def test_restore_requires_confirmation_and_reapplies_tombstones(self):
        backup_database = self.root / "backup.sqlite3"
        with closing(sqlite3.connect(backup_database)) as connection:
            with connection:
                connection.execute("CREATE TABLE restored (value TEXT)")
                connection.execute("INSERT INTO restored VALUES ('from backup')")
        archive_path = self.root / "restore.zip"
        with zipfile.ZipFile(archive_path, "w") as archive:
            archive.write(backup_database, "database/app.sqlite3")
            archive.writestr("uploads/picture.jpg", b"restored image")
            archive.writestr(
                "backup-manifest.json",
                json.dumps({"format": "vortex-railway-backup-v1", "databaseFile": "app.sqlite3"}),
            )
        encrypted_path = self.root / "restore.vortex.enc"
        backups.encrypt_backup_file(archive_path, encrypted_path, self.key)
        bucket = FakeBucket()
        object_name = "vortex-backups/daily/2026-10-01.vortex.enc"
        bucket.objects[object_name] = encrypted_path.read_bytes()

        with self.assertRaisesRegex(ValueError, "Pass --confirm-replace"):
            backups.restore_backup(object_name, bucket=bucket, key=self.key)
        with patch.object(backups, "reapply_account_deletion_tombstones", return_value=1) as replay:
            result = backups.restore_backup(object_name, confirm=True, bucket=bucket, key=self.key)
        self.assertEqual(result, {"restored": object_name})
        replay.assert_called_once_with()
        with closing(sqlite3.connect(self.database)) as connection:
            self.assertEqual(connection.execute("SELECT value FROM restored").fetchone()[0], "from backup")
        self.assertEqual((self.uploads / "picture.jpg").read_bytes(), b"restored image")
        self.assertFalse((self.root / ".app.sqlite3.pre-restore").exists())
        self.assertFalse((self.root / ".uploads.pre-restore").exists())

    def test_restore_rolls_back_live_files_if_tombstone_replay_fails(self):
        (self.uploads / "photo.jpg").write_bytes(b"backup image")
        archive_path = self.root / "rollback.zip"
        backups.create_backup_archive(archive_path)
        encrypted_path = self.root / "rollback.vortex.enc"
        backups.encrypt_backup_file(archive_path, encrypted_path, self.key)
        bucket = FakeBucket()
        object_name = "vortex-backups/daily/2026-10-02.vortex.enc"
        bucket.objects[object_name] = encrypted_path.read_bytes()

        with closing(sqlite3.connect(self.database)) as connection:
            connection.execute("UPDATE example SET value = 'live'")
            connection.commit()
        (self.uploads / "photo.jpg").write_bytes(b"live image")
        with patch.object(
            backups,
            "reapply_account_deletion_tombstones",
            side_effect=RuntimeError("Firebase recovery records unavailable"),
        ):
            with self.assertRaisesRegex(RuntimeError, "recovery records unavailable"):
                backups.restore_backup(object_name, confirm=True, bucket=bucket, key=self.key)

        with closing(sqlite3.connect(self.database)) as connection:
            self.assertEqual(connection.execute("SELECT value FROM example").fetchone()[0], "live")
        self.assertEqual((self.uploads / "photo.jpg").read_bytes(), b"live image")
        self.assertFalse((self.root / ".app.sqlite3.pre-restore").exists())
        self.assertFalse((self.root / ".uploads.pre-restore").exists())


class LocalUploadCleanupTests(unittest.TestCase):
    def test_deletion_removes_only_owned_upload_files_and_staging_chunks(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            uploads = root / "uploads"
            staging = uploads / ".staging"
            uploads.mkdir()
            staging.mkdir()
            owned_id = "a" * 32
            other_id = "b" * 32
            staged_id = "c" * 32
            (uploads / f"{owned_id}.jpg").write_bytes(b"owned")
            (uploads / f"{other_id}.jpg").write_bytes(b"other")
            (uploads / f"{owned_id}.json").write_text(
                json.dumps({"firebaseUid": "deleted-user", "extension": "jpg"}),
                encoding="utf-8",
            )
            (uploads / f"{other_id}.json").write_text(
                json.dumps({"firebaseUid": "another-user", "extension": "jpg"}),
                encoding="utf-8",
            )
            (staging / f"{staged_id}.00000000.part").write_bytes(b"chunk")
            (staging / f"{staged_id}.00000000.part.tmp").write_bytes(b"partial")
            (staging / f"{staged_id}.json").write_text(
                json.dumps({"firebaseUid": "deleted-user", "chunkCount": 1}),
                encoding="utf-8",
            )
            with (
                patch.object(agent, "UPLOAD_DIR", uploads),
                patch.object(agent, "UPLOAD_STAGING_DIR", staging),
            ):
                agent.delete_local_account_upload_files("deleted-user")

            self.assertFalse((uploads / f"{owned_id}.jpg").exists())
            self.assertFalse((uploads / f"{owned_id}.json").exists())
            self.assertFalse((staging / f"{staged_id}.00000000.part").exists())
            self.assertFalse((staging / f"{staged_id}.00000000.part.tmp").exists())
            self.assertFalse((staging / f"{staged_id}.json").exists())
            self.assertTrue((uploads / f"{other_id}.jpg").exists())
            self.assertTrue((uploads / f"{other_id}.json").exists())


if __name__ == "__main__":
    unittest.main()
