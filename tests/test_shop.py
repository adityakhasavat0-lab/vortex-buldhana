import base64
import datetime
import hashlib
import hmac
import io
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import agent
from scripts import seed_shop_demo_products


class VortexShopTests(unittest.TestCase):
    def setUp(self):
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary_directory.cleanup)
        database_override = patch(
            "agent.database_path",
            return_value=Path(self.temporary_directory.name) / "shop.sqlite3",
        )
        database_override.start()
        self.addCleanup(database_override.stop)
        environment = patch.dict(
            "os.environ",
            {
                "AADI_PUBLIC_API": "1",
                "VORTEX_SHOP_CITY": "Buldhana",
                "VORTEX_SHOP_PIN_CODE": "443001",
                "VORTEX_SHOP_DELIVERY_FEE_PAISE": "5000",
            },
            clear=False,
        )
        environment.start()
        self.addCleanup(environment.stop)
        agent.initialize_database()

    @staticmethod
    def request_handler(
        body=None,
        uid="seller-uid",
        username="local.seller",
        path="",
        role="approved_seller",
        approved=True,
    ):
        handler = object.__new__(agent.AadiHandler)
        payload = json.dumps(body or {}).encode("utf-8")
        handler.headers = {"Content-Length": str(len(payload))}
        handler.rfile = io.BytesIO(payload)
        handler.path = path
        handler._firebase_user = {
            "uid": uid,
            "name": username,
            "email_verified": True,
        }
        handler.responses = []
        handler.send_json = lambda status, value: handler.responses.append((status, value))
        slot = int(hashlib.sha256(uid.encode("utf-8")).hexdigest()[:8], 16) % 999999 + 1
        install_key = hashlib.sha256(f"{uid}:install".encode("utf-8")).hexdigest()
        with agent.connect_database() as connection:
            connection.execute(
                """
                INSERT INTO vortex_accounts (
                    firebase_uid, slot, install_key, profile_json, role, is_approved_seller
                ) VALUES (?, ?, ?, '{}', ?, ?)
                ON CONFLICT(firebase_uid) DO UPDATE SET
                    role = excluded.role,
                    is_approved_seller = excluded.is_approved_seller
                """,
                (uid, slot, install_key, role, int(approved)),
            )
        return handler

    def create_product(
        self,
        seller_uid="seller-uid",
        market_tier="local",
        price_paise=12500,
        mrp_paise=0,
        images=None,
        videos=None,
        compatibility="",
    ):
        image = b"\x89PNG\r\n\x1a\n" + b"small-test-image"
        request = {
            "sellerUsername": "local.seller",
            "shopName": "Buldhana Basket House",
            "title": "Handmade basket",
            "pricePaise": price_paise,
            "mrpPaise": mrp_paise,
            "category": "Homemade",
            "marketTier": market_tier,
            "description": "Locally made",
            "pickupAddress": "12 Market Road, Buldhana",
            "pickupPin": "443001",
            "sellerPhone": "9876543210",
            "imageData": "data:image/png;base64," + base64.b64encode(image).decode("ascii"),
            "compatibility": compatibility,
        }
        if images is not None:
            request["images"] = images
        if videos is not None:
            request["videos"] = videos
        handler = self.request_handler(request, uid=seller_uid)
        handler.media_upload_metadata = lambda upload_id: {
            "extension": "jpg" if upload_id == "a" * 32 else (
                "webp" if upload_id == "b" * 32 else "mp4"
            ),
            "contentType": "image/jpeg" if upload_id in {"a" * 32, "b" * 32} else "video/mp4",
            "size": 1024,
            "firebaseUid": seller_uid,
        }
        handler.owns_firebase_resource = lambda _metadata: True
        handler.create_shop_product()
        status, response = handler.responses[-1]
        self.assertEqual(status, 201)
        return response["product"]

    def owner_handler(self, body=None, path=""):
        owner = self.request_handler(
            body,
            uid=agent.VORTEX_OWNER_UID,
            role="admin",
            approved=False,
            path=path,
        )
        owner.require_vortex_owner = lambda: True
        return owner

    def create_cart_order(self, product, quantity=1, payment_method="COD", suffix="00000001"):
        subtotal = product["pricePaise"] * quantity
        total = subtotal + (1500 if subtotal < 19_900 else 0)
        checkout = self.request_handler(
            {
                "items": [{"productId": product["id"], "quantity": quantity}],
                "checkoutReference": f"VS-250101-{suffix}",
                "expectedTotalPaise": total,
                "buyerUsername": "buyer.user",
                "buyerName": "Buyer Example",
                "buyerPhone": "9876543210",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "paymentMethod": payment_method,
            },
            uid=f"buyer-{suffix}",
        )
        checkout.create_marketplace_checkout()
        self.assertEqual(checkout.responses[-1][0], 201)
        return checkout.responses[-1][1]["orders"]

    @staticmethod
    def seller_profile_request(**overrides):
        image = b"\x89PNG\r\n\x1a\n" + b"seller-profile-image"
        return {
            "email": "seller@example.com",
            "name": "Local Seller",
            "phone": "9876543210",
            "address": "12 Market Road, Buldhana",
            "businessName": "Buldhana Seller Shop",
            "collectionName": "Festival Collection",
            "marketTier": "local",
            "commissionRupees": "5",
            "imageData": "data:image/png;base64," + base64.b64encode(image).decode("ascii"),
            **overrides,
        }

    def create_approved_seller_profile(self, commission_rupees="5"):
        owner = self.request_handler(
            self.seller_profile_request(commissionRupees=commission_rupees),
            uid="owner-uid",
            role="admin",
            approved=False,
        )
        owner.create_owner_seller_profile()
        status, result = owner.responses[-1]
        self.assertEqual(status, 201)
        owner.resolve_owner_seller_profile(result["id"], "approve")
        self.assertEqual(owner.responses[-1][0], 200)
        seller = self.request_handler(uid="seller-uid", role="user", approved=False)
        self.assertFalse(agent.AadiHandler.link_approved_seller_profile(
            "seller-uid",
            {"email": "seller@example.com", "email_verified": False},
        ))
        self.assertFalse(agent.AadiHandler.link_approved_seller_profile(
            "seller-uid",
            {"email": "other@example.com", "email_verified": True},
        ))
        self.assertTrue(agent.AadiHandler.link_approved_seller_profile(
            "seller-uid",
            {"email": "seller@example.com", "email_verified": True},
        ))
        return result["id"]

    def test_owner_seller_onboarding_requires_admin_and_validates_profile_image(self):
        seller = self.request_handler(
            self.seller_profile_request(),
            uid="seller-uid",
            role="approved_seller",
        )
        seller.create_owner_seller_profile()
        self.assertEqual(seller.responses[-1][0], 403)

        owner = self.request_handler(
            self.seller_profile_request(imageData="data:image/png;base64,ZmFrZQ=="),
            uid="owner-uid",
            role="admin",
            approved=False,
        )
        owner.create_owner_seller_profile()
        self.assertEqual(owner.responses[-1][0], 400)
        self.assertIn("seller image", owner.responses[-1][1]["error"].lower())

        owner = self.request_handler(
            self.seller_profile_request(),
            uid="owner-uid",
            role="admin",
            approved=False,
        )
        owner.create_owner_seller_profile()
        self.assertEqual(owner.responses[-1][0], 201)
        listed = self.request_handler(uid="owner-uid", role="admin", approved=False)
        listed.get_owner_seller_access()
        self.assertEqual(listed.responses[-1][0], 200)
        self.assertEqual(listed.responses[-1][1]["sellerProfiles"][0]["status"], "pending")
        self.assertNotIn("imageData", listed.responses[-1][1]["sellerProfiles"][0])

    def test_owner_approved_seller_dashboard_tracks_eligible_commission_and_returns(self):
        self.create_approved_seller_profile()
        exactly_two_hundred = self.create_product(price_paise=20_000)
        above_two_hundred = self.create_product(price_paise=20_100)
        buyer = self.request_handler(
            {
                "items": [
                    {"productId": exactly_two_hundred["id"], "quantity": 3},
                    {"productId": above_two_hundred["id"], "quantity": 2},
                ],
                "checkoutReference": "VS-250101-00000001",
                "expectedTotalPaise": 100_200,
                "buyerUsername": "buyer.user",
                "buyerName": "Buyer Example",
                "buyerPhone": "9876543210",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "deliveryDate": "2099-12-31",
                "deliverySlot": "6 PM",
                "paymentMethod": "COD",
            },
            uid="buyer-uid",
        )
        buyer.create_marketplace_checkout()
        self.assertEqual(buyer.responses[-1][0], 201)
        orders = buyer.responses[-1][1]["orders"]
        self.assertEqual([order["commissionPaise"] for order in orders], [0, 1000])

        seller = self.request_handler(uid="seller-uid", role="approved_seller")
        seller.get_shop_seller_dashboard()
        status, dashboard = seller.responses[-1]
        self.assertEqual(status, 200)
        self.assertEqual(dashboard["metrics"]["todayOrders"], 1)
        self.assertEqual(dashboard["metrics"]["commissionAccruedPaise"], 1000)
        self.assertEqual(dashboard["metrics"]["todayCommissionPaise"], 1000)
        self.assertEqual(dashboard["seller"]["commissionPaisePerItem"], 500)

        owner = self.request_handler(uid="owner-uid", role="admin", approved=False)
        for action in ("accept", "packed"):
            owner.resolve_owner_order(orders[0]["id"], action)
            self.assertEqual(owner.responses[-1][0], 200)
        rider_create = self.owner_handler({
            "name": "Seller Test Rider",
            "phone": "9876543211",
            "monthlySalaryRupees": "12000",
        })
        rider_create.save_owner_rider()
        assignment = self.owner_handler({
            "riderId": rider_create.responses[-1][1]["riderId"],
        })
        assignment.assign_owner_order_rider(orders[0]["id"])
        self.assertEqual(assignment.responses[-1][0], 200)
        for action in ("out-for-delivery", "delivered"):
            owner.resolve_owner_order(orders[0]["id"], action)
            self.assertEqual(owner.responses[-1][0], 200)
        owner.resolve_owner_order(orders[1]["id"], "return")
        self.assertEqual(owner.responses[-1][0], 200)
        seller.get_shop_seller_dashboard()
        returned_dashboard = seller.responses[-1][1]
        self.assertEqual(len(returned_dashboard["returns"]), 1)
        self.assertEqual(returned_dashboard["returns"][0]["status"], "Returned")
        self.assertEqual(returned_dashboard["metrics"]["commissionAccruedPaise"], 0)
        self.assertEqual(returned_dashboard["metrics"]["todaySalesPaise"], 60_000)

    def test_unapproved_seller_cannot_read_seller_performance(self):
        seller = self.request_handler(uid="seller-uid", role="user", approved=False)
        seller.get_shop_seller_dashboard()
        self.assertEqual(seller.responses[-1][0], 403)

    def test_product_listing_persists_multiple_photos_and_video_uploads(self):
        image_urls = [
            f"/media/uploads/{'a' * 32}.jpg",
            f"/media/uploads/{'b' * 32}.webp",
        ]
        video_urls = [
            f"/media/uploads/{'c' * 32}.mp4",
            f"/media/uploads/{'d' * 32}.mp4",
        ]

        product = self.create_product(
            images=image_urls,
            videos=video_urls,
            compatibility="Works with Android 13+",
        )

        self.assertEqual(product["images"], image_urls)
        self.assertEqual(product["videos"], video_urls)
        self.assertEqual(product["compatibility"], "Works with Android 13+")

    def test_product_listing_rejects_unowned_or_unsupported_media_references(self):
        handler = self.request_handler({
            "sellerUsername": "local.seller",
            "title": "Product with forged media",
            "pricePaise": 12500,
            "mrpPaise": 0,
            "category": "Electronics",
            "description": "",
            "pickupAddress": "12 Market Road, Buldhana",
            "pickupPin": "443001",
            "sellerPhone": "9876543210",
            "imageData": "data:image/png;base64,"
            + base64.b64encode(b"\x89PNG\r\n\x1a\nvalid-test-png").decode("ascii"),
            "images": [f"/media/uploads/{'a' * 32}.jpg"],
        })
        handler.media_upload_metadata = lambda _upload_id: None
        handler.create_shop_product()

        self.assertEqual(handler.responses[-1][0], 400)
        self.assertIn("uploaded by your signed-in", handler.responses[-1][1]["error"])

    def test_product_listing_rejects_oversized_additional_photos(self):
        image_id = "a" * 32
        handler = self.request_handler({
            "sellerUsername": "local.seller",
            "title": "Large photo listing",
            "pricePaise": 12500,
            "mrpPaise": 0,
            "category": "Electronics",
            "description": "",
            "pickupAddress": "12 Market Road, Buldhana",
            "pickupPin": "443001",
            "sellerPhone": "9876543210",
            "imageData": "data:image/png;base64,"
            + base64.b64encode(b"\x89PNG\r\n\x1a\nvalid-test-png").decode("ascii"),
            "images": [f"/media/uploads/{image_id}.jpg"],
        })
        handler.media_upload_metadata = lambda _upload_id: {
            "extension": "jpg",
            "contentType": "image/jpeg",
            "size": 8 * 1024 * 1024 + 1,
            "firebaseUid": "seller-uid",
        }
        handler.owns_firebase_resource = lambda _metadata: True
        handler.create_shop_product()

        self.assertEqual(handler.responses[-1][0], 400)
        self.assertIn("up to 8 MB", handler.responses[-1][1]["error"])

    def test_product_update_preserves_uploaded_media_when_only_details_change(self):
        image_url = f"/media/uploads/{'a' * 32}.jpg"
        video_url = f"/media/uploads/{'c' * 32}.mp4"
        product = self.create_product(images=[image_url], videos=[video_url])
        handler = self.request_handler({
            "title": "Updated basket",
        })
        handler.media_upload_metadata = lambda upload_id: {
            "extension": "jpg" if upload_id == "a" * 32 else "mp4",
            "contentType": "image/jpeg" if upload_id == "a" * 32 else "video/mp4",
            "size": 1024,
            "firebaseUid": "seller-uid",
        }
        handler.owns_firebase_resource = lambda _metadata: True
        handler.update_shop_product(product["id"])

        self.assertEqual(handler.responses[-1][0], 200)
        self.assertEqual(handler.responses[-1][1]["product"]["images"], [image_url])
        self.assertEqual(handler.responses[-1][1]["product"]["videos"], [video_url])

    def test_public_shop_listing_never_exposes_seller_contact_or_pickup(self):
        product = self.create_product()
        handler = self.request_handler(path="/api/shop/products?limit=24&offset=0")
        handler.get_shop_products()

        status, response = handler.responses[-1]
        self.assertEqual(status, 200)
        self.assertEqual(response["city"], "Buldhana")
        self.assertEqual(response["pinCode"], "443001")
        self.assertEqual(response["deliveryFeePaise"], 1500)
        self.assertEqual(response["freeDeliveryThresholdPaise"], 19900)
        self.assertEqual(response["products"][0]["id"], product["id"])
        self.assertEqual(response["products"][0]["marketTier"], "local")
        self.assertEqual(response["products"][0]["images"], [])
        self.assertEqual(response["products"][0]["videos"], [])
        self.assertTrue(response["products"][0]["imageData"].startswith("data:image/"))
        self.assertNotIn("sellerPhone", response["products"][0])
        self.assertNotIn("pickupAddress", response["products"][0])

    def test_guest_can_read_product_and_trending_feeds_without_firebase_auth(self):
        self.create_product()
        for path in (
            "/api/shop/products?limit=24&offset=0",
            "/api/shop/products?trending=1&limit=24&offset=0",
            "/api/shop/products?featured=1&trending=1&limit=4&offset=0",
        ):
            with self.subTest(path=path):
                handler = self.request_handler(path=path)
                handler._firebase_user = {}
                handler.require_firebase_auth = lambda: self.fail(
                    "Public catalog reads must not require Firebase authentication."
                )
                handler.do_GET()

                self.assertEqual(handler.responses[-1][0], 200)
                self.assertTrue(handler.responses[-1][1]["products"])

    def test_guest_can_read_shop_checkout_config_without_auth_or_embed_proxy(self):
        handler = self.request_handler(path="/api/shop/config")
        handler.aadi_embed_path = lambda: self.fail("Shop config should be handled as a public route.")
        with patch.dict(
            "os.environ",
            {"VORTEX_UPI_QR_IMAGE_URL": "", "VORTEX_UPI_QR_LABEL": ""},
        ):
            handler.do_GET()

        self.assertEqual(handler.responses[-1][0], 200)
        self.assertTrue(handler.responses[-1][1]["upiQrIsDemo"])

    def test_catalog_accepts_a_bounded_batch_of_current_cart_products(self):
        first = self.create_product()
        second = self.create_product(seller_uid="second-seller")
        handler = self.request_handler(
            path=f"/api/shop/products?productIds={first['id']},{second['id']}&limit=48"
        )
        handler.get_shop_products()

        status, response = handler.responses[-1]
        self.assertEqual(status, 200)
        self.assertEqual({item["id"] for item in response["products"]}, {first["id"], second["id"]})

    def test_public_runtime_config_points_to_the_railway_api_origin(self):
        handler = self.request_handler(path="/vortex-config.json")
        handler.serve_fixed_asset = lambda path, _content_type, **_kwargs: handler.send_json(
            200, json.loads(path.read_text(encoding="utf-8"))
        )
        with patch.dict("os.environ", {"VORTEX_API_BASE_URL": ""}):
            handler.do_GET()

        self.assertEqual(handler.responses[-1][0], 200)
        self.assertEqual(
            handler.responses[-1][1]["apiBaseUrl"],
            "https://vortex-buldhana-production-3578eef3.up.railway.app",
        )

    def test_normal_user_cannot_create_or_edit_products(self):
        request = {
            "sellerUsername": "local.seller",
            "title": "Handmade basket",
            "pricePaise": 12500,
            "category": "Homemade",
            "marketTier": "local",
            "description": "Locally made",
            "pickupAddress": "12 Market Road, Buldhana",
            "pickupPin": "443001",
            "sellerPhone": "9876543210",
            "imageData": "data:image/png;base64,"
            + base64.b64encode(b"\x89PNG\r\n\x1a\nsmall-test-image").decode("ascii"),
        }
        create = self.request_handler(request, role="user", approved=False)
        create.create_shop_product()
        self.assertEqual(create.responses[-1][0], 403)

        update = self.request_handler(
            {"title": "Updated"},
            uid="seller-uid",
            role="user",
            approved=False,
            path="/api/shop/products/shop-00000000000000000000000000000000",
        )
        update.update_shop_product("shop-00000000000000000000000000000000")
        self.assertEqual(update.responses[-1][0], 403)

        delete = self.request_handler(
            uid="seller-uid",
            role="user",
            approved=False,
            path="/api/shop/products/shop-00000000000000000000000000000000",
        )
        delete.delete_shop_product("shop-00000000000000000000000000000000")
        self.assertEqual(delete.responses[-1][0], 403)

    def test_blocked_seller_cannot_create_products(self):
        uid = "blocked-seller"
        self.request_handler(uid=uid, role="approved_seller", approved=True)
        with agent.connect_database() as connection:
            connection.execute(
                "INSERT INTO blocked_sellers (user_id, blocked_by, blocked_at) VALUES (?, ?, ?)",
                (uid, "owner", 1),
            )
        handler = self.request_handler(uid=uid, role="approved_seller", approved=True)
        handler.create_shop_product()
        self.assertEqual(handler.responses[-1][0], 403)

    def test_marketplace_cod_checkout_creates_one_order_per_product(self):
        product = self.create_product()
        checkout = self.request_handler(
            {
                "productIds": [product["id"]],
                "buyerUsername": "buyer.user",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "paymentMethod": "COD",
            },
            uid="buyer-uid",
        )
        checkout.create_marketplace_checkout()
        status, response = checkout.responses[-1]
        self.assertEqual(status, 201)
        self.assertEqual(len(response["orders"]), 1)
        self.assertEqual(response["orders"][0]["paymentMethod"], "COD")
        self.assertEqual(response["orders"][0]["paymentStatus"], "pending")
        self.assertEqual(response["orders"][0]["deliveryFeePaise"], 1500)
        self.assertEqual(response["orders"][0]["totalPaise"], product["pricePaise"] + 1500)

    def test_marketplace_single_product_checkout_gets_free_delivery_at_threshold(self):
        product = self.create_product(price_paise=19_900)
        checkout = self.request_handler(
            {
                "productIds": [product["id"]],
                "buyerUsername": "buyer.user",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "paymentMethod": "COD",
            },
            uid="buyer-uid",
        )
        checkout.create_marketplace_checkout()

        status, response = checkout.responses[-1]
        self.assertEqual(status, 201)
        self.assertEqual(response["orders"][0]["deliveryFeePaise"], 0)
        self.assertEqual(response["orders"][0]["totalPaise"], 19_900)

    def test_cart_checkout_persists_quantity_and_applies_free_delivery_threshold(self):
        product = self.create_product()
        below_threshold = self.request_handler(
            {
                "items": [{"productId": product["id"], "quantity": 1}],
                "checkoutReference": "VS-250101-00000001",
                "expectedTotalPaise": 14000,
                "buyerUsername": "buyer.user",
                "buyerName": "Buyer Example",
                "buyerPhone": "9876543210",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "deliveryDate": "2099-12-31",
                "deliverySlot": "6 PM",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "paymentMethod": "UPI_QR",
                "upiReference": "ABCD123456789",
            },
            uid="buyer-uid",
        )
        below_threshold.create_marketplace_checkout()
        status, response = below_threshold.responses[-1]
        self.assertEqual(status, 201)
        order = response["orders"][0]
        self.assertEqual(order["quantity"], 1)
        self.assertEqual(order["deliveryFeePaise"], 1500)
        self.assertEqual(order["totalPaise"], 14000)
        self.assertEqual(order["buyerName"], "Buyer Example")
        self.assertEqual(order["buyerPhone"], "9876543210")
        self.assertEqual(order["paymentMethod"], "UPI_QR")
        self.assertEqual(order["paymentStatus"], "PAYMENT_PENDING_VERIFICATION")
        self.assertEqual(order["upiReference"], "ABCD123456789")
        self.assertEqual(order["id"], "VS-250101-00000001")
        self.assertEqual(order["deliveryDate"], "2099-12-31")
        self.assertEqual(order["deliverySlot"], "6 PM")

        duplicate = self.request_handler(
            {
                "items": [{"productId": product["id"], "quantity": 1}],
                "checkoutReference": "VS-250101-00000001",
                "expectedTotalPaise": 14000,
                "buyerUsername": "buyer.user",
                "buyerName": "Buyer Example",
                "buyerPhone": "9876543210",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "deliveryDate": "2099-12-31",
                "deliverySlot": "6 PM",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "paymentMethod": "UPI_QR",
                "upiReference": "ABCD123456789",
            },
            uid="buyer-uid",
        )
        duplicate.create_marketplace_checkout()
        self.assertEqual(duplicate.responses[-1][0], 200)
        self.assertEqual(duplicate.responses[-1][1]["orders"][0]["id"], order["id"])

        buyer_dashboard = self.request_handler(uid="buyer-uid")
        buyer_dashboard.get_shop_dashboard()
        self.assertEqual(buyer_dashboard.responses[-1][0], 200)
        self.assertEqual(buyer_dashboard.responses[-1][1]["orders"][0]["id"], order["id"])
        owner_queue = self.request_handler(
            uid=agent.VORTEX_OWNER_UID,
            username="adityaking.000001",
            role="admin",
        )
        owner_queue.get_owner_order_queue()
        self.assertEqual(owner_queue.responses[-1][0], 200)
        self.assertEqual(owner_queue.responses[-1][1]["orders"][0]["id"], order["id"])

        above_threshold = self.request_handler(
            {
                "items": [{"productId": product["id"], "quantity": 2}],
                "checkoutReference": "VS-250101-00000002",
                "expectedTotalPaise": 25000,
                "buyerUsername": "buyer.user",
                "buyerName": "Buyer Example",
                "buyerPhone": "9876543210",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "deliveryDate": "2099-12-31",
                "deliverySlot": "12 PM",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "paymentMethod": "COD",
            },
            uid="buyer-uid",
        )
        above_threshold.create_marketplace_checkout()
        status, response = above_threshold.responses[-1]
        self.assertEqual(status, 201)
        self.assertEqual(response["orders"][0]["quantity"], 2)
        self.assertEqual(response["orders"][0]["deliveryFeePaise"], 0)
        self.assertEqual(response["orders"][0]["totalPaise"], 25000)
        self.assertEqual(response["orders"][0]["paymentStatus"], "pending")
        self.assertEqual(response["orders"][0]["upiReference"], "")

        threshold_product = self.create_product(
            seller_uid="threshold-seller",
            price_paise=19900,
        )
        at_threshold = self.request_handler(
            {
                "items": [{"productId": threshold_product["id"], "quantity": 1}],
                "checkoutReference": "VS-250101-00000003",
                "expectedTotalPaise": 19900,
                "buyerUsername": "buyer.user",
                "buyerName": "Buyer Example",
                "buyerPhone": "9876543210",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "paymentMethod": "COD",
            },
            uid="buyer-uid",
        )
        at_threshold.create_marketplace_checkout()
        status, response = at_threshold.responses[-1]
        self.assertEqual(status, 201)
        self.assertEqual(response["orders"][0]["deliveryFeePaise"], 0)
        self.assertEqual(response["orders"][0]["totalPaise"], 19900)

    def test_cart_checkout_rate_limits_user_and_phone(self):
        product = self.create_product()
        status = 0
        for index in range(agent.SHOP_CHECKOUT_RATE_LIMIT + 1):
            checkout = self.request_handler(
                {
                    "items": [{"productId": product["id"], "quantity": 1}],
                    "checkoutReference": f"VS-250101-{index + 1:08X}",
                    "expectedTotalPaise": 14000,
                    "buyerUsername": "buyer.user",
                    "buyerName": "Buyer Example",
                    "buyerPhone": "9876543210",
                    "dropAddress": "12 Ganesh Nagar, Buldhana",
                    "dropCity": "Buldhana",
                    "dropPin": "443001",
                    "paymentMethod": "COD",
                },
                uid="buyer-uid",
            )
            checkout.create_marketplace_checkout()
            status = checkout.responses[-1][0]
        self.assertEqual(status, 429)

    def test_cart_checkout_requires_buyer_details_and_current_total(self):
        product = self.create_product()
        valid = {
            "items": [{"productId": product["id"], "quantity": 1}],
            "checkoutReference": "VS-250101-00000001",
            "expectedTotalPaise": 14000,
            "buyerUsername": "buyer.user",
            "buyerName": "Buyer Example",
            "buyerPhone": "9876543210",
            "dropAddress": "12 Ganesh Nagar, Buldhana",
            "dropCity": "Buldhana",
            "dropPin": "443001",
            "paymentMethod": "COD",
        }
        invalid_cases = (
            {"buyerName": "  "},
            {"buyerPhone": "123"},
            {"dropAddress": ""},
            {"expectedTotalPaise": 15000},
            {"deliveryDate": "2099-02-31"},
            {"deliverySlot": "9 PM"},
            {"deliveryDate": "2000-01-01"},
        )
        for overrides in invalid_cases:
            with self.subTest(overrides=overrides):
                request = {**valid, **overrides}
                checkout = self.request_handler(request, uid="buyer-uid")
                checkout.create_marketplace_checkout()
                self.assertEqual(checkout.responses[-1][0], 400)

    def test_owner_and_approved_unblocked_partner_can_place_self_orders(self):
        cases = (
            (agent.VORTEX_OWNER_UID, "admin", False),
            ("approved-partner", "approved_seller", True),
        )
        for index, (uid, role, approved) in enumerate(cases, start=1):
            with self.subTest(uid=uid):
                product = self.create_product(seller_uid=uid)
                checkout = self.request_handler(
                    {
                        "items": [{"productId": product["id"], "quantity": 1}],
                        "checkoutReference": f"VS-250101-{index:08X}",
                        "expectedTotalPaise": 14000,
                        "buyerUsername": "buyer.user",
                        "buyerName": "Buyer Example",
                        "buyerPhone": "9876543210",
                        "dropAddress": "12 Ganesh Nagar, Buldhana",
                        "dropCity": "Buldhana",
                        "dropPin": "443001",
                        "paymentMethod": "COD",
                    },
                    uid=uid,
                    username="buyer.user",
                    role=role,
                    approved=approved,
                )
                checkout.create_marketplace_checkout()

                status, response = checkout.responses[-1]
                self.assertEqual(status, 201)
                self.assertEqual(response["orders"][0]["deliverySlots"], "12 PM & 6 PM")
                if uid == agent.VORTEX_OWNER_UID:
                    owner_queue = self.request_handler(
                        uid=agent.VORTEX_OWNER_UID,
                        username=agent.VORTEX_OWNER_USERNAME,
                        role="admin",
                        approved=False,
                    )
                    owner_queue.get_owner_order_queue()
                    queued_orders = owner_queue.responses[-1][1]["orders"]
                    self.assertIn(response["orders"][0]["id"], [order["id"] for order in queued_orders])

    def test_normal_or_blocked_seller_cannot_self_order(self):
        for index, (uid, role, approved, blocked) in enumerate(
            (
                ("normal-user", "user", False, False),
                ("blocked-partner", "approved_seller", True, True),
            ),
            start=1,
        ):
            with self.subTest(uid=uid):
                product = self.create_product(seller_uid=uid)
                if blocked:
                    with agent.connect_database() as connection:
                        connection.execute(
                            "INSERT INTO blocked_sellers (user_id, blocked_by, blocked_at) VALUES (?, ?, ?)",
                            (uid, "owner", 1),
                        )
                checkout = self.request_handler(
                    {
                        "items": [{"productId": product["id"], "quantity": 1}],
                        "checkoutReference": f"VS-250101-{index:08X}",
                        "expectedTotalPaise": 14000,
                        "buyerUsername": "buyer.user",
                        "buyerName": "Buyer Example",
                        "buyerPhone": "9876543210",
                        "dropAddress": "12 Ganesh Nagar, Buldhana",
                        "dropCity": "Buldhana",
                        "dropPin": "443001",
                        "paymentMethod": "COD",
                    },
                    uid=uid,
                    username="buyer.user",
                    role=role,
                    approved=approved,
                )
                checkout.create_marketplace_checkout()

                status, response = checkout.responses[-1]
                self.assertEqual(status, 400)
                self.assertIn("own listing", response["error"])

    def test_cart_checkout_rejects_invalid_quantity_and_buyer_phone(self):
        product = self.create_product()
        checkout = self.request_handler(
            {
                "items": [{"productId": product["id"], "quantity": 0}],
                "buyerUsername": "buyer.user",
                "buyerName": "Buyer Example",
                "buyerPhone": "123",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "paymentMethod": "COD",
            },
            uid="buyer-uid",
        )
        checkout.create_marketplace_checkout()
        self.assertEqual(checkout.responses[-1][0], 400)

    def test_marketplace_razorpay_signature_is_verified(self):
        product = self.create_product()
        order_id = "order_12345678"
        payment_id = "pay_12345678"
        secret = "test-secret"
        signature = hmac.new(
            secret.encode("utf-8"),
            f"{order_id}|{payment_id}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        with agent.connect_database() as connection:
            connection.execute(
                """
                INSERT INTO shop_payment_sessions (
                    razorpay_order_id, buyer_uid, items_json, amount_paise, created_at
                ) VALUES (?, ?, ?, ?, ?)
                """,
                (
                    order_id, "buyer-uid",
                    json.dumps([{"productId": product["id"], "quantity": 1}]),
                    product["pricePaise"] + agent.AadiHandler.shop_delivery_fee_paise(product["pricePaise"]),
                    int(datetime.datetime.now().timestamp() * 1000),
                ),
            )
        checkout = self.request_handler(
            {
                "productIds": [product["id"]],
                "buyerUsername": "buyer.user",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "paymentMethod": "RAZORPAY",
                "razorpayOrderId": order_id,
                "razorpayPaymentId": payment_id,
                "razorpaySignature": signature,
            },
            uid="buyer-uid",
        )
        with patch.object(
            agent.AadiHandler,
            "razorpay_configuration",
            return_value=("key-id", secret),
        ), patch.object(
            agent.AadiHandler,
            "razorpay_api_request",
            return_value={
                "id": order_id,
                "status": "paid",
                "amount": product["pricePaise"] + agent.AadiHandler.shop_delivery_fee_paise(product["pricePaise"]),
                "amount_paid": product["pricePaise"] + agent.AadiHandler.shop_delivery_fee_paise(product["pricePaise"]),
                "currency": "INR",
            },
        ):
            checkout.create_marketplace_checkout()
        status, response = checkout.responses[-1]
        self.assertEqual(status, 201)
        self.assertEqual(response["orders"][0]["paymentMethod"], "RAZORPAY")
        self.assertEqual(response["orders"][0]["paymentStatus"], "paid")

    def test_razorpay_order_amount_comes_from_server_cart_and_binds_product_ids(self):
        first = self.create_product(price_paise=12500)
        second = self.create_product(price_paise=12500)
        payment = self.request_handler(
            {
                "items": [{"productId": first["id"], "quantity": 1}],
                "amountPaise": 1,
            },
            uid="buyer-uid",
        )
        with patch.object(
            agent.AadiHandler,
            "razorpay_configuration",
            return_value=("key-id", "test-secret"),
        ), patch.object(
            agent.AadiHandler,
            "razorpay_api_request",
            return_value={"id": "order_22345678", "amount": 14000, "currency": "INR"},
        ) as request_order:
            payment.create_razorpay_payment_order()
        self.assertEqual(payment.responses[-1][0], 200)
        self.assertEqual(payment.responses[-1][1]["amountPaise"], 14000)
        self.assertEqual(request_order.call_args.args[2]["amount"], 14000)
        with agent.connect_database() as connection:
            session = connection.execute(
                "SELECT * FROM shop_payment_sessions WHERE razorpay_order_id = ?",
                ("order_22345678",),
            ).fetchone()
        self.assertEqual(session["buyer_uid"], "buyer-uid")
        self.assertEqual(session["amount_paise"], 14000)

        mismatched = self.request_handler(
            {
                "items": [{"productId": second["id"], "quantity": 1}],
                "checkoutReference": "VS-250101-00000002",
                "expectedTotalPaise": 14000,
                "buyerUsername": "buyer.user",
                "buyerName": "Buyer Example",
                "buyerPhone": "9876543210",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "paymentMethod": "RAZORPAY",
                "razorpayOrderId": "order_22345678",
                "razorpayPaymentId": "pay_22345678",
                "razorpaySignature": "a" * 64,
            },
            uid="buyer-uid",
        )
        with patch.object(agent.AadiHandler, "verify_razorpay_payment"), patch.object(
            agent.AadiHandler, "razorpay_api_request"
        ) as get_order:
            mismatched.create_marketplace_checkout()
        self.assertEqual(mismatched.responses[-1][0], 400)
        self.assertIn("does not match", mismatched.responses[-1][1]["error"])
        get_order.assert_not_called()

    def test_seller_ledger_requires_delivery_and_confirmed_cash_and_reverses_returns_once(self):
        self.create_approved_seller_profile("5")
        product = self.create_product(price_paise=25000)
        order = self.create_cart_order(product, quantity=2)[0]
        with agent.connect_database() as connection:
            connection.execute(
                "UPDATE shop_orders SET status = 'Delivered' WHERE id = ?",
                (order["id"],),
            )
            row = connection.execute(
                "SELECT * FROM shop_orders WHERE id = ?", (order["id"],)
            ).fetchone()
            agent.AadiHandler.insert_seller_order_ledger(connection, row, "owner")
            self.assertEqual(
                connection.execute("SELECT COUNT(*) FROM vortex_seller_ledger").fetchone()[0],
                0,
            )
            connection.execute(
                "UPDATE shop_orders SET payment_status = 'paid' WHERE id = ?",
                (order["id"],),
            )
            row = connection.execute(
                "SELECT * FROM shop_orders WHERE id = ?", (order["id"],)
            ).fetchone()
            agent.AadiHandler.insert_seller_order_ledger(connection, row, "owner")
            self.assertEqual(
                connection.execute("SELECT COUNT(*) FROM vortex_seller_ledger").fetchone()[0],
                0,
            )
            connection.execute(
                "UPDATE shop_orders SET cash_handover_at = 1 WHERE id = ?",
                (order["id"],),
            )
            row = connection.execute(
                "SELECT * FROM shop_orders WHERE id = ?", (order["id"],)
            ).fetchone()
            agent.AadiHandler.insert_seller_order_ledger(connection, row, "owner")
            balance = connection.execute(
                "SELECT SUM(amount_paise) FROM vortex_seller_ledger WHERE seller_uid = ?",
                ("seller-uid",),
            ).fetchone()[0]
            self.assertEqual(balance, 49000)
            connection.execute(
                "UPDATE shop_orders SET status = 'Returned', returned_at = 2 WHERE id = ?",
                (order["id"],),
            )
            row = connection.execute(
                "SELECT * FROM shop_orders WHERE id = ?", (order["id"],)
            ).fetchone()
            agent.AadiHandler.insert_seller_order_ledger(connection, row, "owner")
            agent.AadiHandler.insert_seller_order_ledger(connection, row, "owner")
            balance = connection.execute(
                "SELECT SUM(amount_paise) FROM vortex_seller_ledger WHERE seller_uid = ?",
                ("seller-uid",),
            ).fetchone()[0]
            count = connection.execute(
                "SELECT COUNT(*) FROM vortex_seller_ledger WHERE seller_uid = ?",
                ("seller-uid",),
            ).fetchone()[0]
        self.assertEqual(balance, 0)
        self.assertEqual(count, 4)

    def test_owner_seller_payout_is_audited_and_cannot_exceed_balance(self):
        self.create_approved_seller_profile()
        with agent.connect_database() as connection:
            connection.execute(
                """
                INSERT INTO vortex_seller_ledger (
                    id, seller_uid, entry_type, source_key, amount_paise,
                    note, created_by, created_at
                ) VALUES ('ledger-sale', 'seller-uid', 'sale', 'test:sale', 10000,
                    'confirmed sale', 'owner', 1)
                """
            )
        payout = self.owner_handler({
            "sellerUid": "seller-uid",
            "amountRupees": "75.00",
            "paymentMethod": "UPI",
            "reference": "UTR-12345",
        })
        payout.create_owner_seller_payout()
        self.assertEqual(payout.responses[-1][0], 201)
        self.assertEqual(payout.responses[-1][1]["remainingBalancePaise"], 2500)
        excessive = self.owner_handler({
            "sellerUid": "seller-uid",
            "amountRupees": "30",
            "paymentMethod": "UPI",
            "reference": "UTR-67890",
        })
        excessive.create_owner_seller_payout()
        self.assertEqual(excessive.responses[-1][0], 409)
        finance = self.owner_handler()
        finance.get_owner_finance()
        seller = next(item for item in finance.responses[-1][1]["sellers"] if item["sellerUid"] == "seller-uid")
        self.assertEqual(seller["balancePaise"], 2500)
        self.assertEqual(len(finance.responses[-1][1]["sellerPayouts"]), 1)

    def test_rider_payroll_adjustments_and_payments_cannot_overpay(self):
        rider_create = self.owner_handler({
            "name": "Rider One",
            "phone": "9876543210",
            "monthlySalaryRupees": "20000.00",
        })
        rider_create.save_owner_rider()
        self.assertEqual(rider_create.responses[-1][0], 201)
        rider_id = rider_create.responses[-1][1]["riderId"]
        for kind, amount in (("bonus", "500"), ("advance", "2000")):
            adjustment = self.owner_handler({
                "periodMonth": datetime.datetime.now(
                    datetime.timezone(datetime.timedelta(hours=5, minutes=30))
                ).strftime("%Y-%m"),
                "kind": kind,
                "amountRupees": amount,
                "note": f"Monthly {kind}",
            })
            adjustment.record_owner_rider_adjustment(rider_id)
            self.assertEqual(adjustment.responses[-1][0], 201)
        payment_body = {
            "periodMonth": datetime.datetime.now(
                datetime.timezone(datetime.timedelta(hours=5, minutes=30))
            ).strftime("%Y-%m"),
            "amountRupees": "18500",
            "reference": "PAYROLL-UTR-1",
        }
        payment = self.owner_handler(payment_body)
        payment.record_owner_rider_payment(rider_id)
        self.assertEqual(payment.responses[-1][0], 201)
        overpayment = self.owner_handler({**payment_body, "amountRupees": "0.01"})
        overpayment.record_owner_rider_payment(rider_id)
        self.assertEqual(overpayment.responses[-1][0], 409)
        finance = self.owner_handler()
        finance.get_owner_finance()
        rider = next(item for item in finance.responses[-1][1]["riders"] if item["id"] == rider_id)
        self.assertEqual(rider["duePaise"], 0)
        self.assertEqual(rider["paidPaise"], 1_850_000)

    def test_cod_seller_balance_unlocks_only_after_owner_reconciles_rider_cash(self):
        self.create_approved_seller_profile("5")
        product = self.create_product(price_paise=25000)
        order = self.create_cart_order(product, suffix="00000003")[0]
        owner = self.owner_handler()
        rider_create = self.owner_handler({
            "name": "Delivery Rider",
            "phone": "9876543211",
            "monthlySalaryRupees": "12000",
        })
        rider_create.save_owner_rider()
        rider_id = rider_create.responses[-1][1]["riderId"]
        for action in ("accept", "packed"):
            owner.resolve_owner_order(order["id"], action)
            self.assertEqual(owner.responses[-1][0], 200)
        assignment = self.owner_handler({"riderId": rider_id})
        assignment.assign_owner_order_rider(order["id"])
        self.assertEqual(assignment.responses[-1][0], 200)
        owner.resolve_owner_order(order["id"], "out-for-delivery")
        self.assertEqual(owner.responses[-1][0], 200)
        owner.resolve_owner_order(order["id"], "delivered")
        self.assertEqual(owner.responses[-1][0], 200)
        with agent.connect_database() as connection:
            self.assertEqual(
                connection.execute("SELECT COUNT(*) FROM vortex_seller_ledger").fetchone()[0],
                0,
            )
        handover = self.owner_handler({"amountPaise": 25000})
        handover.record_owner_cod_handover(order["id"])
        self.assertEqual(handover.responses[-1][0], 200)
        with agent.connect_database() as connection:
            balance = connection.execute(
                "SELECT SUM(amount_paise) FROM vortex_seller_ledger WHERE seller_uid = ?",
                ("seller-uid",),
            ).fetchone()[0]
        self.assertEqual(balance, 24500)
        duplicate = self.owner_handler({"amountPaise": 25000})
        duplicate.record_owner_cod_handover(order["id"])
        self.assertEqual(duplicate.responses[-1][0], 409)

    def test_upi_qr_configuration_defaults_to_demo_and_accepts_owner_environment(self):
        with patch.dict(
            "os.environ",
            {"VORTEX_UPI_QR_IMAGE_URL": "", "VORTEX_UPI_QR_LABEL": ""},
        ):
            preview = agent.AadiHandler.shop_config()
        self.assertTrue(preview["upiQrIsDemo"])
        self.assertEqual(preview["upiQrImageUrl"], "/vortex-upi-qr-preview.svg")
        self.assertIn("DEMO / PREVIEW", preview["upiQrLabel"])

        with patch.dict(
            "os.environ",
            {
                "VORTEX_UPI_QR_IMAGE_URL": "https://payments.example/upi.png",
                "VORTEX_UPI_QR_LABEL": "VORTEX official UPI",
            },
        ):
            live = agent.AadiHandler.shop_config()
        self.assertFalse(live["upiQrIsDemo"])
        self.assertEqual(live["upiQrImageUrl"], "https://payments.example/upi.png")
        self.assertEqual(live["upiQrLabel"], "VORTEX official UPI")

    def test_account_deletion_anonymizes_orders_and_finance_records(self):
        product = self.create_product(seller_uid="deleted-account")
        checkout = self.request_handler(
            {
                "items": [{"productId": product["id"], "quantity": 1}],
                "checkoutReference": "VS-250101-00000001",
                "expectedTotalPaise": 14000,
                "buyerUsername": "surviving.buyer",
                "buyerName": "Surviving Buyer",
                "buyerPhone": "9876543210",
                "dropAddress": "8 Station Road, Buldhana",
                "deliveryDate": "2099-12-31",
                "deliverySlot": "6 PM",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "paymentMethod": "COD",
            },
            uid="surviving-buyer",
            role="user",
            approved=False,
        )
        checkout.create_marketplace_checkout()
        self.assertEqual(checkout.responses[-1][0], 201)
        now = int(datetime.datetime.now(datetime.timezone.utc).timestamp() * 1000)
        with agent.connect_database() as connection:
            connection.execute(
                """
                INSERT INTO vortex_seller_ledger (
                    id, seller_uid, entry_type, source_key, amount_paise,
                    created_by, created_at
                ) VALUES ('ledger-delete', 'deleted-account', 'sale',
                    'source-delete', 12500, 'deleted-account', ?)
                """,
                (now,),
            )
            connection.execute(
                """
                INSERT INTO vortex_seller_payouts (
                    id, seller_uid, amount_paise, payment_method, reference,
                    paid_by, paid_at
                ) VALUES ('payout-delete', 'deleted-account', 1000, 'UPI',
                    'private-reference', 'owner-uid', ?)
                """,
                (now,),
            )
            connection.execute(
                """
                INSERT INTO shop_payment_sessions (
                    razorpay_order_id, buyer_uid, items_json, amount_paise, created_at
                ) VALUES ('razorpay-delete', 'deleted-account', '[]', 1000, ?)
                """,
                (now,),
            )

        deleted_order_count = agent.delete_vortex_account_local_data("deleted-account")

        self.assertEqual(deleted_order_count, 1)
        with agent.connect_database() as connection:
            order = connection.execute(
                "SELECT * FROM shop_orders WHERE checkout_reference = ?",
                ("VS-250101-00000001",),
            ).fetchone()
            ledger = connection.execute(
                "SELECT seller_uid, created_by FROM vortex_seller_ledger WHERE id = 'ledger-delete'"
            ).fetchone()
            payout = connection.execute(
                "SELECT seller_uid, reference FROM vortex_seller_payouts WHERE id = 'payout-delete'"
            ).fetchone()
            self.assertEqual(order["seller_uid"], "")
            self.assertEqual(order["seller_username"], "deleted-account")
            self.assertEqual(order["seller_phone"], "")
            self.assertEqual(order["pickup_address"], "")
            self.assertEqual(order["buyer_uid"], "surviving-buyer")
            self.assertEqual(ledger["seller_uid"], "deleted-account")
            self.assertEqual(ledger["created_by"], "deleted-account")
            self.assertEqual(payout["seller_uid"], "deleted-account")
            self.assertEqual(payout["reference"], "")
            self.assertIsNone(connection.execute(
                "SELECT 1 FROM shop_payment_sessions WHERE buyer_uid = 'deleted-account'"
            ).fetchone())
            self.assertIsNone(connection.execute(
                "SELECT 1 FROM vortex_accounts WHERE firebase_uid = 'deleted-account'"
            ).fetchone())

    def test_account_deletion_endpoint_requires_confirmation_and_cleans_services(self):
        firebase_admin = types.ModuleType("firebase_admin")
        firebase_admin.auth = types.SimpleNamespace(
            revoke_refresh_tokens=Mock(),
            delete_user=Mock(),
        )
        firebase_admin.get_app = Mock(return_value=object())
        handler = self.request_handler(
            {"confirm": True},
            uid="account-to-delete",
            role="user",
            approved=False,
        )
        events = []
        with (
            patch.dict(sys.modules, {"firebase_admin": firebase_admin}),
            patch.object(
                agent.AadiHandler,
                "write_account_deletion_tombstone",
                side_effect=lambda _uid: events.append("tombstone"),
            ),
            patch.object(
                agent.AadiHandler,
                "delete_firebase_account_data",
                side_effect=lambda _uid: events.append("firebase"),
            ),
            patch.object(
                agent.AadiHandler,
                "delete_account_upload_data",
                side_effect=lambda _uid: events.append("uploads"),
            ),
            patch("agent.delete_vortex_account_local_data", return_value=1),
        ):
            handler.delete_vortex_account()

        self.assertEqual(handler.responses[-1], (
            200,
            {"deleted": True, "anonymizedOrderRecords": 1},
        ))
        self.assertEqual(events, ["tombstone", "firebase", "uploads"])
        firebase_admin.auth.delete_user.assert_called_once_with(
            "account-to-delete",
            app=firebase_admin.get_app.return_value,
        )

    def test_product_mrp_is_returned_and_cannot_be_lower_than_selling_price(self):
        product = self.create_product(mrp_paise=25000)
        self.assertEqual(product["mrpPaise"], 25000)

        image = b"\x89PNG\r\n\x1a\n" + b"small-test-image"
        invalid = self.request_handler(
            {
                "sellerUsername": "local.seller",
                "title": "Handmade basket",
                "pricePaise": 12500,
                "mrpPaise": 10000,
                "category": "Homemade",
                "marketTier": "local",
                "description": "Locally made",
                "pickupAddress": "12 Market Road, Buldhana",
                "pickupPin": "443001",
                "sellerPhone": "9876543210",
                "imageData": "data:image/png;base64,"
                + base64.b64encode(image).decode("ascii"),
            }
        )
        invalid.create_shop_product()
        self.assertEqual(invalid.responses[-1][0], 400)

    def test_new_account_defaults_to_user_role(self):
        result = agent.save_or_restore_vortex_account(
            "new-user-uid",
            "a" * 32,
            "",
            "b" * 32,
            "Test device",
            {},
        )
        self.assertEqual(result["role"], "user")
        self.assertFalse(result["isApprovedSeller"])
        self.assertFalse(result["isBlocked"])

    def test_owner_uid_is_always_admin(self):
        result = agent.save_or_restore_vortex_account(
            "5haazfEbFFNkwclF00uGvR39GV03",
            "c" * 32,
            "",
            "d" * 32,
            "Owner device",
            {},
        )
        self.assertEqual(result["role"], "admin")
        self.assertFalse(result["isApprovedSeller"])

    def test_owner_uid_is_admin_before_account_row_exists(self):
        handler = object.__new__(agent.AadiHandler)
        handler._firebase_user = {"uid": "5haazfEbFFNkwclF00uGvR39GV03"}
        role, approved = handler.vortex_account_role()
        self.assertEqual(role, "admin")
        self.assertFalse(approved)

    def test_admin_can_load_user_roles(self):
        admin = self.request_handler(uid="admin-uid", role="admin", approved=False)
        admin.get_admin_users()
        status, response = admin.responses[-1]
        self.assertEqual(status, 200)
        self.assertTrue(any(user["uid"] == "admin-uid" for user in response["users"]))

        normal = self.request_handler(uid="normal-uid", role="user", approved=False)
        normal.get_admin_users()
        self.assertEqual(normal.responses[-1][0], 403)

    def test_admin_role_changes_keep_approved_seller_index_in_sync(self):
        self.request_handler(uid="partner-uid", role="user", approved=False)
        approve = self.request_handler(
            {"role": "approved_seller", "isApprovedSeller": True},
            uid="admin-uid",
            role="admin",
            approved=False,
        )
        approve.set_admin_user_role("partner-uid")
        self.assertEqual(approve.responses[-1][0], 200)
        with agent.connect_database() as connection:
            approved = connection.execute(
                "SELECT 1 FROM approved_sellers WHERE user_id = ?",
                ("partner-uid",),
            ).fetchone()
        self.assertIsNotNone(approved)

        revoke = self.request_handler(
            {"role": "user", "isApprovedSeller": False},
            uid="admin-uid",
            role="admin",
            approved=False,
        )
        revoke.set_admin_user_role("partner-uid")
        self.assertEqual(revoke.responses[-1][0], 200)
        with agent.connect_database() as connection:
            approved = connection.execute(
                "SELECT 1 FROM approved_sellers WHERE user_id = ?",
                ("partner-uid",),
            ).fetchone()
        self.assertIsNone(approved)

    def test_owner_can_confirm_seller_access_request(self):
        self.request_handler(uid="owner-uid", role="admin", approved=False)
        normal = self.request_handler(uid="partner-uid", role="user", approved=False)
        normal.request_seller_access()
        self.assertEqual(normal.responses[-1][0], 201)
        request_id = normal.responses[-1][1]["requestId"]
        with agent.connect_database() as connection:
            notification = connection.execute(
                """
                SELECT recipient_uid, kind
                FROM owner_notifications
                WHERE payload_json LIKE ?
                """,
                (f'%{request_id}%',),
            ).fetchone()
        self.assertEqual(notification["recipient_uid"], "5haazfEbFFNkwclF00uGvR39GV03")
        self.assertEqual(notification["kind"], "seller_access_request")

        admin = self.request_handler(uid="owner-uid", role="admin", approved=False)
        admin.path = f"/api/vortex-owner/seller-access/requests/{request_id}/confirm"
        admin.aadi_embed_path = lambda: None
        admin.require_firebase_auth = lambda: True
        admin.do_POST()
        self.assertEqual(admin.responses[-1][0], 200)
        with agent.connect_database() as connection:
            account = connection.execute(
                "SELECT role, is_approved_seller FROM vortex_accounts WHERE firebase_uid = ?",
                ("partner-uid",),
            ).fetchone()
            approved = connection.execute(
                "SELECT 1 FROM approved_sellers WHERE user_id = ?",
                ("partner-uid",),
            ).fetchone()
        self.assertEqual(account["role"], "approved_seller")
        self.assertEqual(account["is_approved_seller"], 1)
        self.assertIsNotNone(approved)
        admin.get_owner_seller_access()
        self.assertEqual(admin.responses[-1][0], 200)
        self.assertTrue(any(
            seller["userId"] == "partner-uid"
            for seller in admin.responses[-1][1]["approved"]
        ))
        approved_seller = next(
            seller for seller in admin.responses[-1][1]["approved"]
            if seller["userId"] == "partner-uid"
        )
        self.assertTrue(approved_seller["name"] or approved_seller["username"])

        with agent.connect_database() as connection:
            connection.execute(
                """
                UPDATE vortex_accounts
                SET role = 'user', is_approved_seller = 0
                WHERE firebase_uid = ?
                """,
                ("partner-uid",),
            )
        seller_panel = object.__new__(agent.AadiHandler)
        seller_panel._firebase_user = {"uid": "partner-uid"}
        seller_panel.responses = []
        seller_panel.send_json = lambda status, value: seller_panel.responses.append((status, value))
        seller_panel.get_shop_seller_dashboard()
        self.assertEqual(seller_panel.responses[-1][0], 200)

    def test_approved_seller_cannot_create_another_access_request(self):
        self.request_handler(uid="owner-uid", role="admin", approved=False)
        partner = self.request_handler(uid="partner-uid", role="user", approved=False)
        partner.request_seller_access()
        request_id = partner.responses[-1][1]["requestId"]

        admin = self.request_handler(uid="owner-uid", role="admin", approved=False)
        admin.resolve_seller_access_request(request_id, "confirm")
        self.assertEqual(admin.responses[-1][0], 200)

        partner.request_seller_access()
        self.assertEqual(partner.responses[-1][0], 409)
        self.assertEqual(
            partner.responses[-1][1]["error"],
            "This account already has approved seller access.",
        )

    def test_owner_can_block_and_unblock_seller(self):
        admin = self.request_handler(uid="owner-uid", role="admin", approved=False)
        partner = self.request_handler(uid="partner-uid", role="approved_seller", approved=True)
        admin.set_seller_block("partner-uid", True)
        self.assertEqual(admin.responses[-1][0], 200)
        with agent.connect_database() as connection:
            blocked = connection.execute(
                "SELECT 1 FROM blocked_sellers WHERE user_id = ?",
                ("partner-uid",),
            ).fetchone()
        self.assertIsNotNone(blocked)

        admin.set_seller_block("partner-uid", False)
        self.assertEqual(admin.responses[-1][0], 200)
        with agent.connect_database() as connection:
            blocked = connection.execute(
                "SELECT 1 FROM blocked_sellers WHERE user_id = ?",
                ("partner-uid",),
            ).fetchone()
        self.assertIsNone(blocked)

    def test_trending_orders_products_by_accepted_order_count(self):
        first = self.create_product(seller_uid="seller-one")
        second = self.create_product(seller_uid="seller-two")
        with agent.connect_database() as connection:
            connection.execute(
                """
                INSERT INTO shop_orders (
                    id, product_id, title, seller_uid, seller_username, buyer_uid,
                    buyer_username, price_paise, delivery_fee_paise, total_paise,
                    pickup_address, pickup_pin, seller_phone, drop_address, drop_city,
                    drop_pin, payment_method, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "VS-TEST-1", first["id"], first["title"], "seller-one", "seller.one",
                    "buyer", "buyer", first["pricePaise"], 5000,
                    first["pricePaise"] + 5000, "Pickup", "443001", "9876543210",
                    "Drop", "Buldhana", "443001", "COD", "Accepted", 1,
                ),
            )
            connection.execute(
                """
                INSERT INTO shop_orders (
                    id, product_id, title, seller_uid, seller_username, buyer_uid,
                    buyer_username, price_paise, delivery_fee_paise, total_paise,
                    pickup_address, pickup_pin, seller_phone, drop_address, drop_city,
                    drop_pin, payment_method, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "VS-TEST-2", first["id"], first["title"], "seller-one", "seller.one",
                    "buyer", "buyer", first["pricePaise"], 5000,
                    first["pricePaise"] + 5000, "Pickup", "443001", "9876543210",
                    "Drop", "Buldhana", "443001", "COD", "Accepted", 2,
                ),
            )
            connection.execute(
                """
                INSERT INTO shop_orders (
                    id, product_id, title, seller_uid, seller_username, buyer_uid,
                    buyer_username, price_paise, delivery_fee_paise, total_paise,
                    pickup_address, pickup_pin, seller_phone, drop_address, drop_city,
                    drop_pin, payment_method, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "VS-TEST-3", second["id"], second["title"], "seller-two", "seller.two",
                    "buyer", "buyer", second["pricePaise"], 5000,
                    second["pricePaise"] + 5000, "Pickup", "443001", "9876543210",
                    "Drop", "Buldhana", "443001", "COD", "Accepted", 3,
                ),
            )
        feed = self.request_handler(path="/api/shop/products?trending=1&limit=24&offset=0")
        feed.get_shop_products()
        products = feed.responses[-1][1]["products"]
        self.assertEqual([item["id"] for item in products[:2]], [first["id"], second["id"]])
        self.assertEqual(products[0]["salesCount"], 2)

    def test_featured_home_products_exclude_demos_unapproved_and_blocked_sellers(self):
        owner = self.create_product(seller_uid=agent.VORTEX_OWNER_UID)
        approved = self.create_product(seller_uid="approved-home-seller")
        unapproved = self.create_product(seller_uid="unapproved-home-seller")
        blocked = self.create_product(seller_uid="blocked-home-seller")
        demo = self.create_product(seller_uid="demo-home-seller")
        with agent.connect_database() as connection:
            connection.execute(
                "UPDATE vortex_accounts SET role = 'user', is_approved_seller = 0 WHERE firebase_uid = ?",
                ("unapproved-home-seller",),
            )
            connection.execute(
                """
                INSERT INTO blocked_sellers (user_id, blocked_by, blocked_at)
                VALUES (?, ?, ?)
                """,
                ("blocked-home-seller", agent.VORTEX_OWNER_UID, 1),
            )
            connection.execute(
                "UPDATE shop_products SET is_demo = 1 WHERE id = ?",
                (demo["id"],),
            )

        feed = self.request_handler(
            path="/api/shop/products?featured=1&trending=1&limit=24&offset=0"
        )
        feed.get_shop_products()
        status, response = feed.responses[-1]
        self.assertEqual(status, 200)
        self.assertEqual(
            {product["id"] for product in response["products"]},
            {owner["id"], approved["id"]},
        )

    def test_invalid_home_featured_filter_is_rejected(self):
        feed = self.request_handler(path="/api/shop/products?featured=yes")
        feed.get_shop_products()
        self.assertEqual(feed.responses[-1][0], 400)

    def test_owner_dispatch_transitions_group_checkout_and_keeps_upi_unverified(self):
        product = self.create_product()
        second_product = self.create_product(price_paise=12500)
        buyer = self.request_handler(
            {
                "items": [
                    {"productId": product["id"], "quantity": 1},
                    {"productId": second_product["id"], "quantity": 1},
                ],
                "checkoutReference": "VS-250101-00000001",
                "expectedTotalPaise": 25000,
                "buyerUsername": "buyer.user",
                "buyerName": "Buyer Example",
                "buyerPhone": "9876543210",
                "dropAddress": "12 Ganesh Nagar, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "deliveryDate": "2099-12-31",
                "deliverySlot": "6 PM",
                "paymentMethod": "UPI_QR",
            },
            uid="buyer-uid",
        )
        buyer.create_marketplace_checkout()
        self.assertEqual(buyer.responses[-1][0], 201)
        order_ids = [order["id"] for order in buyer.responses[-1][1]["orders"]]
        owner = self.request_handler(uid="owner-uid", role="admin", approved=False)
        owner.resolve_owner_order(order_ids[0], "accept")
        self.assertEqual(owner.responses[-1][0], 200)
        self.assertEqual(owner.responses[-1][1]["message"], "your order comming soon")
        self.assertEqual(owner.responses[-1][1]["itemCount"], 2)
        self.assertEqual(owner.responses[-1][1]["totalPaise"], 25000)
        self.assertEqual(owner.responses[-1][1]["paymentStatus"], "PAYMENT_PENDING_VERIFICATION")
        owner.resolve_owner_order(order_ids[0], "reject")
        self.assertEqual(owner.responses[-1][0], 409)
        owner.resolve_owner_order(order_ids[0], "packed")
        self.assertEqual(owner.responses[-1][0], 200)
        owner.resolve_owner_order(order_ids[0], "delivered")
        self.assertEqual(owner.responses[-1][0], 409)
        owner.resolve_owner_order(order_ids[0], "out-for-delivery")
        self.assertEqual(owner.responses[-1][0], 409)
        rider_create = self.owner_handler({
            "name": "Dispatch Rider",
            "phone": "9876543211",
            "monthlySalaryRupees": "12000",
        })
        rider_create.save_owner_rider()
        rider_id = rider_create.responses[-1][1]["riderId"]
        assignment = self.owner_handler({"riderId": rider_id})
        assignment.assign_owner_order_rider(order_ids[0])
        self.assertEqual(assignment.responses[-1][0], 200)
        owner.resolve_owner_order(order_ids[0], "out-for-delivery")
        self.assertEqual(owner.responses[-1][0], 200)
        owner.resolve_owner_order(order_ids[0], "delivered")
        self.assertEqual(owner.responses[-1][0], 200)
        with agent.connect_database() as connection:
            statuses = {
                row["status"] for row in connection.execute(
                    "SELECT status FROM shop_orders WHERE checkout_reference = ?",
                    ("VS-250101-00000001",),
                )
            }
            self.assertEqual(statuses, {"Delivered"})
            self.assertEqual(
                connection.execute(
                    "SELECT COUNT(*) FROM owner_notifications WHERE recipient_uid = ? AND kind = 'shop_order_status'",
                    ("buyer-uid",),
                ).fetchone()[0],
                4,
            )
        dashboard = self.request_handler(uid="buyer-uid")
        dashboard.get_shop_dashboard()
        notifications = dashboard.responses[-1][1]["notifications"]
        self.assertEqual(
            {item["status"] for item in notifications},
            {"Delivered", "Out for Delivery", "Packed", "Accepted"},
        )
        read = self.request_handler({"ids": [notifications[0]["id"]]}, uid="buyer-uid")
        read.mark_shop_order_notifications_read()
        self.assertEqual(read.responses[-1][0], 200)
        with agent.connect_database() as connection:
            self.assertIsNotNone(connection.execute(
                "SELECT read_at FROM owner_notifications WHERE id = ?",
                (notifications[0]["id"],),
            ).fetchone()["read_at"])

    def test_owner_order_queue_groups_by_selected_delivery_date_and_slot(self):
        product = self.create_product()
        for index, slot in enumerate(("6 PM", "12 PM"), start=1):
            checkout = self.request_handler(
                {
                    "items": [{"productId": product["id"], "quantity": 1}],
                    "checkoutReference": f"VS-250101-{index:08X}",
                    "expectedTotalPaise": 14000,
                    "buyerUsername": "buyer.user",
                    "buyerName": "Buyer Example",
                    "buyerPhone": "9876543210",
                    "dropAddress": "12 Ganesh Nagar, Buldhana",
                    "dropCity": "Buldhana",
                    "dropPin": "443001",
                    "deliveryDate": "2099-12-31",
                    "deliverySlot": slot,
                },
                uid=f"buyer-{index}",
            )
            checkout.create_marketplace_checkout()
            self.assertEqual(checkout.responses[-1][0], 201)
        owner = self.request_handler(uid=agent.VORTEX_OWNER_UID, role="admin")
        owner.get_owner_order_queue()
        slots = [
            (order["deliveryDate"], order["deliverySlot"])
            for order in owner.responses[-1][1]["orders"]
        ]
        self.assertEqual(slots, [("2099-12-31", "12 PM"), ("2099-12-31", "6 PM")])
        self.assertIn("6 PM", agent.AadiHandler.shop_order_eta("2099-12-31", "6 PM"))

    def test_delivery_schedule_rejects_slots_that_have_already_passed_today(self):
        fixed_now = datetime.datetime(2025, 6, 10, 12, 1, tzinfo=datetime.timezone.utc) + datetime.timedelta(hours=5, minutes=30)
        with patch.object(agent.AadiHandler, "buldhana_now", return_value=fixed_now):
            with self.assertRaisesRegex(ValueError, "slot has passed"):
                agent.AadiHandler.normalize_shop_delivery_schedule("2025-06-10", "12 PM")
            self.assertEqual(
                agent.AadiHandler.normalize_shop_delivery_schedule("2025-06-10", "6 PM"),
                ("2025-06-10", "6 PM"),
            )
            self.assertEqual(
                agent.AadiHandler.normalize_shop_delivery_schedule(None, None),
                ("2025-06-10", "6 PM"),
            )

    def test_shops_table_has_required_market_fields(self):
        with agent.connect_database() as connection:
            columns = {
                row["name"] for row in connection.execute("PRAGMA table_info(shops)")
            }
        self.assertEqual(
            columns,
            {
                "id", "name", "owner_name", "area", "category", "phone",
                "is_active", "created_at",
            },
        )

    def test_data_directory_defaults_to_railway_volume_and_explicit_directory_wins(self):
        volume = Path(self.temporary_directory.name) / "railway-volume"
        with patch.dict(
            "os.environ",
            {
                "RAILWAY_VOLUME_MOUNT_PATH": str(volume),
                "VORTEX_DATA_DIR": "",
            },
            clear=False,
        ):
            self.assertEqual(agent.persistent_data_directory(), volume)
        explicit = Path(self.temporary_directory.name) / "custom-data"
        with patch.dict(
            "os.environ",
            {
                "RAILWAY_VOLUME_MOUNT_PATH": str(volume),
                "VORTEX_DATA_DIR": str(explicit),
            },
            clear=False,
        ):
            self.assertEqual(agent.persistent_data_directory(), explicit)

    def test_production_docker_image_does_not_seed_demo_listings(self):
        dockerfile = (Path(__file__).resolve().parents[1] / "Dockerfile").read_text(
            encoding="utf-8"
        )
        self.assertNotIn("VORTEX_SEED_DEMO_PRODUCTS=1", dockerfile)

    def test_railway_startup_requires_volume_and_rejects_ephemeral_data_paths(self):
        with patch.dict(
            "os.environ",
            {"RAILWAY_PROJECT_ID": "project-id", "RAILWAY_VOLUME_MOUNT_PATH": ""},
            clear=False,
        ):
            with self.assertRaisesRegex(SystemExit, "needs a Railway Volume"):
                agent.validate_railway_persistence()

        volume = Path(self.temporary_directory.name) / "railway-volume"
        with (
            patch.dict(
                "os.environ",
                {
                    "RAILWAY_PROJECT_ID": "project-id",
                    "RAILWAY_VOLUME_MOUNT_PATH": str(volume),
                    "AADI_DB_PATH": str(Path(self.temporary_directory.name) / "ephemeral.sqlite3"),
                },
                clear=False,
            ),
            patch.object(agent, "DATA_DIR", volume),
            patch.object(agent, "UPLOAD_DIR", volume / "uploads"),
        ):
            with self.assertRaisesRegex(SystemExit, "outside the Railway Volume"):
                agent.validate_railway_persistence()

    def test_existing_accounts_gain_role_columns(self):
        with agent.connect_database() as connection:
            connection.execute("DROP TABLE vortex_account_devices")
            connection.execute("DROP TABLE vortex_accounts")
            connection.execute(
                """
                CREATE TABLE vortex_accounts (
                    firebase_uid TEXT PRIMARY KEY,
                    slot INTEGER NOT NULL,
                    install_key TEXT NOT NULL,
                    profile_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
        agent.initialize_database()
        with agent.connect_database() as connection:
            columns = {
                row["name"] for row in connection.execute("PRAGMA table_info(vortex_accounts)")
            }
        self.assertIn("role", columns)
        self.assertIn("is_approved_seller", columns)

    def test_shop_config_includes_buldhana_map_center_bounds_and_area_zones(self):
        config = agent.AadiHandler.shop_config()
        self.assertEqual(config["pinCode"], "443001")
        self.assertEqual(config["mapCenter"], {"lat": 20.5292, "lng": 76.1845})
        self.assertEqual(config["mapBounds"]["south"], 20.48)
        self.assertEqual(config["mapBounds"]["north"], 20.58)
        self.assertIn("Buldhana Central", {
            zone["areaZone"] for zone in config["areaZones"]
        })

    def test_shop_pin_configuration_cannot_expand_checkout_beyond_buldhana_pin(self):
        with patch.dict("os.environ", {"VORTEX_SHOP_PIN_CODE": "443002"}):
            self.assertEqual(agent.AadiHandler.shop_config()["pinCode"], "443001")

    def test_market_tier_filters_products_and_can_combine_with_category(self):
        local_product = self.create_product()
        premium_product = self.create_product(market_tier="premium")

        for tier, expected_id in (
            ("local", local_product["id"]),
            ("premium", premium_product["id"]),
        ):
            handler = self.request_handler(
                path=f"/api/shop/products?category=Homemade&marketTier={tier}&limit=24&offset=0"
            )
            handler.get_shop_products()

            status, response = handler.responses[-1]
            self.assertEqual(status, 200)
            self.assertEqual([product["id"] for product in response["products"]], [expected_id])

    def test_shop_name_search_returns_verified_store_details(self):
        product = self.create_product()
        handler = self.request_handler(
            path="/api/shop/products?q=Buldhana%20Basket%20House&marketTier=local"
        )
        handler.get_shop_products()

        status, response = handler.responses[-1]
        self.assertEqual(status, 200)
        self.assertEqual([item["id"] for item in response["products"]], [product["id"]])
        self.assertEqual(response["products"][0]["sellerName"], "Buldhana Basket House")
        self.assertTrue(response["products"][0]["sellerVerified"])

        category_search = self.request_handler(
            path="/api/shop/products?q=Homemade&marketTier=local"
        )
        category_search.get_shop_products()
        self.assertEqual(category_search.responses[-1][0], 200)
        self.assertEqual(
            [item["id"] for item in category_search.responses[-1][1]["products"]],
            [product["id"]],
        )

    def test_invalid_market_tier_is_rejected_for_filter_and_listing(self):
        feed = self.request_handler(path="/api/shop/products?marketTier=unknown")
        feed.get_shop_products()
        self.assertEqual(feed.responses[-1][0], 400)

        image = b"\x89PNG\r\n\x1a\nsmall-test-image"
        request = {
            "sellerUsername": "local.seller",
            "title": "Handmade basket",
            "pricePaise": 12500,
            "category": "Homemade",
            "marketTier": "unknown",
            "description": "",
            "pickupAddress": "12 Market Road, Buldhana",
            "pickupPin": "443001",
            "sellerPhone": "9876543210",
            "imageData": "data:image/png;base64," + base64.b64encode(image).decode("ascii"),
        }
        listing = self.request_handler(request)
        listing.create_shop_product()
        self.assertEqual(listing.responses[-1][0], 400)

    def test_seller_outside_local_pin_cannot_publish(self):
        request = {
            "sellerUsername": "local.seller",
            "title": "Handmade basket",
            "pricePaise": 12500,
            "category": "Homemade",
            "description": "",
            "pickupAddress": "12 Market Road, Buldhana",
            "pickupPin": "443002",
            "sellerPhone": "9876543210",
            "imageData": "data:image/png;base64," + base64.b64encode(
                b"\x89PNG\r\n\x1a\nimage"
            ).decode("ascii"),
        }
        handler = self.request_handler(request)
        handler.create_shop_product()

        status, response = handler.responses[-1]
        self.assertEqual(status, 400)
        self.assertIn("Buldhana", response["error"])

    def test_cod_order_records_private_pickup_and_drop_for_participants(self):
        product = self.create_product()
        handler = self.request_handler(
            {
                "productId": product["id"],
                "buyerUsername": "local.buyer",
                "buyerName": "Aditya",
                "buyerPhone": "9876543210",
                "dropAddress": "8 Station Road, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "deliveryDate": "2099-12-31",
                "deliverySlot": "6 PM",
            },
            uid="buyer-uid",
        )
        handler.create_shop_order()

        status, response = handler.responses[-1]
        order = response["order"]
        self.assertEqual(status, 201)
        self.assertTrue(order["id"].startswith("VS-"))
        self.assertEqual(order["paymentMethod"], "COD")
        self.assertEqual(order["buyerName"], "Aditya")
        self.assertEqual(order["buyerPhone"], "9876543210")
        self.assertEqual(order["deliveryDate"], "2099-12-31")
        self.assertEqual(order["deliverySlot"], "6 PM")
        self.assertEqual(order["pickupAddress"], "12 Market Road, Buldhana")
        self.assertEqual(order["dropAddress"], "8 Station Road, Buldhana")
        self.assertIsNone(order["deliveryLat"])
        self.assertIsNone(order["deliveryLng"])
        self.assertEqual(order["areaZone"], "")
        self.assertEqual(order["totalPaise"], 14000)
        self.assertEqual(order["status"], "Awaiting local delivery assignment")
        seller_dashboard = self.request_handler(uid="seller-uid")
        seller_dashboard.get_shop_dashboard()
        dashboard_order = seller_dashboard.responses[-1][1]["orders"][0]
        self.assertEqual(dashboard_order["buyerName"], "Aditya")
        self.assertEqual(dashboard_order["buyerPhone"], "9876543210")
        self.assertEqual(dashboard_order["deliveryDate"], "2099-12-31")
        self.assertEqual(dashboard_order["deliverySlot"], "6 PM")

    def test_cod_order_requires_customer_name_and_phone(self):
        product = self.create_product()
        base = {
            "productId": product["id"],
            "buyerUsername": "local.buyer",
            "buyerName": "Aditya",
            "buyerPhone": "9876543210",
            "dropAddress": "8 Station Road, Buldhana",
            "dropCity": "Buldhana",
            "dropPin": "443001",
        }
        for field, value, message in (
            ("buyerName", "", "Enter your name"),
            ("buyerPhone", "123", "valid 10-digit Indian mobile number"),
        ):
            with self.subTest(field=field):
                handler = self.request_handler({**base, field: value}, uid="buyer-uid")
                handler.create_shop_order()
                status, response = handler.responses[-1]
                self.assertEqual(status, 400)
                self.assertIn(message, response["error"])

    def test_cod_order_saves_map_coordinates_and_server_matched_area_zone(self):
        product = self.create_product()
        handler = self.request_handler(
            {
                "productId": product["id"],
                "buyerUsername": "local.buyer",
                "buyerName": "Aditya",
                "buyerPhone": "9876543210",
                "dropAddress": "Near Buldhana Central, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
                "deliveryLat": 20.5292,
                "deliveryLng": 76.1845,
                "areaZone": "untrusted client value",
            },
            uid="buyer-uid",
        )
        handler.create_shop_order()

        status, response = handler.responses[-1]
        order = response["order"]
        self.assertEqual(status, 201)
        self.assertEqual(order["deliveryLat"], 20.5292)
        self.assertEqual(order["deliveryLng"], 76.1845)
        self.assertEqual(order["areaZone"], "Buldhana Central")
        with agent.connect_database() as connection:
            row = connection.execute(
                "SELECT delivery_lat, delivery_lng, area_zone FROM shop_orders WHERE id = ?",
                (order["id"],),
            ).fetchone()
        self.assertEqual(tuple(row), (20.5292, 76.1845, "Buldhana Central"))

    def test_order_rejects_partial_or_out_of_area_map_coordinates(self):
        product = self.create_product()
        base = {
            "productId": product["id"],
            "buyerUsername": "local.buyer",
            "buyerName": "Aditya",
            "buyerPhone": "9876543210",
            "dropAddress": "Near Buldhana Central, Buldhana",
            "dropCity": "Buldhana",
            "dropPin": "443001",
        }
        for location, error in (
            ({"deliveryLat": 20.5292}, "valid Buldhana map location"),
            (
                {"deliveryLat": 21.0, "deliveryLng": 76.1845},
                "within Buldhana",
            ),
        ):
            with self.subTest(location=location):
                handler = self.request_handler({**base, **location}, uid="buyer-uid")
                handler.create_shop_order()
                status, response = handler.responses[-1]
                self.assertEqual(status, 400)
                self.assertIn(error, response["error"])

    def test_order_outside_local_pin_is_rejected(self):
        product = self.create_product()
        handler = self.request_handler(
            {
                "productId": product["id"],
                "buyerUsername": "local.buyer",
                "buyerName": "Aditya",
                "buyerPhone": "9876543210",
                "dropAddress": "8 Station Road, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443002",
            },
            uid="buyer-uid",
        )
        handler.create_shop_order()

        status, response = handler.responses[-1]
        self.assertEqual(status, 400)
        self.assertIn("443001", response["error"])

    def test_selling_requires_firebase_authentication(self):
        handler = self.request_handler()
        handler._firebase_user = None
        handler.create_shop_product()

        status, response = handler.responses[-1]
        self.assertEqual(status, 401)
        self.assertEqual(response["error"], "Sign in to Vortex before listing a product.")

    def test_listing_without_username_uses_authenticated_identity_and_persists(self):
        image = b"\x89PNG\r\n\x1a\nsmall-test-image"
        request = {
            "title": "Handmade basket",
            "pricePaise": 12500,
            "category": "Homemade",
            "description": "Locally made",
            "pickupAddress": "12 Market Road, Buldhana",
            "pickupPin": "443001",
            "sellerPhone": "9876543210",
            "imageData": "data:image/png;base64," + base64.b64encode(image).decode("ascii"),
        }
        handler = self.request_handler(request, uid="seller-uid", username="Sample Seller")
        handler.create_shop_product()

        status, response = handler.responses[-1]
        self.assertEqual(status, 201)
        seller_username = response["product"]["sellerUsername"]
        self.assertRegex(seller_username, r"^[A-Za-z0-9._]{3,30}$")
        self.assertTrue(seller_username.startswith("Sample.Seller."))
        with agent.connect_database() as connection:
            row = connection.execute(
                "SELECT seller_username FROM shop_products WHERE id = ?",
                (response["product"]["id"],),
            ).fetchone()
        self.assertEqual(row["seller_username"], seller_username)
        feed = self.request_handler(path="/api/shop/products?limit=24&offset=0")
        feed.get_shop_products()
        self.assertEqual(feed.responses[-1][1]["products"][0]["id"], response["product"]["id"])

    def test_listing_without_username_or_display_name_uses_local_seller_id(self):
        image = b"\x89PNG\r\n\x1a\nsmall-test-image"
        request = {
            "title": "Handmade basket",
            "pricePaise": 12500,
            "category": "Homemade",
            "description": "Locally made",
            "pickupAddress": "12 Market Road, Buldhana",
            "pickupPin": "443001",
            "sellerPhone": "9876543210",
            "imageData": "data:image/png;base64," + base64.b64encode(image).decode("ascii"),
        }
        handler = self.request_handler(request, uid="firebase-user-123456")
        handler._firebase_user["name"] = ""
        handler.create_shop_product()

        status, response = handler.responses[-1]
        self.assertEqual(status, 201)
        self.assertRegex(response["product"]["sellerUsername"], r"^local_seller_[A-Za-z0-9]+$")

    def test_existing_shop_orders_and_listings_survive_additive_schema_migrations(self):
        with agent.connect_database() as connection:
            connection.execute("DROP TABLE shop_orders")
            connection.execute("DROP TABLE shop_products")
            connection.execute(
                """
                CREATE TABLE shop_products (
                    id TEXT PRIMARY KEY,
                    seller_uid TEXT NOT NULL,
                    seller_username TEXT NOT NULL,
                    seller_name TEXT NOT NULL,
                    title TEXT NOT NULL,
                    price_paise INTEGER NOT NULL,
                    category TEXT NOT NULL,
                    description TEXT NOT NULL,
                    image_data TEXT NOT NULL,
                    pickup_address TEXT NOT NULL,
                    pickup_pin TEXT NOT NULL,
                    seller_phone TEXT NOT NULL,
                    city TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    active INTEGER NOT NULL DEFAULT 1
                )
                """
            )
            connection.execute(
                """
                INSERT INTO shop_products (
                    id, seller_uid, seller_username, seller_name, title, price_paise,
                    category, description, image_data, pickup_address, pickup_pin,
                    seller_phone, city, created_at, active
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                """,
                (
                    "shop-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "verified-seller",
                    "legacy.seller", "Legacy Seller", "Legacy listing stays",
                    9900, "Fashion", "Keep this uploaded listing on migration",
                    "data:image/png;base64,ZmFrZQ==", "Station Road, Buldhana",
                    "443001", "9876543210", "Buldhana", 987654321,
                ),
            )
            connection.execute(
                """
                CREATE TABLE shop_orders (
                    id TEXT PRIMARY KEY,
                    product_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    seller_uid TEXT NOT NULL,
                    seller_username TEXT NOT NULL,
                    buyer_uid TEXT NOT NULL,
                    buyer_username TEXT NOT NULL,
                    price_paise INTEGER NOT NULL,
                    delivery_fee_paise INTEGER NOT NULL,
                    total_paise INTEGER NOT NULL,
                    pickup_address TEXT NOT NULL,
                    pickup_pin TEXT NOT NULL,
                    seller_phone TEXT NOT NULL,
                    drop_address TEXT NOT NULL,
                    drop_city TEXT NOT NULL,
                    drop_pin TEXT NOT NULL,
                    status TEXT NOT NULL,
                    created_at INTEGER NOT NULL
                )
                """
            )

        agent.initialize_database()

        with agent.connect_database() as connection:
            order_columns = {
                row["name"] for row in connection.execute("PRAGMA table_info(shop_orders)")
            }
            product_info = connection.execute("PRAGMA table_info(shop_products)").fetchall()
            product_columns = {row["name"] for row in product_info}
            persisted = connection.execute(
                "SELECT id, title, active, is_demo, market_tier FROM shop_products"
            ).fetchone()
        self.assertEqual(persisted["id"], "shop-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
        self.assertEqual(persisted["title"], "Legacy listing stays")
        self.assertEqual(persisted["active"], 1)
        self.assertEqual(persisted["is_demo"], 0)
        self.assertEqual(persisted["market_tier"], "local")
        self.assertIn("payment_method", order_columns)
        self.assertIn("delivery_lat", order_columns)
        self.assertIn("delivery_lng", order_columns)
        self.assertIn("area_zone", order_columns)
        self.assertIn("is_demo", product_columns)
        self.assertIn("market_tier", product_columns)
        self.assertIn("media_json", product_columns)
        self.assertIn("compatibility", product_columns)
        self.assertIn("payment_id", order_columns)
        self.assertIn("payment_order_id", order_columns)
        self.assertIn("payment_status", order_columns)
        self.assertIn("delivery_slots", order_columns)
        self.assertIn("delivery_date", order_columns)
        self.assertIn("delivery_slot", order_columns)
        self.assertIn("upi_reference", order_columns)
        self.assertIn("checkout_reference", order_columns)
        market_tier_column = next(row for row in product_info if row["name"] == "market_tier")
        self.assertEqual(market_tier_column["dflt_value"], "'local'")
        media_json_column = next(row for row in product_info if row["name"] == "media_json")
        self.assertEqual(media_json_column["dflt_value"], '\'{"images":[],"videos":[]}\'')

    def test_demo_products_are_idempotent_orderable_and_clearable(self):
        real_product = self.create_product()
        self.assertEqual(seed_shop_demo_products.seed_demo_products(), 5)
        self.assertEqual(seed_shop_demo_products.seed_demo_products(), 0)

        with agent.connect_database() as connection:
            products = connection.execute(
                "SELECT * FROM shop_products WHERE is_demo = 1 ORDER BY created_at"
            ).fetchall()
        self.assertEqual(len(products), 5)
        self.assertEqual(
            {product["market_tier"] for product in products},
            {"local", "premium"},
        )
        self.assertEqual(
            {product["category"] for product in products},
            {"Electronics", "Fashion", "Second-Hand"},
        )
        self.assertEqual(
            {product["seller_name"] for product in products},
            {
                "Zudio Buldhana",
                "Jalan Computers",
                "Buldhana Resale Hub",
                "VORTEX Luxury & Flagship",
                "Aura Designer Studio",
            },
        )
        self.assertTrue(all(product["pickup_pin"] == "443001" for product in products))
        self.assertTrue(all(
            product["image_data"].startswith("data:image/svg+xml;charset=utf-8,")
            for product in products
        ))

        order_handler = self.request_handler(
            {
                "productId": products[0]["id"],
                "buyerUsername": "local.buyer",
                "buyerName": "Aditya",
                "buyerPhone": "9876543210",
                "dropAddress": "8 Station Road, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
            },
            uid="buyer-uid",
        )
        order_handler.create_shop_order()
        self.assertEqual(order_handler.responses[-1][0], 201)
        real_order_handler = self.request_handler(
            {
                "productId": real_product["id"],
                "buyerUsername": "local.buyer",
                "buyerName": "Aditya",
                "buyerPhone": "9876543210",
                "dropAddress": "8 Station Road, Buldhana",
                "dropCity": "Buldhana",
                "dropPin": "443001",
            },
            uid="other-buyer-uid",
        )
        real_order_handler.create_shop_order()
        self.assertEqual(real_order_handler.responses[-1][0], 201)
        self.assertEqual(seed_shop_demo_products.clear_demo_products(), 5)

        with agent.connect_database() as connection:
            product_count = connection.execute(
                "SELECT COUNT(*) FROM shop_products WHERE is_demo = 1"
            ).fetchone()[0]
            order_count = connection.execute("SELECT COUNT(*) FROM shop_orders").fetchone()[0]
            remaining_product = connection.execute(
                "SELECT id, is_demo FROM shop_products"
            ).fetchone()
            remaining_order = connection.execute(
                "SELECT product_id FROM shop_orders"
            ).fetchone()
        self.assertEqual(product_count, 0)
        self.assertEqual(order_count, 1)
        self.assertEqual(remaining_product["id"], real_product["id"])
        self.assertEqual(remaining_product["is_demo"], 0)
        self.assertEqual(remaining_order["product_id"], real_product["id"])

    def test_production_shop_feed_hides_demo_products(self):
        seed_shop_demo_products.seed_demo_products()
        feed = self.request_handler(path="/api/shop/products?limit=24&offset=0")
        feed.get_shop_products()
        self.assertEqual(feed.responses[-1][0], 200)
        self.assertEqual(feed.responses[-1][1]["products"], [])


if __name__ == "__main__":
    unittest.main()
