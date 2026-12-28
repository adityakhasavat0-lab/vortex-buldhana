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
            'id="home-products-grid"',
            'id="home-products-empty"',
            'id="home-social-feed"',
            "https://wa.me/",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)

    def test_home_loads_approved_trending_products_and_adds_to_cart(self):
        self.assertIn("/api/shop/products?featured=1&trending=1&limit=4&offset=0", self.index)
        self.assertIn('readVortexApiJson(response, "Trending products")', self.index)
        self.assertIn('add.dataset.homeAdd = product.id;', self.index)
        self.assertIn("if (product) guestAddToCart(product);", self.index)
        self.assertIn('if (name === "home") void loadHomeProducts();', self.index)
        self.assertIn('target.closest("#home-products-retry")', self.index)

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
