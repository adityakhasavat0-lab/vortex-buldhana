import unittest
from pathlib import Path


class ProductDetailPageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = (Path(__file__).resolve().parents[1] / "static" / "index.html").read_text(
            encoding="utf-8"
        )

    def test_home_and_shop_products_open_the_shared_detail_view(self):
        self.assertIn("card.dataset.homeProductId = product.id;", self.index)
        self.assertIn('target.closest("[data-home-product-id]")', self.index)
        self.assertIn("openProductDetail(product, productCard);", self.index)
        self.assertIn("openProductDetail(cachedProduct, quickView);", self.index)

    def test_product_detail_includes_gallery_delivery_and_sticky_actions(self):
        for marker in (
            'id="product-detail"',
            'id="product-detail-gallery-track"',
            'id="product-detail-gallery-dots"',
            'class="product-detail-bought"',
            'id="product-detail-delivery-area"',
            'id="product-detail-quantity-increase"',
            'id="product-detail-add"',
            'id="product-detail-buy"',
            'id="product-detail-sticky"',
            'id="product-detail-related"',
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, self.index)
        self.assertIn('aria-modal="true"', self.index)
        self.assertIn("mainActions.getBoundingClientRect().bottom > scrollBounds.top", self.index)

    def test_product_detail_uses_real_rating_state_and_discloses_local_reviews(self):
        self.assertIn("No ratings yet · Be the first to review", self.index)
        self.assertIn("Reviews are saved on this device only and are not verified or shared with sellers.", self.index)
        self.assertIn("Saved product reviews must be an array.", self.index)
        self.assertIn("Report saved on this device. It was not sent to VORTEX.", self.index)

    def test_product_detail_preserves_history_and_filters_demo_products(self):
        self.assertIn("history.pushState({ ...state, productDetailId: product.id }, \"\", location.href);", self.index)
        self.assertIn('event.key === "Escape"', self.index)
        self.assertIn("event.state?.productDetailId", self.index)
        self.assertIn('product.isDemo === true && !["localhost", "127.0.0.1"].includes(window.location.hostname)', self.index)
        self.assertIn("candidate.isDemo !== true", self.index)


if __name__ == "__main__":
    unittest.main()
