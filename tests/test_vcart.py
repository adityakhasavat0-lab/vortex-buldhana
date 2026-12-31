import unittest
from pathlib import Path


class VCartPageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = (Path(__file__).resolve().parents[1] / "static" / "index.html").read_text(
            encoding="utf-8"
        )

    def test_cart_replaces_studio_bottom_tab_and_has_a_routed_view(self):
        self.assertIn('id="view-cart" data-view="cart"', self.index)
        self.assertIn('data-destination="cart" aria-label="V-Cart"', self.index)
        self.assertNotIn('data-destination="camera" aria-label="V-Studio"', self.index)
        self.assertIn('"menu", "shop", "cart", "earning-store"', self.index)

    def test_cart_controls_cover_selection_quantity_saved_items_and_checkout(self):
        for identifier in (
            "cart-subtotal",
            "cart-proceed",
            "cart-delivery-progress",
            "cart-select-toggle",
            "cart-items",
            "cart-nav-count",
            "cart-checkout-form",
            "cart-buyer-name",
            "cart-buyer-phone",
            "cart-delivery-address",
        ):
            self.assertIn(f'id="{identifier}"', self.index)
        self.assertIn('save.dataset.cartAction = "save"', self.index)
        self.assertIn('share.dataset.cartAction = "share"', self.index)
        self.assertIn('guestApiFetch("/api/marketplace/checkout"', self.index)


if __name__ == "__main__":
    unittest.main()
