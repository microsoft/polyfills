// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// Unstable Focusgroup V2 additions. Only `src/v2/index.js` reaches this
// module, so the default entrypoint stays V1-only.

import { BehaviorMap } from "../constants.js";

/**
 * V1 behavior tokens plus the unstable V2 behaviors. Spelled out rather than
 * spread from `BehaviorToken` so minifiers can inline the values.
 */
export const V2BehaviorToken = /** @type {const} */ ({
  TOOLBAR: "toolbar",
  TABLIST: "tablist",
  RADIOGROUP: "radiogroup",
  LISTBOX: "listbox",
  MENU: "menu",
  MENUBAR: "menubar",
  NONE: "none",
  FEED: "feed",
  GRID: "grid",
});

/**
 * A `focusgroup` behavior token, including the unstable V2 `feed` and `grid`.
 * @typedef {typeof V2BehaviorToken[keyof typeof V2BehaviorToken]} V2BehaviorToken
 */

/**
 * @typedef {import("../constants.js").Behavior & {itemControls?: boolean}} V2Behavior
 */

/**
 * V1 behaviors plus V2 behaviors. `itemControls` is a behavior default, not a
 * behavior token: `feed` and `grid` enable it unless `noitemcontrols` is set.
 * @type {Record<Exclude<V2BehaviorToken, "none">, V2Behavior>}
 */
export const V2BehaviorMap = {
  ...BehaviorMap,
  feed: {
    ownerRole: "feed",
    childRole: "article",
    wrap: false,
    axis: "block",
    itemControls: true,
  },
  grid: {
    ownerRole: "grid",
    childRole: "gridcell",
    wrap: false,
    axis: undefined,
    itemControls: true,
  },
};
