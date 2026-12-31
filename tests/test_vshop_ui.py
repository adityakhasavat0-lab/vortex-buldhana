import unittest
from pathlib import Path


class VShopPageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = (Path(__file__).resolve().parents[1] / "static" / "index.html").read_text(
            encoding="utf-8"
        )
        cls.owner_js = (Path(__file__).resolve().parents[1] / "static" / "vortex-owner.js").read_text(
            encoding="utf-8"
        )
        cls.marketplace_js = (Path(__file__).resolve().parents[1] / "static" / "marketplace.js").read_text(
            encoding="utf-8"
        )
        cls.owner_html = (Path(__file__).resolve().parents[1] / "static" / "vortex-owner.html").read_text(
            encoding="utf-8"
        )

    def test_shop_header_and_filter_bar_have_only_required_markets_and_categories(self):
        self.assertIn("V-Shop — <span id=\"shop-heading-location\">Buldhana 443001</span>", self.index)
        self.assertIn("₹199+ Free Delivery · ₹15 below ₹199 · 12 PM &amp; 6 PM slots", self.index)
        self.assertNotIn('id="shop-area-label"', self.index)
        self.assertIn("grid-template-columns: minmax(0, 1fr) auto", self.index)
        self.assertIn(".shop-heading-row > .shop-delivery-banner { grid-column: 1 / -1", self.index)
        self.assertIn("max-width: min(100%, 300px)", self.index)
        self.assertIn('id="shop-sell-open"', self.index)
        self.assertIn("linear-gradient(110deg, #8b5cf6, #22d3ee)", self.index)
        self.assertIn('placeholder="Search products, sellers, categories..."', self.index)
        market_tabs = self.index.split('id="shop-market-tabs"', 1)[1].split("</div>", 1)[0]
        self.assertEqual(market_tabs.count('data-shop-tier="'), 2)
        self.assertIn(">Local Market</button>", market_tabs)
        self.assertIn(">Premium Market</button>", market_tabs)
        category_filters = self.index.split('id="shop-category-filters"', 1)[1].split("</div>", 1)[0]
        for marker in (
            'data-shop-trending="1"',
            'data-shop-category="Electronics"',
            'data-shop-category="Fashion"',
            'data-shop-category="Second-Hand"',
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, category_filters)
        self.assertIn('data-shop-category="Kirana &amp; Daily"', category_filters)
        self.assertIn('data-shop-category="Homemade"', category_filters)

    def test_shop_seller_visibility_is_limited_to_owner_and_approved_unblocked_partners(self):
        self.assertIn("＋ Add Product / Sell", self.index)
        self.assertIn("const canSell = !vortexSellerBlocked", self.index)
        self.assertIn("|| (vortexAccountRole === \"approved_seller\" && vortexSellerApproved)", self.index)
        self.assertIn("currentUser?.id === vortexOwnerUid", self.index)

    def test_seller_panel_refreshes_approval_from_authoritative_api(self):
        seller_panel = self.index.split("async function loadShopSellerPerformance()", 1)[1]
        seller_panel = seller_panel.split("async function loadShopDashboard()", 1)[0]
        self.assertIn('fetch("/api/shop/seller-dashboard"', seller_panel)
        self.assertIn("if (response.status === 403)", seller_panel)
        self.assertIn('vortexAccountRole = "approved_seller";', seller_panel)
        self.assertIn("vortexSellerApproved = true;", seller_panel)
        self.assertIn("sellerPanelButton.hidden = !firebaseUserId || !isLoggedIn || ownerIdentity;", self.index)

    def test_approved_seller_can_open_panel_from_home_and_vshop(self):
        for marker in (
            'id="home-seller-panel-cta"',
            'id="home-open-seller-panel"',
            'id="shop-open-seller-panel"',
            'showView("earning-store")',
            'if (name === "home") {',
            'if (name === "shop") {',
            "void loadShopSellerPerformance();",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)
        self.assertIn('homeSellerPanel.hidden = !canSell || ownerIdentity;', self.index)
        self.assertIn('shopSellerPanel.hidden = !canSell || ownerIdentity;', self.index)
        self.assertIn("vortexSellerApproved = false;", self.index)

    def test_owner_approval_action_reports_server_result_and_disables_duplicates(self):
        approval = self.owner_js.split("async function resolveRequest(action, requestId, triggerButton)", 1)[1]
        approval = approval.split("async function setSellerBlock", 1)[0]
        self.assertIn('result.status !== expectedStatus', approval)
        self.assertIn("button.disabled = true;", approval)
        self.assertIn('button.setAttribute("aria-busy", "true");', approval)
        self.assertIn("Seller approved. Their V-Shop panel is now enabled.", approval)
        self.assertIn('$("#access-status").textContent = `Seller request update failed:', approval)
        self.assertIn('data-approve-request="${request.id}">Approve</button>', self.owner_js)
        self.assertIn('approveButton.addEventListener("click"', self.owner_js)
        self.assertIn('resolveRequest("confirm", request.id, approveButton)', self.owner_js)
        self.assertIn('data-block-request="${request.id}">Block</button>', self.owner_js)
        self.assertIn('row.querySelector("[data-block-request]").addEventListener("click"', self.owner_js)
        self.assertNotIn('id="confirm-access"', self.owner_html)

    def test_owner_poll_keeps_unchanged_seller_request_buttons_attached(self):
        refresh = self.owner_js.split("async function refreshSellerAccess()", 1)[1]
        refresh = refresh.split("async function readSellerImage", 1)[0]
        self.assertIn("sellerStateRendered: false,", self.owner_js)
        self.assertIn("JSON.stringify(state.sellerState) !== JSON.stringify(nextSellerState)", refresh)
        self.assertIn("state.sellerStateRendered = true;", refresh)

    def test_checkout_ui_uses_server_delivery_policy_for_cart_and_single_item(self):
        self.assertIn("freeDeliveryThresholdPaise: 19900", self.index)
        self.assertIn("function shopDeliveryFeeForSubtotal(subtotal)", self.index)
        self.assertIn("shopDeliveryFeeForSubtotal(subtotal)", self.index)
        self.assertIn("shopDeliveryFeeForSubtotal(product.pricePaise)", self.index)
        self.assertIn("freeDeliveryThresholdPaise: 19900", self.marketplace_js)
        self.assertIn("return subtotal + deliveryFee;", self.marketplace_js)

    def test_shop_cards_save_add_and_open_a_working_quick_view(self):
        for marker in (
            "main.dataset.shopQuickView = product.id;",
            'save.dataset.shopSave = product.id;',
            'buy.dataset.shopBuy = product.id;',
            "guestToggleWishlist(productId);",
            "guestAddToCart(cachedProduct);",
            'id="shop-quick-view"',
            'id="shop-quick-view-description"',
            "Available for order",
            "shareGuestCartProduct(product.id)",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)

    def test_shop_catalog_is_market_scoped_and_rendered_as_swipeable_store_shelves(self):
        for marker in (
            'id="shop-trending-grid"',
            'id="shop-product-grid"',
            'class="shop-product-grid"',
            "scroll-snap-type: x mandatory",
            "function renderShopShelves(products)",
            "product.marketTier !== shopMarketTier",
            "product.marketTier === shopMarketTier",
            'marketTier: shopMarketTier',
            "/thewigy/i.test",
            'shelf.className = "shop-store-shelf"',
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)

    def test_shop_empty_state_resets_filters_or_opens_menu_and_demo_items_are_hidden_live(self):
        self.assertIn('id="shop-empty-state"', self.index)
        self.assertIn('data-shop-reset', self.index)
        self.assertIn('data-shop-menu', self.index)
        self.assertIn('if (target?.closest("[data-shop-reset]")) resetShopFilters();', self.index)
        self.assertIn('else if (target?.closest("[data-shop-menu]")) showView("menu");', self.index)
        self.assertIn("product && product.marketTier === shopMarketTier", self.index)
        self.assertIn("(showDemoProducts || product.isDemo !== true)", self.index)

    def test_shop_feed_uses_safe_json_errors_and_keeps_retry_action(self):
        self.assertIn('readVortexApiJson(response, "V-Shop products")', self.index)
        self.assertIn('shopLoadMore.textContent = "Retry";', self.index)
        self.assertIn('shopLoadMore.addEventListener("click", () => void loadShopProducts(false));', self.index)

    def test_public_catalog_reads_skip_session_tokens_and_use_configured_api_origin(self):
        self.assertIn('function isPublicCatalogRead(url, method)', self.index)
        self.assertIn('["/api/shop/products", "/api/shop/config"].includes(url.pathname)', self.index)
        self.assertIn("&& !isPublicCatalogRead(requestUrl, requestMethod)", self.index)
        self.assertIn("&& !isPublicCatalogRead(requestUrl, method)", self.index)
        self.assertIn('["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)', self.index)

    def test_upi_checkout_shows_configured_qr_and_never_treats_preview_as_payment(self):
        for marker in (
            'id="cart-upi-qr-panel"',
            'id="cart-upi-order-total"',
            'id="cart-upi-order-id"',
            'id="cart-upi-demo-warning"',
            'id="cart-upi-reference"',
            "PAYMENT_PENDING_VERIFICATION",
            "createShopCheckoutReference",
            "cartCheckoutSubmitting",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)
        self.assertIn("VORTEX_UPI_QR_IMAGE_URL", (Path(__file__).resolve().parents[1] / ".env.example").read_text(
            encoding="utf-8"
        ))

    def test_buyer_receipt_and_owner_queue_render_upi_verification_status(self):
        self.assertIn('order.paymentStatus === "PAYMENT_PENDING_VERIFICATION"', self.index)
        self.assertIn("order.upiReference", self.index)
        self.assertIn('order.paymentStatus === "PAYMENT_PENDING_VERIFICATION"', self.owner_js)
        self.assertIn("order.upiReference", self.owner_js)

    def test_demo_upi_qr_is_unavailable_at_checkout(self):
        self.assertIn('upiRadio.disabled = shopConfig.upiQrIsDemo', self.index)
        self.assertIn('Choose COD.', (Path(__file__).resolve().parents[1] / "static" / "index.html").read_text(
            encoding="utf-8"
        ))

    def test_privacy_terms_and_authenticated_account_deletion_pages_exist(self):
        root = Path(__file__).resolve().parents[1]
        backend = (root / "agent.py").read_text(encoding="utf-8")
        deletion_page = (root / "static" / "account-deletion.html").read_text(encoding="utf-8")
        privacy_page = (root / "static" / "privacy.html").read_text(encoding="utf-8")
        terms_page = (root / "static" / "terms.html").read_text(encoding="utf-8")
        for route in ("/privacy", "/terms", "/account-deletion"):
            with self.subTest(route=route):
                self.assertIn(f'"{route}":', backend)
        self.assertIn('accountDeletionUrl("/api/account/delete")', deletion_page)
        self.assertIn('apiBaseUrl.protocol !== "https:"', deletion_page)
        self.assertIn('X-Firebase-ID-Token', deletion_page)
        self.assertIn("within 30 days", privacy_page)
        self.assertIn("vortexowner7@gmail.com", privacy_page)
        self.assertIn("/api/moderation/reports", self.index)
        self.assertIn("dataset.chatReport", self.index)
        self.assertIn('id="moderation-owner-box"', self.owner_html)
        self.assertIn("/api/vortex-owner/reports", self.owner_js)
        self.assertIn("no cash value", terms_page)

    def test_backup_policy_is_conditional_and_documents_retention_and_restore(self):
        root = Path(__file__).resolve().parents[1]
        privacy_page = (root / "static" / "privacy.html").read_text(encoding="utf-8")
        readme = (root / "README.md").read_text(encoding="utf-8")
        self.assertIn("When encrypted off-site backups are enabled", privacy_page)
        self.assertIn("up to 395 days", privacy_page)
        self.assertIn("VORTEX_BACKUP_ENCRYPTION_KEY", readme)
        self.assertIn("retaining up to 30 dated daily objects and 12 monthly objects", readme)
        self.assertIn("--confirm-replace", readme)
        self.assertIn("COPY scripts/railway_data_backup.py", (root / "Dockerfile").read_text(encoding="utf-8"))

    def test_checkout_collects_buyer_selected_buldhana_delivery_date_and_slot(self):
        for marker in (
            'id="cart-delivery-date"',
            'id="cart-delivery-slot"',
            'deliveryDate: document.querySelector("#cart-delivery-date").value',
            'deliverySlot: document.querySelector("#cart-delivery-slot").value',
            "Buldhana Delivery · ${formatGuestOrderEta(dateInput.value, slot)}",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)
        backend = (Path(__file__).resolve().parents[1] / "agent.py").read_text(encoding="utf-8")
        self.assertIn("normalize_shop_delivery_schedule", backend)
        self.assertIn("delivery_date, delivery_slot", backend)

    def test_owner_dispatch_board_has_date_slot_filters_actions_and_packing_list(self):
        for filter_name in ("today", "tomorrow", "pending-upi", "packed", "out-for-delivery"):
            with self.subTest(filter_name=filter_name):
                self.assertIn(f'data-order-filter="{filter_name}"', self.owner_html)
        for marker in (
            "groupCheckoutOrders(state.orders)",
            "order.deliveryDate === today",
            "order.deliveryDate === tomorrow",
            "order.paymentStatus === \"PAYMENT_PENDING_VERIFICATION\"",
            '["packed", "Mark Packed", ""]',
            '["out-for-delivery", "Out for Delivery", "accept"]',
            '["delivered", "Delivered", "accept"]',
            "https://wa.me/",
            "tomorrowPackingList()",
            "navigator.clipboard.writeText(summary.text)",
            "window.print()",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.owner_js)
        self.assertIn("packing-list-print", self.owner_html)
        self.assertIn("Enable order alerts", self.owner_html)
        self.assertIn("window.setInterval", self.owner_js)
        self.assertIn("Notification.requestPermission()", self.owner_js)
        self.assertIn('new Notification("New VORTEX order"', self.owner_js)
        self.assertIn("order.buyerName || order.buyerUsername", self.owner_js)
        self.assertIn("order.deliverySlot", self.owner_js)

    def test_vshop_dashboard_links_owner_to_delivery_desk(self):
        self.assertIn('id="shop-open-order-dispatch"', self.index)
        self.assertIn("!guestOwnerIdentity()", self.index)
        self.assertIn("window.Capacitor?.isNativePlatform?.() === true", self.index)
        self.assertIn('? "/vortex-owner.html"', self.index)
        self.assertIn(': "/vortex-owner"', self.index)

    def test_native_owner_and_marketplace_pages_use_the_secure_api_url(self):
        for name, script in (("owner", self.owner_js), ("marketplace", self.marketplace_js)):
            with self.subTest(script=name):
                self.assertIn("window.Capacitor?.isNativePlatform?.()", script)
                self.assertIn('fetch("/vortex-config.json"', script)
                self.assertIn('apiBaseUrl.protocol !== "https:"', script)
                self.assertIn("new URL(path, await nativeApiBaseUrlPromise)", script)
        self.assertIn(
            "const vortexNativeApp = window.Capacitor?.isNativePlatform?.() === true;",
            self.index,
        )
        self.assertIn(
            'if (!vortexNativeApp && ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)) return "";',
            self.index,
        )

    def test_aditya_delivery_desk_replaces_live_and_is_owner_locked(self):
        for marker in (
            'id="aditya-dispatch-button"',
            'const vortexOwnerEmail = "adityaking31443@gmail.com"',
            "firebaseAuthEmail === vortexOwnerEmail",
            "clearLiveDemoDataForOwner()",
            "localStorage.removeItem(liveStorageKey)",
            'id="view-live" data-view="live" aria-label="Live stream" hidden',
            'id="store-live-selling-section" aria-labelledby="store-live-selling-heading" hidden',
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)
        self.assertNotIn('data-destination="live"', self.index)
        self.assertNotIn('data-system-destination="live"', self.index)
        self.assertIn('id="owner-main" hidden', self.owner_html)
        self.assertIn('const OWNER_EMAIL = "adityaking31443@gmail.com"', self.owner_js)
        self.assertIn("user?.uid === OWNER_UID", self.owner_js)

    def test_delivery_desk_has_owner_quick_actions_and_live_verified_shop_shelves(self):
        self.assertNotIn('id="followers-button"', self.owner_html)
        self.assertNotIn(">Manage</button>", self.owner_html)
        for marker in (
            'id="owner-add-toggle"',
            'id="seller-onboard-form"',
            'name="email"',
            'name="commissionRupees"',
            'id="pending-seller-profiles"',
            'id="owner-seller-profiles"',
            'id="owner-store-shelves"',
            'id="refresh-owner-catalog"',
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.owner_html)
        self.assertIn("requestButton.hidden = state.isOwner;", self.owner_js)
        self.assertIn("if (state.isOwner) refreshes.push(refreshOwnerCatalog());", self.owner_js)
        self.assertIn("if (state.isOwner) void refreshOwnerData();", self.owner_js)
        self.assertIn("product.sellerVerified === true", self.owner_js)
        self.assertIn("product.marketTier === marketTier", self.owner_js)
        self.assertIn("VORTEX commission ledger", self.owner_js)
        self.assertIn("const key = `${product.marketTier}|${product.sellerUid}`;", self.owner_js)
        self.assertIn('row.className = "owner-shop-products";', self.owner_js)
        self.assertIn("/api/vortex-owner/seller-profiles", self.owner_js)
        self.assertIn("Approved · waiting for seller sign-in", self.owner_js)
        self.assertIn("scroll-snap-type: x mandatory", (Path(__file__).resolve().parents[1] / "static" / "vortex-owner.css").read_text(
            encoding="utf-8"
        ))

    def test_approved_seller_panel_shows_private_orders_returns_and_commission_ledger(self):
        for marker in (
            'id="shop-seller-performance"',
            'id="seller-today-sales"',
            'id="seller-today-orders"',
            'id="seller-return-list"',
            'id="seller-trending-list"',
            'id="seller-total-commission"',
            'id="seller-panel-button"',
            "/api/shop/seller-dashboard",
            "per item priced above ₹200",
            "not automatically deducted",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)
        backend = (Path(__file__).resolve().parents[1] / "agent.py").read_text(encoding="utf-8")
        self.assertIn("link_approved_seller_profile", backend)
        self.assertIn("commission_paise = self.shop_seller_commission", backend)
        self.assertIn("status = 'Returned'", backend)
        self.assertIn('data-order-action="return"', self.owner_js)
        self.assertIn('id="return-queue"', self.owner_html)

    def test_owner_finance_panel_tracks_settlements_rider_payroll_and_safe_payments(self):
        for marker in (
            'id="owner-finance-section"',
            'id="owner-seller-finance"',
            'id="rider-create-form"',
            'id="owner-rider-finance"',
            'id="owner-finance-history"',
            "COD is not seller-payable until cash is reconciled",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.owner_html)
        for marker in (
            "/api/vortex-owner/finance",
            "/api/vortex-owner/seller-payouts",
            "/api/vortex-owner/riders",
            "/assign-rider",
            "cash-handover",
            "insert_seller_order_ledger",
            "vortex_rider_payroll_adjustments",
            "source_key TEXT NOT NULL UNIQUE",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.owner_js + (Path(__file__).resolve().parents[1] / "agent.py").read_text(
                    encoding="utf-8"
                ))
        self.assertIn('id="cart-razorpay-option"', self.index)
        self.assertIn("/api/marketplace/payment/config", self.index)
        self.assertIn("JSON.stringify({ items })", self.index)
        marketplace = (Path(__file__).resolve().parents[1] / "static" / "marketplace.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("JSON.stringify({ productIds: state.cart })", marketplace)
        self.assertNotIn("amountPaise: cartTotal()", marketplace)

    def test_direct_vshop_checkout_collects_contact_and_delivery_schedule(self):
        for marker in (
            'id="shop-buyer-name-input"',
            'id="shop-buyer-phone-input"',
            'id="shop-delivery-date-input"',
            'id="shop-delivery-slot-input"',
            'buyerName: document.querySelector("#shop-buyer-name-input").value.trim()',
            'buyerPhone: document.querySelector("#shop-buyer-phone-input").value.trim()',
            'deliveryDate: document.querySelector("#shop-delivery-date-input").value',
            'deliverySlot: document.querySelector("#shop-delivery-slot-input").value',
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)

    def test_buyer_order_detail_shows_four_step_eta_and_persisted_status_notifications(self):
        for marker in (
            'id="guest-order-detail-modal"',
            'id="guest-order-notifications"',
            "createGuestOrderTracker(order.status, false)",
            "createGuestOrderTracker(order.status, true)",
            "formatGuestOrderEta(order.deliveryDate, order.deliverySlot)",
            '"/api/shop/dashboard/notifications/read"',
            '"Order Placed", "Packed", "Out for Delivery", "Delivered"',
            'notification.targetType === "shop_order"',
            'void loadGuestOrders().then(() => openGuestOrderDetail(notification.targetId))',
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)

    def test_checkout_displays_receipt_and_navigation_actions_after_order_creation(self):
        for marker in (
            'id="cart-checkout-confirmation"',
            'id="cart-confirmation-order-id"',
            'id="cart-confirmation-delivery-status"',
            'id="cart-confirmation-payment-status"',
            'id="cart-confirmation-slots"',
            'id="cart-confirmation-view-orders"',
            'id="cart-confirmation-continue"',
            'submit.textContent = "Placing order…";',
            "guestState.cart = guestState.cart.filter((item) => !purchasedIds.has(item.id));",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)
        self.assertIn('"12 PM & 6 PM"', (Path(__file__).resolve().parents[1] / "agent.py").read_text(
            encoding="utf-8"
        ))

    def test_product_detail_gallery_renders_multiple_photos_and_lazy_product_videos(self):
        for marker in (
            'id="product-detail-gallery-track"',
            'id="product-detail-thumbnails"',
            'id="product-detail-video-preview"',
            'id="product-detail-lightbox"',
            "function productDetailMediaSources(product)",
            "product.images",
            "product.videos",
            'video.preload = "metadata";',
            "video.playsInline = true;",
            'label.textContent = "Product video";',
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)

    def test_product_detail_gallery_switches_thumbnails_and_falls_back_to_main_image(self):
        self.assertIn("function selectProductDetailSlide(event)", self.index)
        self.assertIn('addEventListener("click", selectProductDetailSlide)', self.index)
        self.assertIn('image.src = productDetailMediaUrl(media.src);', self.index)
        self.assertIn('const primary = guestProductImage(product);', self.index)
        self.assertIn("openProductDetailLightbox(index);", self.index)
        self.assertIn("syncProductDetailActiveSlide(activeIndex);", self.index)

    def test_seller_form_uploads_validated_multi_media_for_create_and_edit(self):
        self.assertIn(
            'accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" multiple',
            self.index,
        )
        self.assertIn("Add up to 8 photos and 2 short videos", self.index)
        self.assertIn("async function validateShopProductVideo(file)", self.index)
        self.assertIn("file.size > 30 * 1024 * 1024", self.index)
        self.assertIn("duration > 60", self.index)
        self.assertIn("uploadSelectedMedia(file", self.index)
        self.assertIn('method: editingShopProduct ? "PUT" : "POST"', self.index)
        self.assertIn("validate_shop_product_media", (Path(__file__).resolve().parents[1] / "agent.py").read_text(
            encoding="utf-8"
        ))

    def test_seller_media_picker_accumulates_batches_and_renders_controls(self):
        for marker in (
            'id="shop-media-preview"',
            'id="shop-media-counts"',
            'id="shop-media-status"',
            "shopProductImageFiles.push(...newImages);",
            "shopProductVideoFiles.push(...newVideos);",
            'shopMediaActionButton("Set cover", "set-cover", "photo-file"',
            'shopMediaActionButton("Remove", "remove", "video-file"',
            "moveShopMediaItem(mediaLists[kind], index",
            "const extraImageFiles = shopProductImageFiles.filter((file) => file !== shopProductCoverFile);",
            "images: [...uploadedImages, ...shopProductImages, ...uploadedExtraImages]",
            "videos: [...shopProductVideos, ...uploadedVideos]",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)


if __name__ == "__main__":
    unittest.main()
