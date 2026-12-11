// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// `@microsoft/focusgroup-polyfill/unstable-v2`; see the module docs below.

/// <reference path="./global.ts" preserve="true" />

import { supportsFocusGroup as supports } from "../utils.js";

export { FocusGroup } from "./focusgroup.js";
export { polyfill, polyfillBodyAndObserve } from "./polyfill.js";

/**
 * Unstable Focusgroup V2 entrypoint: `@microsoft/focusgroup-polyfill/unstable-v2`.
 *
 * A superset of the stable entrypoint that also polyfills the proposal-stage
 * Focusgroup V2 features: the `feed` and `grid` behaviors and the
 * `itemcontrols` / `noitemcontrols` modifiers. Import only this entrypoint to
 * use V1 and V2 together; components that import the stable entrypoint on the
 * same page coexist with it.
 *
 * Everything exported here is unstable: its API, supported tokens, DOM/ARIA
 * behavior and defaults may change or be removed in a minor release without
 * being considered a breaking change.
 *
 * @module
 * @experimental
 */

/**
 * Whether the browser natively supports the `focusgroup` attribute, a specific
 * behavior, or a V2 modifier such as `itemcontrols`.
 *
 * Unstable V2 definitions are polyfilled even when this reports support,
 * unless `globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__` is truthy.
 *
 * @experimental Part of the unstable Focusgroup V2 entrypoint.
 *
 * @type {(behavior?: import("./constants.js").V2BehaviorToken | "itemcontrols" | "noitemcontrols" | null) => boolean}
 */
export const supportsFocusGroup = /** @type {*} */ (supports);

/**
 * The item collection contract, including the V2 `itemForNode` and
 * `controls` hooks.
 *
 * Experimental: part of the unstable Focusgroup V2 entrypoint and may change
 * in a minor release.
 *
 * @experimental
 * @typedef {import("./types.js").FocusGroupItemCollection} FocusGroupItemCollection
 */
/**
 * A focusgroup item.
 *
 * Experimental: part of the unstable Focusgroup V2 entrypoint and may change
 * in a minor release.
 *
 * @experimental
 * @typedef {import("../focusgroup-items.js").FocusGroupItem} FocusGroupItem
 */
/**
 * Nested item controls and their association with owned items.
 *
 * Experimental: part of the unstable Focusgroup V2 entrypoint and may change
 * in a minor release.
 *
 * @experimental
 * @typedef {import("./types.js").FocusGroupItemControls} FocusGroupItemControls
 */
/**
 * Options accepted by `new FocusGroup(owner, items, options)`.
 *
 * Experimental: part of the unstable Focusgroup V2 entrypoint and may change
 * in a minor release.
 *
 * @experimental
 * @typedef {import("./types.js").FocusGroupOptions} FocusGroupOptions
 */
/**
 * Payload accepted by `FocusGroup#update()`.
 *
 * Experimental: part of the unstable Focusgroup V2 entrypoint and may change
 * in a minor release.
 *
 * @experimental
 * @typedef {import("./types.js").FocusGroupUpdateInfo} FocusGroupUpdateInfo
 */
/**
 * A parsed `focusgroup` attribute, including V2 behaviors and modifiers.
 *
 * Experimental: part of the unstable Focusgroup V2 entrypoint and may change
 * in a minor release.
 *
 * @experimental
 * @typedef {import("./utils.js").V2FocusGroupDefinition} FocusGroupDefinition
 */
/**
 * A `focusgroup` behavior token, including the V2 `feed` and `grid`.
 *
 * Experimental: part of the unstable Focusgroup V2 entrypoint and may change
 * in a minor release.
 *
 * @experimental
 * @typedef {import("./constants.js").V2BehaviorToken} BehaviorToken
 */
