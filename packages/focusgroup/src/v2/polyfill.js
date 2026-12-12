// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { createPolyfill } from "../polyfill-runtime.js";
import { inferRole } from "../utils.js";
import { V2BehaviorMap, V2BehaviorToken } from "./constants.js";
import { FocusGroup } from "./focusgroup.js";
import { GridItemCollection } from "./grid-item-collection.js";
import { V2TreeWalkerItemCollection } from "./tree-walker-item-collection.js";
import {
  hasV2Tokens,
  parseV2Definition,
  shouldDeferToNativeV2,
} from "./utils.js";

/**
 * @import {V2FocusGroupDefinition} from "./utils.js"
 */

const runtime = createPolyfill({
  level: 2,
  parse: parseV2Definition,
  deferToNative: shouldDeferToNativeV2,
  // The stable entrypoint ignores the V2 behaviors and modifiers.
  upgrades: (element) => hasV2Tokens(parseV2Definition(element)),
  create: (element, definition, onNativeTakeover) => {
    /** @param {V2FocusGroupDefinition} next */
    const createItems = (next) =>
      next.behavior === V2BehaviorToken.GRID
        ? new GridItemCollection(element, next.manual)
        : new V2TreeWalkerItemCollection(element, next.itemcontrols);
    return new FocusGroup(element, createItems(definition), {
      definition,
      createItems,
      onNativeTakeover,
      decorateOwner: (el, behavior, valid) =>
        inferRole(
          el,
          behavior === V2BehaviorToken.GRID && valid === false
            ? null
            : behavior,
          "owner",
          V2BehaviorMap,
        ),
      decorateItem: (el, behavior) => {
        if (behavior !== V2BehaviorToken.GRID) {
          inferRole(el, behavior, "child", V2BehaviorMap);
        }
      },
    });
  },
});

/**
 * Polyfills the `focusgroup` HTML attribute for the given element and its
 * descendants, including the unstable Focusgroup V2 behaviors.
 *
 * Owners the stable entrypoint already polyfilled are taken over when they
 * use V2 features (`feed`, `grid`, `itemcontrols`, `noitemcontrols`).
 *
 * @experimental Focusgroup V2 is a proposal-stage explainer. This function's
 * behavior may change in a minor release without being considered a breaking
 * change.
 *
 * @param {HTMLElement} [root] - The polyfill target. Defaults to `<body>`.
 */
export function polyfill(root) {
  runtime.polyfill(root);
}

/**
 * Polyfills all potential focusgroups in `document.body`, observes DOM changes,
 * and polyfills any newly added focusgroups, including the unstable Focusgroup
 * V2 behaviors. Takes over the body observer from the stable entrypoint.
 *
 * @experimental Focusgroup V2 is a proposal-stage explainer. This function's
 * behavior may change in a minor release without being considered a breaking
 * change.
 */
export function polyfillBodyAndObserve() {
  runtime.polyfillBodyAndObserve();
}
