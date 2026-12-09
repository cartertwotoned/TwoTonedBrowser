/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The parent side of TwoTonedDarkChild. It only sends settings to pages
 * (TwoTonedDark._refreshPages) and takes nothing from them.
 */
export class TwoTonedDarkParent extends JSWindowActorParent {}
