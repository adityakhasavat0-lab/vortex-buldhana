import unittest
from pathlib import Path


class VMenuPageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = (Path(__file__).resolve().parents[1] / "static" / "index.html").read_text(
            encoding="utf-8"
        )

    def test_menu_replaces_v_streams_bottom_tab_and_has_a_routed_view(self):
        self.assertIn('id="view-menu" data-view="menu"', self.index)
        self.assertIn('data-destination="menu" aria-label="Menu"', self.index)
        self.assertNotIn('data-destination="reels" aria-label="V-Streams"', self.index)
        self.assertIn('"reels", "menu", "shop"', self.index)

    def test_menu_explorer_and_quick_actions_are_wired(self):
        for tab in (
            "top-picks",
            "local-market",
            "premium-market",
            "deals-trending",
            "electronics",
            "fashion",
            "second-hand",
        ):
            self.assertIn(f'data-menu-tab="{tab}"', self.index)
        self.assertIn('id="menu-category-grid"', self.index)
        self.assertIn('id="menu-cart-count"', self.index)
        self.assertIn('id="menu-owner-link"', self.index)
        self.assertIn(
            'openShopFilter(\n            card.dataset.menuMarket,\n            card.dataset.menuCategory || "",\n            card.dataset.menuTrending === "true",',
            self.index,
        )
        self.assertIn('document.querySelector("#guest-support-modal").hidden = false', self.index)


if __name__ == "__main__":
    unittest.main()
