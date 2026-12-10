/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Video pop-out: Firefox's picture-in-picture, reachable from the TwoToned
 * menu, the search box and a shortcut, with its options in TwoToned Settings.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PictureInPicture:
    "moz-src:///toolkit/components/pictureinpicture/PictureInPicture.sys.mjs",
});

// Firefox's own prefs, shown in Settings › Video pop-out.
export const POPOUT_PREFS = {
  button: "media.videocontrols.picture-in-picture.video-toggle.enabled", // button on videos
  onSwitch: "media.videocontrols.picture-in-picture.enable-when-switching-tabs.enabled",
  urlbar: "media.videocontrols.picture-in-picture.urlbar-button.enabled",
  subtitles: "media.videocontrols.picture-in-picture.display-text-tracks.enabled",
};

export const TwoTonedPopOut = {
  /** Whether the selected tab has a video playing in a pop-out. */
  isPoppedOut(win) {
    return !!win.gBrowser.selectedTab.pictureinpicture;
  },

  /**
   * Whether the selected tab seems to have a video to pop out: one Firefox
   * counts (at least 45 seconds long, with sound, on screen), or any media
   * playing with sound, since Firefox doesn't count every kind of video.
   */
  hasVideo(win) {
    if (win.gBrowser.selectedTab.soundPlaying) {
      return true;
    }
    try {
      let { totalPipCount } = lazy.PictureInPicture.getEligiblePipVideoCount(
        win.gBrowser.selectedBrowser
      );
      return totalPipCount > 0;
    } catch {
      return false;
    }
  },

  /**
   * Pops the page's video out, or back in. Picks the frame with the video
   * (embedded players are in frames), then Firefox picks the video: the one
   * playing, or else the longest.
   */
  toggle(win) {
    let browser = win.gBrowser.selectedBrowser;
    let target = null;
    try {
      for (let { windowGlobal, pipCount } of lazy.PictureInPicture.windowGlobalPipCountGenerator(
        browser
      )) {
        if (pipCount > 0) {
          target = windowGlobal;
          break;
        }
      }
    } catch {}
    target ??= browser.browsingContext?.currentWindowGlobal;
    if (!target) {
      return false;
    }
    try {
      target.getActor("PictureInPictureLauncher").sendAsyncMessage("PictureInPicture:KeyToggle");
      return true;
    } catch {
      return false;
    }
  },
};
