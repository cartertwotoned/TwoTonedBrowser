"""Builds browser/branding/twotoned from Firefox's "unofficial" branding.

Every image is redrawn from the TwoToned icon, and the brand names are set.
The result is committed to the repo (branding/twotoned), so builds only copy it.
Run this on a Mac when the icon changes or a Firefox update changes the files:

    python3 scripts/make_branding.py <firefox-source-dir>
"""
import base64
import io
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

REPO = Path(__file__).resolve().parent.parent
SRC_ART = REPO / "branding" / "source"
OUT = REPO / "branding" / "twotoned"

DISPLAY_NAME = "TwoToned"  # app bundle / executable display name
FULL_NAME = "TwoToned Browser"
VENDOR = "TwoToned Studios"
BUNDLE_ID = "browser"  # becomes com.twotoned.browser with --with-distribution-id

BLUE = (31, 176, 230)
PURPLE = (139, 79, 201)
DARK_TOP = (30, 33, 44)
DARK_BOTTOM = (14, 15, 21)

ICON_MAC = Image.open(SRC_ART / "icon-1024.png").convert("RGBA")
ICON_FULL = Image.open(SRC_ART / "icon-full-1024.png").convert("RGBA")
ICON_SMALL = Image.open(SRC_ART / "icon-small-1024.png").convert("RGBA")


def icon(size, mac=False):
    master = ICON_SMALL if size <= 32 else (ICON_MAC if mac else ICON_FULL)
    return master.resize((size, size), Image.LANCZOS)


def gradient(w, h, top=DARK_TOP, bottom=DARK_BOTTOM):
    col = Image.new("RGB", (1, h))
    for y in range(h):
        t = y / max(1, h - 1)
        col.putpixel((0, y), tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)))
    return col.resize((w, h)).convert("RGBA")


def glow(canvas, center, radius, color, strength):
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x, y = center
    d.ellipse((x - radius, y - radius, x + radius, y + radius), fill=color + (strength,))
    canvas.alpha_composite(layer.filter(ImageFilter.GaussianBlur(radius * 0.6)))


def banner(w, h):
    """Dark tile with the icon centred, for installer images and wide tiles."""
    img = gradient(w, h)
    side = int(min(w, h) * (0.62 if w >= h else 0.5))
    ic = icon(side)
    img.alpha_composite(ic, ((w - side) // 2, (h - side) // 2))
    return img


def dmg_background(w, h):
    """Mac disk image window: app on the left, Applications on the right."""
    img = gradient(w, h, (24, 26, 36), (12, 13, 18))
    glow(img, (int(w * 0.29), int(h * 0.41)), int(h * 0.28), BLUE, 70)
    glow(img, (int(w * 0.72), int(h * 0.41)), int(h * 0.28), PURPLE, 70)
    d = ImageDraw.Draw(img)
    y = int(h * 0.44)
    x0, x1 = int(w * 0.41), int(w * 0.515)
    lw = max(2, h // 110)
    d.line((x0, y, x1, y), fill=(240, 240, 250, 230), width=lw)
    head = int(h * 0.03)
    d.line((x1 - head, y - head, x1, y), fill=(240, 240, 250, 230), width=lw)
    d.line((x1 - head, y + head, x1, y), fill=(240, 240, 250, 230), width=lw)
    return img


def redraw_raster(path):
    im = Image.open(path)
    w, h = im.size
    name = path.name
    if name == "background.png":
        new = dmg_background(w, h)
    elif w == h:
        new = icon(w)
    else:
        new = banner(w, h)
    if path.suffix == ".bmp" or im.mode == "RGB":
        flat = Image.new("RGB", new.size, DARK_BOTTOM)
        flat.paste(new, mask=new.getchannel("A"))
        new = flat
    fmt = {".bmp": "BMP", ".jpg": "JPEG", ".png": "PNG"}[path.suffix]
    options = {"quality": 92} if fmt == "JPEG" else {}
    if name == "background.png":
        options["dpi"] = (144, 144)  # Retina: Finder shows it at half its pixel size
    new.save(path, fmt, **options)


def write_ico(path):
    sizes = [16, 24, 32, 48, 64, 128, 256]
    imgs = [icon(s) for s in sizes]
    imgs[-1].save(path, format="ICO", sizes=[(s, s) for s in sizes], append_images=imgs[:-1])


def write_icns(path):
    with tempfile.TemporaryDirectory() as tmp:
        iconset = Path(tmp) / "icon.iconset"
        iconset.mkdir()
        for s in [16, 32, 128, 256, 512]:
            icon(s, mac=True).save(iconset / f"icon_{s}x{s}.png")
            icon(s * 2, mac=True).save(iconset / f"icon_{s}x{s}@2x.png")
        subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(path)], check=True)


def write_assets_car(path):
    """macOS 26+ prefers the compiled asset catalog over the .icns file."""
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        appiconset = tmp / "Assets.xcassets" / "AppIcon.appiconset"
        appiconset.mkdir(parents=True)
        (tmp / "Assets.xcassets" / "Contents.json").write_text('{"info":{"version":1,"author":"xcode"}}')
        images = []
        for s in [16, 32, 128, 256, 512]:
            for scale in (1, 2):
                fname = f"icon_{s}x{s}@{scale}x.png"
                icon(s * scale, mac=True).save(appiconset / fname)
                images.append(
                    f'{{"idiom":"mac","size":"{s}x{s}","scale":"{scale}x","filename":"{fname}"}}'
                )
        (appiconset / "Contents.json").write_text(
            '{"images":[' + ",".join(images) + '],"info":{"version":1,"author":"xcode"}}'
        )
        out = tmp / "out"
        out.mkdir()
        subprocess.run(
            [
                "xcrun", "actool", "--compile", str(out), "--platform", "macosx",
                "--minimum-deployment-target", "10.15", "--app-icon", "AppIcon",
                "--output-partial-info-plist", str(tmp / "partial.plist"),
                str(tmp / "Assets.xcassets"),
            ],
            check=True, stdout=subprocess.DEVNULL,
        )
        shutil.copy(out / "Assets.car", path)


def png_svg(size):
    buf = io.BytesIO()
    icon(size).save(buf, "PNG")
    data = base64.b64encode(buf.getvalue()).decode()
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
        f'width="{size}" height="{size}" viewBox="0 0 {size} {size}">'
        f'<image width="{size}" height="{size}" href="data:image/png;base64,{data}"/></svg>\n'
    )


def wordmark_svg(fill):
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 372 99" '
        f'fill="{fill}">\n'
        '  <text x="0" y="76" font-family="system-ui, -apple-system, \'Segoe UI\', sans-serif" '
        'font-size="72" font-weight="700" letter-spacing="-1">'
        '<tspan fill="#1FB0E6">Two</tspan><tspan fill="#8B4FC9">Toned</tspan></text>\n'
        "</svg>\n"
    )


GITHUB = "https://github.com/cartertwotoned/TwoTonedBrowser"


def write_branding_nsi(path):
    """Names and links the Windows installer shows. BrandFullName is also the
    install folder (Program Files\\TwoToned Browser) and the shortcut name."""
    latest = f"{GITHUB}/releases/latest"
    values = {
        "BrandFullNameInternal": FULL_NAME,
        "BrandFullName": FULL_NAME,
        "CompanyName": VENDOR,
        "URLInfoAbout": GITHUB,
        "HelpLink": f"{GITHUB}/issues",
        "URLStubDownloadX86": latest,
        "URLStubDownloadAMD64": latest,
        "URLStubDownloadAArch64": latest,
        "URLManualDownload": latest,
        "URLSystemRequirements": GITHUB,
    }
    lines = []
    for line in path.read_text().splitlines():
        parts = line.split(None, 2)
        if len(parts) == 3 and parts[0] == "!define" and parts[1] in values:
            line = f'!define {parts[1]} "{values.pop(parts[1])}"'
        lines.append(line)
    if values:
        raise SystemExit(f"branding.nsi is missing: {', '.join(values)}")
    path.write_text("\n".join(lines) + "\n")


def main():
    upstream = Path(sys.argv[1]) / "browser" / "branding" / "unofficial"
    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(upstream, OUT)

    for p in sorted(OUT.rglob("*")):
        if p.suffix in (".png", ".bmp", ".jpg"):
            redraw_raster(p)
    for name in ["firefox.ico", "firefox64.ico", "document.ico", "document_pdf.ico", "pbmode.ico"]:
        write_ico(OUT / name)
    for name in ["firefox.icns", "disk.icns", "document.icns"]:
        write_icns(OUT / name)
    write_assets_car(OUT / "Assets.car")

    content = OUT / "content"
    (content / "about-logo.svg").write_text(png_svg(512))
    (content / "about-wordmark.svg").write_text(wordmark_svg("context-fill"))
    (content / "firefox-wordmark.svg").write_text(wordmark_svg("context-fill light-dark(#14161c, #fbfbfe)"))
    css = (content / "aboutDialog.css").read_text()
    (content / "aboutDialog.css").write_text(
        css.replace("#130829", "#14161c").replace("hsla(235, 43%, 10%, 0.5)", "hsla(230, 18%, 8%, 0.6)")
    )

    (OUT / "configure.sh").write_text(
        "# This Source Code Form is subject to the terms of the Mozilla Public\n"
        "# License, v. 2.0. If a copy of the MPL was not distributed with this\n"
        "# file, You can obtain one at http://mozilla.org/MPL/2.0/.\n\n"
        f"MOZ_APP_DISPLAYNAME={DISPLAY_NAME}\nMOZ_MACBUNDLE_ID={BUNDLE_ID}\n"
    )
    write_branding_nsi(OUT / "branding.nsi")
    ftl = OUT / "locales" / "en-US" / "brand.ftl"
    text = ftl.read_text()
    for key, value in [
        ("-brand-shorter-name", DISPLAY_NAME),
        ("-brand-short-name", DISPLAY_NAME),
        ("-brand-shortcut-name", FULL_NAME),
        ("-brand-full-name", FULL_NAME),
        ("-brand-product-name", DISPLAY_NAME),
        ("-vendor-short-name", VENDOR),
    ]:
        lines = text.splitlines()
        text = "\n".join(f"{key} = {value}" if l.startswith(key + " ") else l for l in lines) + "\n"
    ftl.write_text(text)
    props = OUT / "locales" / "en-US" / "brand.properties"
    props.write_text(
        "\n".join(
            l for l in props.read_text().splitlines() if not l.startswith("brand")
        )
        + f"\nbrandShorterName={DISPLAY_NAME}\nbrandShortName={DISPLAY_NAME}\nbrandFullName={FULL_NAME}\n"
    )

    # Branding prefs: drop Nightly's update URLs; privacy prefs are appended at build time.
    (OUT / "pref" / "firefox-branding.js").write_text(
        "/* This Source Code Form is subject to the terms of the Mozilla Public\n"
        " * License, v. 2.0. If a copy of the MPL was not distributed with this\n"
        " * file, You can obtain one at http://mozilla.org/MPL/2.0/. */\n\n"
        "// TwoToned Browser branding prefs. scripts/prepare.sh appends settings/*.js here.\n"
        'pref("startup.homepage_override_url", "");\n'
        'pref("startup.homepage_welcome_url", "");\n'
        'pref("startup.homepage_welcome_url.additional", "");\n'
        'pref("app.update.url.manual", "https://github.com/cartertwotoned/TwoTonedBrowser/releases");\n'
        'pref("app.update.url.details", "https://github.com/cartertwotoned/TwoTonedBrowser/releases");\n'
        'pref("devtools.selfxss.count", 5);\n'
    )
    # Ship settings/policies.json (prepare.sh copies it into distribution/).
    with open(OUT / "moz.build", "a") as f:
        f.write('\n# TwoToned: enterprise policies (telemetry off, HTTPS-only, uBlock Origin)\n')
        f.write('FINAL_TARGET_FILES[".."].distribution += ["distribution/policies.json"]\n')
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
