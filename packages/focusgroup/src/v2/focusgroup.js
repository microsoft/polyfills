// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import {
  FocusGroup as CoreFocusGroup,
  extendFocusGroup,
} from "../focusgroup.js";
import { V2BehaviorToken } from "./constants.js";
import { createItemControlsController } from "./item-controls-controller.js";
import { shouldDeferToNativeV2 } from "./utils.js";

/**
 * @import {
 *   FocusGroupItemCollection,
 *   FocusGroupOptions,
 *   FocusGroupUpdateInfo,
 * } from "./types.js"
 */

/**
 * `FocusGroup` with the unstable Focusgroup V2 behaviors: `feed`, `grid`, and
 * the `itemcontrols` / `noitemcontrols` modifiers. Instances are also
 * instances of the stable `FocusGroup`.
 *
 * V2 definitions are polyfilled even when the browser reports native support,
 * unless `globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__` is truthy.
 *
 * @experimental Focusgroup V2 is a proposal-stage explainer. This class, its
 * options, and its behavior may change or be removed in a minor release
 * without being considered a breaking change.
 */
export class FocusGroup extends CoreFocusGroup {
  /**
   * @param {HTMLElement!} owner - The focus group owner element.
   * @param {FocusGroupItemCollection} items - The items collection providing
   *     item discovery and queries.
   * @param {FocusGroupOptions} [options]
   */
  // Declares the V2 parameter types, defaulting `options` like the stable
  // constructor.
  constructor(owner, items, options = {}) {
    super(owner, items, options);
  }

  /**
   * Reconciles decoration state in response to relevant changes. See the
   * stable `FocusGroup#update()`.
   *
   * @param {FocusGroupUpdateInfo} [info]
   */
  update(info) {
    super.update(info);
  }
}

extendFocusGroup(FocusGroup, {
  deferToNative: shouldDeferToNativeV2,
  modifiersChanged: (previous, next) =>
    previous.itemcontrols !== next.itemcontrols ||
    previous.noitemcontrols !== next.noitemcontrols,
  topologyChanged: (previous, next) =>
    (previous.behavior === V2BehaviorToken.GRID &&
      next.behavior === V2BehaviorToken.GRID &&
      previous.manual !== next.manual) ||
    previous.itemcontrols !== next.itemcontrols,
  controller: createItemControlsController,
});
