import re
import unittest
from pathlib import Path


class ThemeEngineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = (Path(__file__).resolve().parents[1] / "static" / "index.html").read_text(
            encoding="utf-8"
        )

    def test_head_bootstrap_resolves_saved_mode_before_styles_render(self):
        bootstrap_start = self.index.index("<script>\n      (() => {")
        bootstrap_end = self.index.index("</script>", bootstrap_start) + len("</script>")
        style_start = self.index.index("<style>", bootstrap_start)
        bootstrap = self.index[bootstrap_start:bootstrap_end]

        self.assertLess(bootstrap_end, style_start)
        self.assertIn('localStorage.getItem("vortex.settings.v1")', bootstrap)
        self.assertIn('window.matchMedia("(prefers-color-scheme: light)")', bootstrap)
        self.assertIn('root.dataset.theme = resolvedTheme;', bootstrap)
        self.assertIn('root.dataset.vortexTheme = "white"', bootstrap)

    def test_system_mode_follows_device_changes_and_cyber_override_is_persisted(self):
        self.assertIn('themeMode: "system"', self.index)
        self.assertIn('colorSchemeQuery.addEventListener("change", updateSystemTheme)', self.index)
        self.assertIn('if (settings.themeMode === "system") applyThemeMode("system");', self.index)
        self.assertIn('localStorage.setItem(settingsStorageKey, JSON.stringify(settings))', self.index)
        self.assertIn('settings.themeMode === "cyber" ? "system" : "cyber"', self.index)
        self.assertIn('themeToggle.setAttribute("aria-pressed", String(isCyberGlow))', self.index)

    def test_theme_settings_offer_system_and_cyber_modes(self):
        settings = re.search(r'<select id="theme-select" name="themeMode">(.*?)</select>', self.index, re.S)
        self.assertIsNotNone(settings)
        self.assertIn('<option value="system">Follow device (System)</option>', settings.group(1))
        self.assertIn('<option value="cyber">Cyber Glow</option>', settings.group(1))


if __name__ == "__main__":
    unittest.main()
