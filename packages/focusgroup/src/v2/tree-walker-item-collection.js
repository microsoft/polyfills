// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { DatasetName } from "../constants.js";
import { getClosestElement, getParentElement } from "../shadow-utils/index.js";
import { TreeWalkerItemCollection } from "../tree-walker-item-collection.js";
import { DOMItemControls } from "./dom-item-controls.js";
import { createRenderingFilter } from "./rendering-observer.js";
import { parseV2Definition } from "./utils.js";

/**
 * @import { FocusGroup } from "./focusgroup.js"
 */

/**
 * The linear item collection of the unstable V2 entrypoint: the core
 * `TreeWalkerItemCollection` plus `itemcontrols` discovery and the
 * `itemForNode` association that maps nested content back to its item.
 */
export class V2TreeWalkerItemCollection extends TreeWalkerItemCollection {
  /** @type {DOMItemControls} */
  controls;

  /** @type {HTMLElement} */
  #root;

  /** @type {boolean} */
  #itemcontrols;

  /** @type {AbortController|null} */
  #fullscreenController = null;

  /**
   * @param {HTMLElement!} owner - The focus group owner element.
   * @param {boolean} [itemcontrols=false] - Whether nested content within
   *   an owned item should create a segment boundary.
   */
  constructor(owner, itemcontrols = false) {
    super(
      owner,
      parseV2Definition,
      // Rendering changes can alter which item controls are eligible. Only
      // observe these hot attributes when that filter is active.
      itemcontrols ? createRenderingFilter : undefined,
    );
    this.#root = owner;
    this.#itemcontrols = itemcontrols;
    this.controls = new DOMItemControls(owner, this);
  }

  /** @param {FocusGroup} focusGroup */
  observe(focusGroup) {
    super.observe(focusGroup);
    if (this.#itemcontrols) {
      this.#fullscreenController = new AbortController();
      this.#root.ownerDocument.addEventListener(
        "fullscreenchange",
        () => focusGroup.update(),
        { signal: this.#fullscreenController.signal },
      );
    }
  }

  disconnect() {
    this.#fullscreenController?.abort();
    this.#fullscreenController = null;
    super.disconnect();
  }

  /**
   * With `itemcontrols`, a nested owner inside an item belongs to that item
   * rather than starting a new segment.
   * @param {HTMLElement} node
   */
  absorbs(node) {
    return (
      this.#itemcontrols &&
      !!getClosestElement(
        getParentElement(node),
        `[${DatasetName.ITEM}="${this.id}"]`,
      )
    );
  }

  /** @param {Element} node */
  itemForNode(node) {
    for (let el = node; el && el !== this.#root; el = getParentElement(el)) {
      if (this.isItem(el)) {
        return /** @type {HTMLElement} */ (el);
      }
    }
    return null;
  }
}
