// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { TreeWalkerItemCollection as BaseTreeWalkerItemCollection } from "../../src/tree-walker-item-collection.js";
import { DatasetName } from "./constants.js";
import { DOMItemControls } from "./dom-item-controls.js";
import { ObservableItemCollection } from "./observable-item-collection.js";
import { authoredTabindex } from "./observer-registry.js";
import {
  createMutationObserver,
  getClosestElement,
  getParentElement,
} from "./shadow-utils/index.js";
import {
  generateUniqueId,
  getNavigationDirection,
  isKeyboardFocusable,
  isSegmentor,
  parseDefinition,
} from "./utils.js";

/**
 * @import {
 *   FocusGroupDefinition,
 *   FocusGroupUpdateInfo,
 * } from "./focusgroup-items.js"
 * @import { FocusGroup } from "./focusgroup.js"
 */

/**
 * Extends the stable collection with item controls, slot-aware observation,
 * and managed-write-aware mutation classification.
 */
export class TreeWalkerItemCollection extends BaseTreeWalkerItemCollection {
  // V2 ids share a counter with the grid collection, so they never collide.
  id = generateUniqueId();

  /** @type {DOMItemControls} */
  controls;

  /** @type {Set<Element>} */
  #decorated = new Set();

  #observable = new ObservableItemCollection();

  /** @type {boolean} */
  #itemcontrols = false;

  /** @type {AbortController|null} */
  #fullscreenController = null;

  /**
   * @param {HTMLElement!} owner - The focus group owner element.
   * @param {boolean} [itemcontrols=false] - Whether nested content within
   *   an owned item should create a segment boundary.
   */
  constructor(owner, itemcontrols = false) {
    super(owner);
    this.#itemcontrols = itemcontrols;
    this.controls = new DOMItemControls(owner, this);
  }

  /**
   * Starts observing the owner subtree for mutations. Each relevant batch
   * is delivered to `focusGroup.update(info)`. Call this once, after the
   * paired `FocusGroup` has been constructed.
   *
   * @param {FocusGroup} focusGroup
   */
  observe(focusGroup) {
    this.#observable.startObserving(
      this._owner,
      (records) => {
        const info = this._classify(records);
        if (info) {
          focusGroup.update(info);
        }
      },
      {
        attributes: true,
        attributeFilter: [
          "focusgroup",
          "focusgroupstart",
          "controls",
          "contenteditable",
          "disabled",
          "href",
          "hidden",
          "inert",
          "slot",
          "name",
          "open",
          "tabindex",
          "type",
          // Rendering changes can alter which item controls are eligible.
          // Only observe these hot attributes when that filter is active.
          ...(this.#itemcontrols ? ["class", "style", "popover"] : []),
        ],
        attributeOldValue: true,
        childList: true,
        subtree: true,
      },
      createMutationObserver,
    );
    if (this.#itemcontrols) {
      this.#fullscreenController = new AbortController();
      this._owner.ownerDocument.addEventListener(
        "fullscreenchange",
        () => focusGroup.update(),
        { signal: this.#fullscreenController.signal },
      );
    }
  }

  /**
   * Releases the mutation observer and removes it from the global flush
   * registry. Called from `FocusGroup#disconnect()`; safe to call directly.
   */
  disconnect() {
    this.#fullscreenController?.abort();
    this.#fullscreenController = null;
    this.#observable.stopObserving();
    this._owner = null;
    this._walker = null;
  }

  /**
   * Queues pending author records for reconciliation. Managed tabindex writes
   * are excluded at their source rather than by discarding the whole batch.
   */
  flush() {
    this.#observable.flush();
  }

  /**
   * Clears all marker attributes (`data-fg-item`, `data-fg-seg`,
   * `data-fg-segs`) written by `decorate()`, including items that left the tree.
   */
  undecorate() {
    for (const node of this.#decorated) {
      if (!this.isItem(node)) {
        continue;
      }
      node.removeAttribute(DatasetName.ITEM);
      node.removeAttribute(DatasetName.SEGMENT);
      node.removeAttribute(DatasetName.SEGMENT_START);
    }
    this.#decorated.clear();
  }

  /**
   * @param {KeyboardEvent} event
   * @param {HTMLElement} current
   * @param {FocusGroupDefinition} definition
   * @returns {HTMLElement | null}
   */
  navigate(event, current, definition) {
    switch (getNavigationDirection(event, current, definition.axis)) {
      case "start":
        return this.first();
      case "end":
        return this.last();
      case "forward":
        return this.next(current) ?? (definition.wrap ? this.first() : null);
      case "backward":
        return this.previous(current) ?? (definition.wrap ? this.last() : null);
      default:
        return null;
    }
  }

  /** @param {Element} node */
  itemForNode(node) {
    for (let el = node; el && el !== this._owner; el = getParentElement(el)) {
      if (this.isItem(el)) {
        return /** @type {HTMLElement} */ (el);
      }
    }
    return null;
  }

  // With item controls, nested groups inside an item don't split segments.
  _isSegmentBoundary(node) {
    return (
      isSegmentor(node, this._owner) &&
      (!this.#itemcontrols ||
        !getClosestElement(
          getParentElement(node),
          `[${DatasetName.ITEM}="${this.id}"]`,
        ))
    );
  }

  _markItem(node) {
    super._markItem(node);
    this.#decorated.add(node);
  }

  _isKeyboardFocusable(node) {
    return isKeyboardFocusable(node, this._owner);
  }

  _parseDefinition() {
    return parseDefinition(this._owner);
  }

  /** @param {MutationRecord} record */
  _authorTabindexChange(record) {
    return [record.target, authoredTabindex(record)];
  }

  /**
   * An empty batch (slot reassignment) still requests a topology refresh.
   * @param {MutationRecord[]} records
   * @returns {FocusGroupUpdateInfo | null}
   */
  _classify(records) {
    return records.length ? super._classify(records) : {};
  }
}
