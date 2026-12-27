import unittest
from pathlib import Path


class VShopPageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = (Path(__file__).resolve().parents[1] / "static" / "index.html").read_text(
            encoding="utf-8"
        )

    def test_shop_header_and_filter_bar_have_only_required_markets_and_categories(self):
        self.assertIn("V-Shop — <span id=\"shop-heading-location\">Buldhana 443001</span>", self.index)
        self.assertIn("₹199+ Free Delivery · ₹15 below ₹199 · 12 PM &amp; 6 PM slots", self.index)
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
        self.assertNotIn("Kirana &amp; Daily", category_filters)
        self.assertNotIn("Homemade", category_filters)

    def test_shop_seller_visibility_is_limited_to_owner_and_approved_unblocked_partners(self):
        self.assertIn("＋ Add Product / Sell", self.index)
        self.assertIn("const canSell = !vortexSellerBlocked", self.index)
        self.assertIn("|| (vortexAccountRole === \"approved_seller\" && vortexSellerApproved)", self.index)
        self.assertIn("currentUser?.id === vortexOwnerUid", self.index)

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

    def test_shop_empty_state_resets_filters_or_opens_menu_and_demo_items_are_hidden_live(self):
        self.assertIn('id="shop-empty-state"', self.index)
        self.assertIn('data-shop-reset', self.index)
        self.assertIn('data-shop-menu', self.index)
        self.assertIn('if (target?.closest("[data-shop-reset]")) resetShopFilters();', self.index)
        self.assertIn('else if (target?.closest("[data-shop-menu]")) showView("menu");', self.index)
        self.assertIn('product && (showDemoProducts || product.isDemo !== true)', self.index)


if __name__ == "__main__":
    unittest.main()
