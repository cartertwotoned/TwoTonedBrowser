"""Draws the TwoToned Browser icon from the TwoToned Studios logo.

Usage: python3 design_icon.py <logo.png> <out_dir>

Writes icon-1024.png (macOS-style, with margin) and icon-full-1024.png
(full bleed, for Windows and in-app use), and icon-small-1024.png
(no ring, used for 16-32 px sizes where the ring turns to mush).
"""
import math
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

BLUE = (31, 176, 230)
PURPLE = (139, 79, 201)
BG_TOP = (30, 33, 44)
BG_BOTTOM = (14, 15, 21)
S = 4  # supersampling factor
SIZE = 1024 * S


def lerp(a, b, t):
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def vertical_gradient(size, top, bottom):
    grad = Image.new("RGB", (1, size))
    for y in range(size):
        grad.putpixel((0, y), lerp(top, bottom, y / (size - 1)))
    return grad.resize((size, size))


def sweep_gradient(size, c1, c2):
    """Left half blue, right half purple, blending across top and bottom."""
    small = 256
    img = Image.new("RGB", (small, small))
    px = img.load()
    for y in range(small):
        for x in range(small):
            dx, dy = x - small / 2 + 0.5, y - small / 2 + 0.5
            # 0 at the left, 1 at the right, smooth across the middle
            t = (math.atan2(dy, -dx) % (2 * math.pi)) / (2 * math.pi)
            t = 1 - abs(1 - 2 * t)  # 0 left, 1 right
            t = max(0.0, min(1.0, (t - 0.35) / 0.3))
            px[x, y] = lerp(c1, c2, t)
    return img.resize((size, size), Image.BICUBIC)


def rounded_mask(size, inset, radius):
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (inset, inset, size - inset - 1, size - inset - 1), radius=radius, fill=255
    )
    return mask


def draw_icon(logo, full_bleed, ring=True):
    inset = 0 if full_bleed else 100 * S
    radius = (230 if full_bleed else 185) * S
    tile = SIZE - 2 * inset

    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    mask = rounded_mask(SIZE, inset, radius)

    # Soft drop shadow (macOS style only)
    if not full_bleed:
        shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        smask = mask.filter(ImageFilter.GaussianBlur(14 * S))
        shadow.putalpha(smask.point(lambda v: v * 0.45))
        canvas.alpha_composite(shadow, (0, 10 * S))

    bg = vertical_gradient(SIZE, BG_TOP, BG_BOTTOM).convert("RGBA")
    bg.putalpha(mask)
    canvas.alpha_composite(bg)

    cx = cy = SIZE // 2
    # Orbit ring: two-toned, like the logo, suggesting a globe
    ring_r = int(tile * 0.385)
    ring_w = int(tile * 0.045)
    ring_mask = Image.new("L", (SIZE, SIZE), 0)
    d = ImageDraw.Draw(ring_mask)
    d.ellipse((cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r), outline=255, width=ring_w)
    # Gaps at top and bottom echo the split between the two letters
    gap = int(tile * 0.035)
    d.rectangle((cx - gap // 2, 0, cx + gap // 2, SIZE), fill=0)
    if ring:
        ring_img = sweep_gradient(SIZE, BLUE, PURPLE).convert("RGBA")
        ring_img.putalpha(ring_mask)
        canvas.alpha_composite(ring_img)

    # Logo, scaled to sit inside the ring
    bbox = logo.getbbox()
    glyphs = logo.crop(bbox)
    target_w = int(ring_r * 2 * (0.70 if ring else 1.02))
    target_h = round(glyphs.height * target_w / glyphs.width)
    glyphs = glyphs.resize((target_w, target_h), Image.LANCZOS)
    canvas.alpha_composite(glyphs, (cx - target_w // 2, cy - target_h // 2))

    # Keep everything inside the tile
    clip = ImageChops.multiply(canvas.getchannel("A"), Image.new("L", (SIZE, SIZE), 255))
    canvas.putalpha(clip)
    return canvas.resize((1024, 1024), Image.LANCZOS)


def main():
    logo_path, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    out_dir.mkdir(parents=True, exist_ok=True)
    logo = Image.open(logo_path).convert("RGBA")
    if logo.width != SIZE:
        logo = logo.resize((SIZE, round(logo.height * SIZE / logo.width)), Image.LANCZOS)
    draw_icon(logo, full_bleed=False).save(out_dir / "icon-1024.png", optimize=True)
    draw_icon(logo, full_bleed=True).save(out_dir / "icon-full-1024.png", optimize=True)
    draw_icon(logo, full_bleed=True, ring=False).save(out_dir / "icon-small-1024.png", optimize=True)


if __name__ == "__main__":
    main()
