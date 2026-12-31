import unittest
from pathlib import Path


class VGuestPageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = (Path(__file__).resolve().parents[1] / "static" / "index.html").read_text(
            encoding="utf-8"
        )

    def test_guest_view_and_bottom_navigation_are_present(self):
        self.assertIn('id="view-guest" data-view="guest"', self.index)
        self.assertIn('data-destination="guest" aria-label="V-Guest"', self.index)
        self.assertNotIn('data-destination="profile" aria-label="V-User"', self.index)

    def test_guest_sections_and_working_controls_are_present(self):
        for identifier in (
            "guest-orders",
            "guest-buy-again",
            "guest-recent",
            "guest-lists",
            "guest-account",
            "guest-rewards",
            "guest-support",
            "guest-address-form",
            "guest-payment-form",
        ):
            self.assertIn(f'id="{identifier}"', self.index)
        self.assertIn('id="guest-language"', self.index)
        self.assertIn('id="guest-notifications"', self.index)
        self.assertIn('id="guest-seller-request"', self.index)
        self.assertIn('id="guest-owner-link"', self.index)
        self.assertIn('"#guest-seller-request").addEventListener("click"', self.index)
        self.assertIn('fetch("/api/vortex-owner/seller-access/request"', self.index)
        settings_position = self.index.index('id="guest-settings"')
        request_position = self.index.index('id="guest-seller-request"')
        notifications_position = self.index.index('id="guest-notifications"')
        self.assertLess(settings_position, request_position)
        self.assertLess(request_position, notifications_position)

    def test_guest_navigation_maps_profile_route_to_guest(self):
        self.assertIn('if (name === "profile") name = "guest";', self.index)
        self.assertIn('if (name === "guest") void loadVGuestData();', self.index)


if __name__ == "__main__":
    unittest.main()
