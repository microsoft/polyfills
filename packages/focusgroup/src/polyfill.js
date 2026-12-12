// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { FocusGroup } from "./focusgroup.js";
import { createPolyfill } from "./polyfill-runtime.js";
import { TreeWalkerItemCollection } from "./tree-walker-item-collection.js";
import { inferRole, parseDefinition, shouldDeferToNative } from "./utils.js";

const runtime = createPolyfill({
  level: 1,
  parse: parseDefinition,
  deferToNative: shouldDeferToNative,
  create: (element, definition, onNativeTakeover) => {
    const createItems = () => new TreeWalkerItemCollection(element);
    return new FocusGroup(element, createItems(), {
      definition,
      createItems,
      onNativeTakeover,
      decorateOwner: (el, behavior) => inferRole(el, behavior, "owner"),
      decorateItem: (el, behavior) => inferRole(el, behavior, "child"),
    });
  },
});

/**
 * Polyfills the `focusgroup` HTML attribute for the given element and its
 * descendants.
 *
 * @param {HTMLElement} [root] - The polyfill target. Defaults to `<body>`.
 */
export function polyfill(root) {
  runtime.polyfill(root);
}

/**
 * Polyfills all potential focusgroups in `document.body`, observes DOM changes,
 * and polyfills any newly added focusgroups.
 */
export function polyfillBodyAndObserve() {
  runtime.polyfillBodyAndObserve();
}
