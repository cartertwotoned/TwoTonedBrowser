"""Makes the macOS app icon as an Icon Composer document (AppIcon.icon).

Usage: python3 design_mac_icon.py <logo.png> <out_dir>

The icon is layers on a background, the way macOS 26 icons are built: the
two-tone ring and the TwoToned logo, each on a transparent 1024 x 1024 layer,
over a dark background in dark mode and a light one in light mode. macOS adds
the shape, glass, shadow and the tinted and clear looks itself.

The result can be opened and adjusted in Icon Composer (in Xcode). Older macOS
versions and Windows use the flat icons from design_icon.py instead.
"""
import json
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageDraw

from design_icon import BLUE, PURPLE, S, SIZE, sweep_gradient

RING_R = 0.355  # ring radius, as a share of the canvas
RING_W = 0.042
GAP = 0.034
LOGO_W = 0.70  # logo width, as a share of the ring's diameter


def color(rgb, alpha=1.0):
    return "srgb:" + ",".join(f"{c / 255:.5f}" for c in rgb) + f",{alpha:.5f}"


def gradient(top, bottom):
    return {
        "linear-gradient": [color(top), color(bottom)],
        "orientation": {"start": {"x": 0.5, "y": 0}, "stop": {"x": 0.5, "y": 0.7}},
    }


def ring_layer():
    cx = cy = SIZE // 2
    r = int(SIZE * RING_R)
    mask = Image.new("L", (SIZE, SIZE), 0)
    d = ImageDraw.Draw(mask)
    d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=255, width=int(SIZE * RING_W))
    gap = int(SIZE * GAP)
    d.rectangle((cx - gap // 2, 0, cx + gap // 2, SIZE), fill=0)
    ring = sweep_gradient(SIZE, BLUE, PURPLE).convert("RGBA")
    ring.putalpha(mask)
    return ring.resize((1024, 1024), Image.LANCZOS)


def logo_layer(logo):
    glyphs = logo.crop(logo.getbbox())
    w = int(SIZE * RING_R * 2 * LOGO_W)
    h = round(glyphs.height * w / glyphs.width)
    glyphs = glyphs.resize((w, h), Image.LANCZOS)
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    canvas.alpha_composite(glyphs, ((SIZE - w) // 2, (SIZE - h) // 2))
    return canvas.resize((1024, 1024), Image.LANCZOS)


def main():
    logo_path, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    doc = out_dir / "AppIcon.icon"
    if doc.exists():
        shutil.rmtree(doc)
    (doc / "Assets").mkdir(parents=True)
    logo = Image.open(logo_path).convert("RGBA")
    ring_layer().save(doc / "Assets" / "ring.png", optimize=True)
    logo_layer(logo).save(doc / "Assets" / "logo.png", optimize=True)

    icon = {
        "fill-specializations": [
            {"value": gradient((250, 251, 253), (219, 223, 232))},
            {"appearance": "dark", "value": gradient((34, 38, 51), (12, 13, 19))},
        ],
        "groups": [
            {
                "layers": [
                    {"image-name": "logo.png", "name": "logo", "glass": True},
                    {"image-name": "ring.png", "name": "ring", "glass": True},
                ],
                "shadow": {"kind": "neutral", "opacity": 0.5},
                "translucency": {"enabled": True, "value": 0.15},
                "specular": True,
            }
        ],
        "supported-platforms": {"squares": ["macOS"]},
    }
    (doc / "icon.json").write_text(json.dumps(icon, indent=2) + "\n")


if __name__ == "__main__":
    main()
