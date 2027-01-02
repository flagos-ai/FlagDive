"""Optional camera tests, run in the RUA rendering environment."""
import unittest

import numpy as np
from PIL import Image

from scripts.rua.center import center


class CenterTest(unittest.TestCase):
    def setUp(self):
        self.rgb = np.full((512, 1024, 3), 110, dtype=np.uint8)
        self.rgb[236:276, 236:276] = [32, 82, 156]
        self.rgb[236:276, 748:788] = [156, 82, 32]

    def test_follows_local_point_regardless_of_hue(self):
        image = Image.fromarray(self.rgb)
        self.assertEqual(center(image, 280, 450), {"x": 250, "y": 500})
        self.assertEqual(center(image, 700, 560), {"x": 750, "y": 500})

    def test_no_global_fallback_or_partial_parcel(self):
        image = Image.fromarray(self.rgb)
        for x in (0, 335, 500, 1000):
            self.assertIsNone(center(image, x, 500))

    def test_wider_acquisition_crop_still_needs_a_complete_isolated_parcel(self):
        image = Image.fromarray(self.rgb)
        self.assertIsNone(center(image, 350, 500))
        self.assertEqual(center(image, 350, 500, 160), {"x": 250, "y": 500})
        self.assertIsNone(center(image, 395, 500, 160))
        self.assertIsNone(center(image, 500, 500, 160))
        self.rgb[236:276, 436:476] = [156, 82, 32]
        self.assertIsNone(center(Image.fromarray(self.rgb), 350, 500, 160))

    def test_competing_regions_are_rejected(self):
        self.rgb[236:276, 290:330] = [156, 82, 32]
        self.assertIsNone(center(Image.fromarray(self.rgb), 250, 500))

    def test_color_can_veto_but_never_resolve_a_competing_region(self):
        image = Image.fromarray(self.rgb)
        self.assertEqual(center(image, 350, 500, 160, "blue"), {"x": 250, "y": 500})
        self.assertIsNone(center(image, 350, 500, 160, "red"))
        self.assertIsNone(center(image, 750, 500, 96, "blue"))
        self.rgb[236:276, 436:476] = [156, 82, 32]
        self.assertIsNone(center(Image.fromarray(self.rgb), 350, 500, 160, "blue"))


if __name__ == "__main__":
    unittest.main()
