import unittest
from pathlib import Path


class VortexHomePageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = (Path(__file__).resolve().parents[1] / "static" / "index.html").read_text(
            encoding="utf-8"
        )

    def test_home_has_market_navigation_trending_and_support_sections(self):
        for marker in (
            'id="view-home" data-view="home"',
            'id="home-hero-track"',
            'data-home-market="local"',
            'data-home-market="premium"',
            'data-home-category="Electronics"',
            'data-home-category="Fashion"',
            'data-home-category="Second-Hand"',
            'data-home-category="Homemade"',
            'id="home-products-grid"',
            'id="home-products-empty"',
            'id="home-social-feed"',
            "https://wa.me/",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)

    def test_home_loads_separate_verified_market_shelves_and_adds_to_cart(self):
        self.assertIn('marketTier: market.tier', self.index)
        self.assertIn('featured: "1"', self.index)
        self.assertIn('trending: "1"', self.index)
        self.assertIn('limit: "48"', self.index)
        self.assertIn('product.marketTier === market.tier', self.index)
        self.assertIn('product.sellerVerified === true', self.index)
        self.assertIn('section.dataset.homeMarketShelves = market.tier;', self.index)
        self.assertIn('row.className = "home-product-row";', self.index)
        self.assertIn('appendHomeProductShelf(section, `Trending in ${market.label}`, products);', self.index)
        self.assertIn('add.dataset.homeAdd = product.id;', self.index)
        self.assertIn("if (product) guestAddToCart(product);", self.index)
        self.assertIn('if (name === "home") void loadHomeProducts();', self.index)
        self.assertIn('target.closest("#home-products-retry")', self.index)

    def test_owner_marketing_upload_is_private_and_header_shortcuts_are_removed(self):
        for marker in (
            ".top-actions > #notification-bell",
            ".top-actions > #open-search",
            ".top-actions > #direct-chat { display: none !important; }",
            'id="home-marketing-upload"',
            "document.querySelector(\"#home-marketing-upload\").hidden = !ownerIdentity;",
            'target.closest("#home-marketing-upload")',
            "if (!guestOwnerIdentity()) return;",
            "void openShopSellModal();",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)

    def test_home_layout_constrains_intrinsic_content_to_mobile_viewport(self):
        self.assertIn(
            ".home-page { display: grid; grid-template-columns: minmax(0, 1fr);",
            self.index,
        )
        self.assertIn(
            ".home-trust-strip > span:last-child { min-width: 0; flex: 1 1 180px; }",
            self.index,
        )
        self.assertIn(".home-category-chips { display: flex; gap: 7px; overflow-x: auto;", self.index)

    def test_api_errors_are_safe_and_file_protocol_shows_a_server_hint(self):
        self.assertIn("async function readVortexApiJson(response, action)", self.index)
        helper = self.index.split("async function readVortexApiJson(response, action)", 1)[1]
        helper = helper.split("function resolveVortexApiResponse", 1)[0]
        self.assertIn("body = await response.text();", helper)
        self.assertLess(helper.index("if (!response.ok)"), helper.index("result = JSON.parse(body);"))
        self.assertIn("Public catalog browsing should work without seller approval.", self.index)
        self.assertIn('window.location.protocol === "file:"', self.index)
        self.assertIn("Open VORTEX through a local server or its Railway/Firebase URL.", self.index)

    def test_home_feed_is_compact_and_saves_posts_to_guest_lists(self):
        self.assertIn(
            ".filter((post) => !post.isSystemSeed && !post.isReelOnly && post.isDemo !== true",
            self.index,
        )
        self.assertIn(
            "/^demo-vortex_local_demo_[0-9]{4}-(?:post|reel)$/.test(post.id)",
            self.index,
        )
        self.assertIn("if (post.closest(\"#home-social-feed\"))", self.index)
        self.assertIn("renderGuestList();", self.index)
        self.assertIn("Saved to V-Guest Lists.", self.index)


if __name__ == "__main__":
    unittest.main()
