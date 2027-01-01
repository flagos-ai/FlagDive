"""Optional local centering for a saturated parcel against a gray belt."""
import json
import sys

import numpy as np
from PIL import Image


def center(image, x, y, radius=96):
    # No task color, class lookup, simulation state or global search.
    width, height = image.size
    u, v = round(x * width / 1000), round(y * height / 1000)
    crop = np.asarray(image.crop((u-radius, v-radius, u+radius, v+radius)))
    rows, cols = np.nonzero(np.ptp(crop, axis=2) > 45)
    if len(rows) < 400:
        return None
    for axis in (rows, cols):
        if axis.min() == 0 or axis.max() == 2*radius-1 or not 26 <= np.ptp(axis) <= 50:
            return None
    return dict(x=round((u-radius+cols.mean()+.5)*1000/width),
                y=round((v-radius+rows.mean()+.5)*1000/height))


if __name__ == "__main__":
    with Image.open(sys.stdin.buffer) as rgb:
        print(json.dumps(center(rgb, *map(int, sys.argv[1:]))))
