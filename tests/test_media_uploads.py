import json
import os
from http.server import ThreadingHTTPServer
from pathlib import Path
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

import agent


class MediaUploadApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), agent.AadiHandler)
        cls.server_thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.server_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.server.server_port}"
        cls.original_upload_dir = agent.UPLOAD_DIR
        cls.original_staging_dir = agent.UPLOAD_STAGING_DIR
        cls.original_shared_videos_path = agent.SHARED_VIDEOS_PATH
        cls.original_shared_avatar_path = agent.SHARED_AVATAR_PATH
        cls.original_bind = os.environ.get("AADI_BIND")
        cls.original_access_token = os.environ.get("AADI_ACCESS_TOKEN")
        cls.original_lan_share = os.environ.get("AADI_LAN_SHARE")
        cls.original_lan_cidr = os.environ.get("AADI_LAN_CIDR")
        cls.original_tls_ca_file = os.environ.get("AADI_TLS_CA_FILE")
        os.environ["AADI_BIND"] = "127.0.0.1"
        os.environ["AADI_ACCESS_TOKEN"] = ""

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.server_thread.join(timeout=5)
        agent.UPLOAD_DIR = cls.original_upload_dir
        agent.UPLOAD_STAGING_DIR = cls.original_staging_dir
        agent.SHARED_VIDEOS_PATH = cls.original_shared_videos_path
        agent.SHARED_AVATAR_PATH = cls.original_shared_avatar_path
        if cls.original_bind is None:
            os.environ.pop("AADI_BIND", None)
        else:
            os.environ["AADI_BIND"] = cls.original_bind
        if cls.original_access_token is None:
            os.environ.pop("AADI_ACCESS_TOKEN", None)
        else:
            os.environ["AADI_ACCESS_TOKEN"] = cls.original_access_token
        if cls.original_lan_share is None:
            os.environ.pop("AADI_LAN_SHARE", None)
        else:
            os.environ["AADI_LAN_SHARE"] = cls.original_lan_share
        if cls.original_lan_cidr is None:
            os.environ.pop("AADI_LAN_CIDR", None)
        else:
            os.environ["AADI_LAN_CIDR"] = cls.original_lan_cidr
        if cls.original_tls_ca_file is None:
            os.environ.pop("AADI_TLS_CA_FILE", None)
        else:
            os.environ["AADI_TLS_CA_FILE"] = cls.original_tls_ca_file

    def setUp(self):
        self.temporary_directory = tempfile.TemporaryDirectory()
        agent.UPLOAD_DIR = Path(self.temporary_directory.name) / "uploads"
        agent.UPLOAD_STAGING_DIR = agent.UPLOAD_DIR / ".staging"
        agent.SHARED_VIDEOS_PATH = Path(self.temporary_directory.name) / "shared-videos.json"
        agent.SHARED_AVATAR_PATH = Path(self.temporary_directory.name) / "shared-profile-avatar.json"
        os.environ.pop("AADI_LAN_SHARE", None)
        os.environ.pop("AADI_LAN_CIDR", None)

    def tearDown(self):
        self.temporary_directory.cleanup()

    def request_json(self, path, method="GET", payload=None, headers=None):
        body = payload
        request_headers = dict(headers or {})
        if isinstance(payload, dict):
            body = json.dumps(payload).encode("utf-8")
            request_headers["Content-Type"] = "application/json"
        request = urllib.request.Request(
            f"{self.base_url}{path}", data=body, headers=request_headers, method=method
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.loads(response.read())
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read())

    def test_chunk_upload_resumes_and_streams_with_byte_ranges(self):
        chunk_size = agent.UPLOAD_CHUNK_BYTES
        payload = bytes(range(256)) * (chunk_size // 256) + b"resumable-tail"
        upload_status, upload = self.request_json(
            "/api/uploads/init",
            method="POST",
            payload={
                "fileName": "authorized-video.mp4",
                "contentType": "video/mp4",
                "size": len(payload)
            }
        )
        self.assertEqual(upload_status, 201)
        upload_id = upload["uploadId"]
        first_chunk = payload[:chunk_size]
        status, _ = self.request_json(
            f"/api/uploads/{upload_id}/0",
            method="PUT",
            payload=first_chunk,
            headers={
                "Content-Type": "application/octet-stream",
                "Content-Range": f"bytes 0-{chunk_size - 1}/{len(payload)}"
            }
        )
        self.assertEqual(status, 200)
        status, progress = self.request_json(f"/api/uploads/{upload_id}")
        self.assertEqual(status, 200)
        self.assertEqual(progress["receivedChunks"], [0])

        final_chunk = payload[chunk_size:]
        status, _ = self.request_json(
            f"/api/uploads/{upload_id}/1",
            method="PUT",
            payload=final_chunk,
            headers={
                "Content-Type": "application/octet-stream",
                "Content-Range": f"bytes {chunk_size}-{len(payload) - 1}/{len(payload)}"
            }
        )
        self.assertEqual(status, 200)
        status, completed = self.request_json(
            f"/api/uploads/{upload_id}/complete", method="POST"
        )
        self.assertEqual(status, 201)
        self.assertEqual(completed["size"], len(payload))

        with urllib.request.urlopen(
            f"{self.base_url}{completed['mediaUrl']}", timeout=10
        ) as response:
            self.assertEqual(response.read(), payload)
        request = urllib.request.Request(
            f"{self.base_url}{completed['mediaUrl']}",
            headers={"Range": "bytes=17-63"}
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            self.assertEqual(response.status, 206)
            self.assertEqual(response.read(), payload[17:64])
        status, saved = self.request_json(f"/api/uploads/{upload_id}")
        self.assertEqual(status, 200)
        self.assertTrue(saved["complete"])

    def test_upload_rejects_bad_ranges_and_unsupported_content(self):
        status, invalid = self.request_json(
            "/api/uploads/init",
            method="POST",
            payload={"fileName": "bad.mov", "contentType": "video/x-msvideo", "size": 3}
        )
        self.assertEqual(status, 400)
        self.assertIn("MP4, MKV, WebM, or MOV media", invalid["error"])

        status, upload = self.request_json(
            "/api/uploads/init",
            method="POST",
            payload={"fileName": "clip.mp4", "contentType": "video/mp4", "size": 3}
        )
        self.assertEqual(status, 201)
        status, response = self.request_json(
            f"/api/uploads/{upload['uploadId']}/0",
            method="PUT",
            payload=b"abc",
            headers={
                "Content-Type": "application/octet-stream",
                "Content-Range": "bytes 1-3/3"
            }
        )
        self.assertEqual(status, 400)
        self.assertIn("range is invalid", response["error"])

    def test_matroska_upload_is_served_with_its_container_type(self):
        payload = b"matroska-container-test"
        status, upload = self.request_json(
            "/api/uploads/init",
            method="POST",
            payload={
                "fileName": "cinematic-feature.mkv",
                "contentType": "video/x-matroska",
                "size": len(payload)
            }
        )
        self.assertEqual(status, 201)
        upload_id = upload["uploadId"]
        status, _ = self.request_json(
            f"/api/uploads/{upload_id}/0",
            method="PUT",
            payload=payload,
            headers={
                "Content-Type": "application/octet-stream",
                "Content-Range": f"bytes 0-{len(payload) - 1}/{len(payload)}"
            }
        )
        self.assertEqual(status, 200)
        status, completed = self.request_json(
            f"/api/uploads/{upload_id}/complete", method="POST"
        )
        self.assertEqual(status, 201)
        self.assertTrue(completed["mediaUrl"].endswith(".mkv"))
        with urllib.request.urlopen(f"{self.base_url}{completed['mediaUrl']}", timeout=10) as response:
            self.assertTrue(response.headers["Content-Type"].startswith("video/x-matroska"))
            self.assertEqual(response.read(), payload)

    def test_photo_upload_is_served_with_its_image_content_type(self):
        payload = b"fake-webp-content"
        status, upload = self.request_json(
            "/api/uploads/init",
            method="POST",
            payload={"fileName": "profile.webp", "contentType": "image/webp", "size": len(payload)}
        )
        self.assertEqual(status, 201)
        status, _ = self.request_json(
            f"/api/uploads/{upload['uploadId']}/0",
            method="PUT",
            payload=payload,
            headers={
                "Content-Type": "application/octet-stream",
                "Content-Range": f"bytes 0-{len(payload) - 1}/{len(payload)}"
            }
        )
        self.assertEqual(status, 200)
        status, completed = self.request_json(
            f"/api/uploads/{upload['uploadId']}/complete", method="POST"
        )
        self.assertEqual(status, 201)
        self.assertTrue(completed["mediaUrl"].endswith(".webp"))
        with urllib.request.urlopen(f"{self.base_url}{completed['mediaUrl']}", timeout=10) as response:
            self.assertTrue(response.headers["Content-Type"].startswith("image/webp"))
            self.assertEqual(response.read(), payload)

    def test_upload_api_is_disabled_on_public_bind(self):
        os.environ["AADI_BIND"] = "0.0.0.0"
        try:
            status, response = self.request_json(
                "/api/uploads/init",
                method="POST",
                payload={"fileName": "clip.mp4", "contentType": "video/mp4", "size": 3}
            )
        finally:
            os.environ["AADI_BIND"] = "127.0.0.1"
        self.assertEqual(status, 403)
        self.assertIn("disabled", response["error"])

    def test_lan_upload_access_is_opt_in_and_limited_to_configured_subnet(self):
        os.environ["AADI_BIND"] = "0.0.0.0"
        handler = object.__new__(agent.AadiHandler)
        handler.client_address = ("10.13.151.37", 54000)
        self.assertFalse(handler.local_uploads_enabled())

        os.environ["AADI_LAN_SHARE"] = "1"
        os.environ["AADI_LAN_CIDR"] = "10.13.151.0/24"
        self.assertTrue(handler.local_uploads_enabled())
        self.assertTrue(handler.media_authorized())
        handler.client_address = ("10.13.152.37", 54000)
        self.assertFalse(handler.local_uploads_enabled())
        handler.client_address = ("127.0.0.1", 54000)
        self.assertTrue(handler.local_uploads_enabled())
        os.environ["AADI_BIND"] = "127.0.0.1"

    def test_shared_video_api_requires_explicit_lan_opt_in(self):
        os.environ["AADI_BIND"] = "0.0.0.0"
        status, response = self.request_json("/api/shared-videos")
        self.assertEqual(status, 403)
        self.assertIn("enabled private Wi-Fi", response["error"])

        os.environ["AADI_LAN_SHARE"] = "1"
        os.environ["AADI_LAN_CIDR"] = "10.13.151.0/24"
        status, response = self.request_json("/api/shared-videos")
        self.assertEqual(status, 200)
        self.assertEqual(response["videos"], [])
        os.environ["AADI_BIND"] = "127.0.0.1"

    def test_shared_video_posts_are_saved_and_returned_for_valid_server_media(self):
        upload_id = "a" * 32
        agent.UPLOAD_DIR.mkdir(parents=True)
        (agent.UPLOAD_DIR / f"{upload_id}.mp4").write_bytes(b"video")
        (agent.UPLOAD_DIR / f"{upload_id}.json").write_text(
            json.dumps({"extension": "mp4", "contentType": "video/mp4"}),
            encoding="utf-8"
        )
        capture = {
            "id": "capture-reel-12345678-1234-1234-1234-123456789abc",
            "destination": "reel",
            "type": "video",
            "src": f"/media/uploads/{upload_id}.mp4",
            "caption": "A shared local Reel",
            "speed": 1,
            "createdAt": 1_800_000_000_000
        }
        status, result = self.request_json(
            "/api/shared-videos", method="POST", payload={"capture": capture}
        )
        self.assertEqual(status, 201)
        self.assertTrue(result["saved"])
        status, response = self.request_json("/api/shared-videos")
        self.assertEqual(status, 200)
        self.assertEqual(len(response["videos"]), 1)
        self.assertEqual(response["videos"][0]["id"], capture["id"])
        self.assertEqual(response["videos"][0]["src"], capture["src"])
        status, result = self.request_json(
            f"/api/shared-media?id={capture['id']}", method="DELETE"
        )
        self.assertEqual(status, 200)
        self.assertTrue(result["removed"])
        status, response = self.request_json("/api/shared-media")
        self.assertEqual(status, 200)
        self.assertEqual(response["media"], [])
        status, result = self.request_json(
            "/api/shared-media?id=capture-post-12345678-1234-1234-1234-123456789abc",
            method="DELETE"
        )
        self.assertEqual(status, 400)
        self.assertIn("valid V-Stream ID", result["error"])

    def test_shared_video_posts_reject_unhosted_media(self):
        capture = {
            "id": "capture-post-12345678-1234-1234-1234-123456789abc",
            "destination": "post",
            "type": "video",
            "src": "https://example.invalid/video.mp4",
            "caption": "Must not store external URLs"
        }
        status, result = self.request_json(
            "/api/shared-videos", method="POST", payload={"capture": capture}
        )
        self.assertEqual(status, 400)
        self.assertIn("completed server uploads", result["error"])

    def test_shared_photo_and_profile_avatar_are_available_to_other_devices(self):
        upload_id = "b" * 32
        agent.UPLOAD_DIR.mkdir(parents=True)
        (agent.UPLOAD_DIR / f"{upload_id}.webp").write_bytes(b"photo")
        (agent.UPLOAD_DIR / f"{upload_id}.json").write_text(
            json.dumps({"extension": "webp", "contentType": "image/webp"}),
            encoding="utf-8"
        )
        source = f"/media/uploads/{upload_id}.webp"
        capture = {
            "id": "capture-post-12345678-1234-1234-1234-123456789abc",
            "destination": "post",
            "type": "photo",
            "src": source,
            "caption": "A shared profile photo"
        }
        status, result = self.request_json(
            "/api/shared-media", method="POST", payload={"capture": capture}
        )
        self.assertEqual(status, 201)
        self.assertTrue(result["saved"])
        status, response = self.request_json("/api/shared-media")
        self.assertEqual(status, 200)
        self.assertEqual(response["media"][0]["type"], "photo")
        self.assertEqual(response["media"][0]["src"], source)

        video_id = "c" * 32
        (agent.UPLOAD_DIR / f"{video_id}.mp4").write_bytes(b"video")
        (agent.UPLOAD_DIR / f"{video_id}.json").write_text(
            json.dumps({"extension": "mp4", "contentType": "video/mp4"}),
            encoding="utf-8"
        )
        restored = {
            "id": "restored-reel-entry",
            "destination": "reel",
            "type": "video",
            "src": f"/media/uploads/{video_id}.mp4",
            "caption": "Restored from the local profile grid"
        }
        status, result = self.request_json(
            "/api/shared-media", method="POST", payload={"capture": restored}
        )
        self.assertEqual(status, 201)
        self.assertTrue(result["saved"])
        status, response = self.request_json("/api/shared-media")
        self.assertEqual(status, 200)
        self.assertEqual(len(response["media"]), 2)
        self.assertEqual(response["media"][1]["id"], restored["id"])

        status, result = self.request_json(
            "/api/profile-avatar", method="POST", payload={"src": source}
        )
        self.assertEqual(status, 200)
        self.assertTrue(result["saved"])
        status, response = self.request_json("/api/profile-avatar")
        self.assertEqual(status, 200)
        self.assertEqual(response["src"], source)

    def test_profile_avatar_rejects_unhosted_or_non_image_media(self):
        status, response = self.request_json(
            "/api/profile-avatar", method="POST", payload={"src": "https://example.invalid/avatar.webp"}
        )
        self.assertEqual(status, 400)
        self.assertIn("uploaded JPEG, PNG, or WebP", response["error"])

    def test_pwa_assets_are_served_from_root_scope(self):
        expected_types = {
            "/manifest.json": "application/manifest+json",
            "/sw.js": "application/javascript",
            "/icon-192.svg": "image/svg+xml",
            "/icon-512.svg": "image/svg+xml",
        }
        for path, content_type in expected_types.items():
            with self.subTest(path=path):
                with urllib.request.urlopen(f"{self.base_url}{path}", timeout=10) as response:
                    self.assertEqual(response.status, 200)
                    self.assertTrue(response.headers["Content-Type"].startswith(content_type))
                    self.assertGreater(len(response.read()), 0)
        with urllib.request.urlopen(f"{self.base_url}/manifest.json", timeout=10) as response:
            manifest = json.loads(response.read())
        self.assertEqual(manifest["name"], "Vortex")
        self.assertEqual(manifest["display"], "standalone")
        self.assertEqual(manifest["start_url"], "/")
        self.assertEqual(len(manifest["icons"]), 2)
        self.assertTrue(all(icon["sizes"] == "any" for icon in manifest["icons"]))
        with urllib.request.urlopen(f"{self.base_url}/", timeout=10) as response:
            page = response.read().decode("utf-8")
        self.assertIn('<link rel="manifest" href="/manifest.json">', page)
        self.assertIn('navigator.serviceWorker.register("/sw.js")', page)

    def test_local_ca_download_route_requires_configuration(self):
        os.environ.pop("AADI_TLS_CA_FILE", None)
        status, response = self.request_json("/.well-known/vortex-local-ca.crt")
        self.assertEqual(status, 404)
        self.assertIn("not configured", response["error"])

    def test_local_ca_download_route_serves_only_the_public_certificate(self):
        ca_certificate = b"-----BEGIN CERTIFICATE-----\ntest-public-ca\n-----END CERTIFICATE-----\n"
        ca_path = Path(self.temporary_directory.name) / "vortex-local-ca.crt"
        ca_path.write_bytes(ca_certificate)
        os.environ["AADI_TLS_CA_FILE"] = str(ca_path)
        with urllib.request.urlopen(
            f"{self.base_url}/.well-known/vortex-local-ca.crt", timeout=10
        ) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers["Content-Type"], "application/x-x509-ca-cert")
            self.assertEqual(response.read(), ca_certificate)


if __name__ == "__main__":
    unittest.main()
