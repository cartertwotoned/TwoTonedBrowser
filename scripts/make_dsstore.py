"""Writes branding/twotoned/dsstore: the Finder layout of the Mac disk image.

It sets the window size, the background picture, and where TwoToned.app and
the Applications shortcut sit, matching branding/twotoned/background.png.
Run on a Mac, with the ds_store and mac_alias packages installed:

    python3 scripts/make_dsstore.py
"""
import shutil
import subprocess
import tempfile
from pathlib import Path

from ds_store import DSStore
from mac_alias import Alias

REPO = Path(__file__).resolve().parent.parent
BRANDING = REPO / "branding" / "twotoned"
VOLUME = "TwoToned"  # must match the disk image's volume name (MOZ_APP_DISPLAYNAME)
APP = "TwoToned.app"
WINDOW = (720, 440)  # background.png is 1440x880 at 2x
APP_POS = (209, 185)
APPS_POS = (518, 185)
ICON_SIZE = 128


def main():
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        image = tmp / "layout.dmg"
        subprocess.run(
            ["hdiutil", "create", "-size", "20m", "-fs", "HFS+", "-volname", VOLUME, str(image)],
            check=True, stdout=subprocess.DEVNULL,
        )
        mount = Path("/Volumes") / VOLUME
        if mount.exists():
            raise SystemExit(f"{mount} is already mounted; eject it first")
        subprocess.run(["hdiutil", "attach", "-nobrowse", str(image)], check=True, stdout=subprocess.DEVNULL)
        try:
            (mount / ".background").mkdir()
            shutil.copy(BRANDING / "background.png", mount / ".background" / "background.png")
            (mount / APP).mkdir()
            (mount / " ").symlink_to("/Applications")
            background = Alias.for_file(str(mount / ".background" / "background.png"))

            with DSStore.open(str(mount / ".DS_Store"), "w+") as store:
                store["."]["bwsp"] = {
                    "ShowStatusBar": False,
                    "ShowToolbar": False,
                    "ShowTabView": False,
                    "ShowPathbar": False,
                    "ShowSidebar": False,
                    "ContainerShowSidebar": False,
                    "WindowBounds": f"{{{{200, 120}}, {{{WINDOW[0]}, {WINDOW[1]}}}}}",
                }
                store["."]["icvp"] = {
                    "viewOptionsVersion": 1,
                    "backgroundType": 2,
                    "backgroundImageAlias": background.to_bytes(),
                    "backgroundColorRed": 0.06,
                    "backgroundColorGreen": 0.07,
                    "backgroundColorBlue": 0.09,
                    "iconSize": float(ICON_SIZE),
                    "textSize": 13.0,
                    "labelOnBottom": True,
                    "showIconPreview": True,
                    "showItemInfo": False,
                    "arrangeBy": "none",
                    "gridSpacing": 100.0,
                    "gridOffsetX": 0.0,
                    "gridOffsetY": 0.0,
                }
                store["."]["vSrn"] = ("long", 1)
                store[APP]["Iloc"] = APP_POS
                store[" "]["Iloc"] = APPS_POS
            shutil.copy(mount / ".DS_Store", BRANDING / "dsstore")
        finally:
            subprocess.run(["hdiutil", "detach", str(mount)], check=True, stdout=subprocess.DEVNULL)
    print(f"Wrote {BRANDING / 'dsstore'}")


if __name__ == "__main__":
    main()
