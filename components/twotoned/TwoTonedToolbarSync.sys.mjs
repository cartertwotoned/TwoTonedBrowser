/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Syncs the toolbar layout (Customize Toolbar) between TwoToned browsers.
 *
 * Firefox stopped syncing its layout pref (browser.uiCustomization.state)
 * because it names extension buttons, and devices have different
 * extensions. So TwoToned keeps its own copy in twotoned.toolbar.layout, a
 * synced pref, without extension buttons: they stay wherever each device
 * has them.
 *
 * Only the toolbars and the overflow menu sync. The tab strip itself never
 * moves (vertical and horizontal tabs place it differently), and a layout is
 * only used by a device in the same tab mode, since the two modes keep
 * separate layouts.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  CustomizableUI: "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
});

const PREF = "twotoned.toolbar.layout";
const VERTICAL_TABS_PREF = "sidebar.verticalTabs";
// CustomizableUI's AREA_NAVBAR, AREA_TABSTRIP, AREA_BOOKMARKS and
// AREA_FIXED_OVERFLOW_PANEL.
const AREAS = ["nav-bar", "TabsToolbar", "PersonalToolbar", "widget-overflow-fixed-list"];
// Never moved: the tabs themselves.
const FIXED = ["tabbrowser-tabs"];
const ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;

/** A spring, spacer or separator, whose ids differ on every device. */
function specialType(id) {
  return lazy.CustomizableUI.isSpecialWidget(id) ? (id.match(/spring|spacer|separator/)?.[0] ?? null) : null;
}

function skipped(id) {
  return FIXED.includes(id) || lazy.CustomizableUI.isWebExtensionWidget(id);
}

export const TwoTonedToolbarSync = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    Services.obs.addObserver(this, "browser-delayed-startup-finished");
  },

  observe(subject, topic) {
    if (topic != "browser-delayed-startup-finished" || this._ready) {
      return;
    }
    // The first window has restored the toolbars.
    this._ready = true;
    Services.obs.removeObserver(this, "browser-delayed-startup-finished");
    if (Services.prefs.getStringPref(PREF, "")) {
      // One may have arrived while TwoToned was closed.
      this._apply();
    } else {
      this._write();
    }
    lazy.CustomizableUI.addListener(this);
    Services.prefs.addObserver(PREF, () => this._onPrefChanged());
  },

  // CustomizableUI listener: the layout changed here.
  onWidgetAdded() {
    this._scheduleWrite();
  },
  onWidgetRemoved() {
    this._scheduleWrite();
  },
  onWidgetMoved() {
    this._scheduleWrite();
  },
  onAreaReset() {
    this._scheduleWrite();
  },
  onCustomizeEnd() {
    this._scheduleWrite();
  },

  _vertical() {
    return Services.prefs.getBoolPref(VERTICAL_TABS_PREF, false);
  },

  /** This device's layout: { vertical, areas: { area: [ids] } }. */
  _layout() {
    let areas = {};
    for (let area of AREAS) {
      try {
        areas[area] = lazy.CustomizableUI.getWidgetIdsInArea(area)
          .filter(id => !skipped(id))
          .map(id => specialType(id) ?? id);
      } catch {
        // Area not restored: leave it out.
      }
    }
    return { vertical: this._vertical(), areas };
  },

  _scheduleWrite() {
    if (this._applying || this._writePending) {
      return;
    }
    this._writePending = true;
    Services.tm.dispatchToMainThread(() => {
      this._writePending = false;
      if (!this._applying) {
        this._write();
      }
    });
  },

  _write() {
    let value = JSON.stringify(this._layout());
    if (Services.prefs.getStringPref(PREF, "") != value) {
      this._writing = true;
      try {
        Services.prefs.setStringPref(PREF, value);
      } finally {
        this._writing = false;
      }
    }
  },

  _onPrefChanged() {
    if (!this._writing) {
      this._apply();
    }
  },

  _read() {
    try {
      let layout = JSON.parse(Services.prefs.getStringPref(PREF, "") || "null");
      if (layout && typeof layout.areas == "object" && typeof layout.vertical == "boolean") {
        return layout;
      }
    } catch {}
    return null;
  },

  /** Whether this device has the widget (built in, or a TwoToned one). */
  _exists(id) {
    if (specialType(id)) {
      return true;
    }
    let widget = lazy.CustomizableUI.getWidget(id);
    if (!widget) {
      return false;
    }
    if (widget.provider == lazy.CustomizableUI.PROVIDER_API) {
      return true;
    }
    let win = Services.wm.getMostRecentWindow("navigator:browser");
    return !!(win?.document.getElementById(id) || [...(win?.gNavToolbox.palette.children ?? [])].some(node => node.id == id));
  },

  /** Arranges the toolbars to match the synced layout. */
  _apply() {
    let layout = this._read();
    let win = Services.wm.getMostRecentWindow("navigator:browser");
    if (!layout || layout.vertical != this._vertical() || !win) {
      return;
    }
    if (win.gCustomizeMode?._customizing) {
      // Not while the toolbar is being customized; that ends with a write.
      return;
    }
    let current = this._layout();
    this._applying = true;
    try {
      for (let area of AREAS) {
        let wanted = layout.areas[area];
        if (!Array.isArray(wanted) || !current.areas[area]) {
          continue;
        }
        wanted = wanted.filter(id => typeof id == "string" && ID_PATTERN.test(id) && !skipped(id) && this._exists(id));
        if (JSON.stringify(wanted) == JSON.stringify(current.areas[area])) {
          continue;
        }
        // Clear the area (springs and spacers are made fresh), then place in order.
        for (let id of lazy.CustomizableUI.getWidgetIdsInArea(area)) {
          if (!skipped(id) && (specialType(id) || !wanted.includes(id)) && lazy.CustomizableUI.isWidgetRemovable(id)) {
            lazy.CustomizableUI.removeWidgetFromArea(id);
          }
        }
        let position = 0;
        for (let id of wanted) {
          // Extension buttons and the tabs keep their places among the others.
          let placed = lazy.CustomizableUI.getWidgetIdsInArea(area);
          while (position < placed.length && skipped(placed[position])) {
            position++;
          }
          lazy.CustomizableUI.addWidgetToArea(id, area, position);
          position++;
        }
      }
    } catch (e) {
      console.error("TwoToned: couldn't apply the synced toolbar layout", e);
    } finally {
      this._applying = false;
    }
  },
};
