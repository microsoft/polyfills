// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// Unstable Focusgroup V2: rendering changes can alter which item controls are
// eligible and which grid cells are visible. Only `src/v2/index.js` reaches
// this module, so the stable entrypoint never observes these hot attributes.

import { createTreeWalker } from "../shadow-utils/index.js";
import { checkVisibility } from "../utils.js";

/**
 * @import {RecordFilter} from "../observable-item-collection.js"
 */

/**
 * Also observes `class`, `style` and `popover`, and popover toggles. Batches
 * that only touch `class`/`style` are dropped while every element's
 * visibility is unchanged.
 *
 * @param {HTMLElement} owner
 * @param {(records: MutationRecord[]) => void} onRecords
 * @param {() => void} flush
 * @returns {RecordFilter}
 */
export function createRenderingFilter(owner, onRecords, flush) {
  const captureRendering = () => {
    const result = new Map();
    const walker = createTreeWalker(
      owner.ownerDocument,
      owner,
      NodeFilter.SHOW_ELEMENT,
    );
    do {
      const element = /** @type {HTMLElement} */ (walker.currentNode);
      result.set(element, checkVisibility(element, owner));
    } while (walker.nextNode());
    return result;
  };

  /** @type {Map<HTMLElement, boolean>|null} */
  let rendering = captureRendering();

  /** @type {Set<Element>} */
  let popovers = new Set();

  const onToggle = () => {
    flush();
    rendering = null;
    onRecords([]);
  };

  const observePopovers = () => {
    const next = new Set();
    const walker = createTreeWalker(
      owner.ownerDocument,
      owner,
      NodeFilter.SHOW_ELEMENT,
    );
    do {
      const element = /** @type {Element} */ (walker.currentNode);
      if (element.hasAttribute("popover")) {
        next.add(element);
        if (!popovers.has(element)) {
          // toggle is neither bubbling nor composed, so listen on the element,
          // including shadow-internal and assigned popovers.
          element.addEventListener("toggle", onToggle);
        }
      }
    } while (walker.nextNode());
    for (const element of popovers) {
      if (!next.has(element)) {
        element.removeEventListener("toggle", onToggle);
      }
    }
    popovers = next;
  };
  observePopovers();

  return {
    attributes: ["class", "style", "popover"],
    deliver(records) {
      const renderingOnly = records.every(
        (record) =>
          record.type === "attributes" &&
          (record.attributeName === "class" ||
            record.attributeName === "style"),
      );
      if (renderingOnly && rendering) {
        // Selectors can affect siblings and ancestors (including :has()), not
        // just the mutated subtree. Check the entire previously captured scope.
        const unchanged = [...rendering].every(
          ([element, visible]) => checkVisibility(element, owner) === visible,
        );
        if (unchanged) {
          return;
        }
      }
      rendering = null;
      if (
        records.some(
          (record) =>
            record.type === "childList" || record.attributeName === "popover",
        )
      ) {
        observePopovers();
      }
      onRecords(records);
      if (renderingOnly) {
        rendering = captureRendering();
      }
    },
    reset() {
      rendering = null;
      observePopovers();
    },
    disconnect() {
      for (const element of popovers) {
        element.removeEventListener("toggle", onToggle);
      }
      popovers.clear();
    },
  };
}
