// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { DatasetName } from "./constants.js";
import { adoptControlWrites } from "./item-controls.js";
import {
  authoredTabindex,
  registerObserver,
  registerRemovedSubtree,
  rememberTabindexValues,
  unregisterObserver,
} from "./observer-registry.js";
import { createTreeWalker } from "./shadow-utils/index.js";
import { checkVisibility, isCssInert } from "./utils.js";

/**
 * The rendering state a class/style change can alter, as independent bits:
 * visibility, and CSS inertness, which also excludes grid rows, cells and
 * targets (even ones that are never visible, like `display: contents`).
 * @param {HTMLElement} element
 * @param {HTMLElement} owner
 * @returns {number}
 */
function renderingState(element, owner) {
  return (
    (checkVisibility(element, owner) ? 1 : 0) | (isCssInert(element) ? 2 : 0)
  );
}

/**
 * Shared observer lifecycle for focusgroup item collections.
 */
export class ObservableItemCollection {
  indexedWrites = true;

  /** @type {MutationObserver | null} */
  #observer = null;

  #owner = null;

  observes(owner) {
    return this.#owner === owner;
  }

  /** @type {Map<HTMLElement, number>|null} */
  #rendering = null;

  /** @type {MutationRecord[]} */
  #pending = [];

  /** @type {(() => void)|null} */
  #deliver = null;

  /** @type {Set<{element: HTMLElement, oldValue: string|null}>} */
  #managedWrites = new Set();

  /** @type {Set<Element>} */
  #popovers = new Set();

  /** @type {(() => void)|null} */
  #onToggle = null;

  /**
   * @param {HTMLElement} owner
   * @param {(records: MutationRecord[]) => void} onRecords
   * @param {MutationObserverInit} options
   * @param {(cb: MutationCallback) => MutationObserver} createObserver
   */
  startObserving(owner, onRecords, options, createObserver) {
    this.#owner = owner;
    if (options.attributeFilter?.includes("popover")) {
      this.#onToggle = () => {
        this.capture();
        this.#deliver?.();
        this.#rendering = null;
        onRecords([]);
      };
    }
    const captureRendering = () => {
      const result = new Map();
      const walker = createTreeWalker(
        owner.ownerDocument,
        owner,
        NodeFilter.SHOW_ELEMENT,
      );
      do {
        const element = /** @type {HTMLElement} */ (walker.currentNode);
        result.set(element, renderingState(element, owner));
      } while (walker.nextNode());
      return result;
    };
    if (options.attributeFilter?.includes("style")) {
      this.#rendering = captureRendering();
    }
    this.#deliver = () => {
      const records = this.#pending;
      this.#pending = [];
      if (!records.length || !this.#observer) {
        return;
      }
      const renderingOnly = records.every(
        (record) =>
          record.type === "attributes" &&
          (record.attributeName === "class" ||
            record.attributeName === "style"),
      );
      if (renderingOnly && this.#rendering) {
        // Selectors can affect siblings and ancestors (including :has()), not
        // just the mutated subtree. Check the entire previously captured scope.
        const unchanged = [...this.#rendering].every(
          ([element, state]) => renderingState(element, owner) === state,
        );
        if (unchanged) {
          return;
        }
      }
      this.#rendering = null;
      if (
        records.some(
          (record) =>
            record.type === "childList" || record.attributeName === "popover",
        )
      ) {
        this.#observePopovers();
      }
      onRecords(records);
      if (renderingOnly) {
        this.#rendering = captureRendering();
      }
    };
    this.#observer = createObserver((records) => {
      // Slot assignment changes have no MutationRecord in the owner's DOM tree.
      if (!records.length) {
        this.capture();
        this.#deliver?.();
        this.#rendering = null;
        this.#observePopovers();
        onRecords(records);
        return;
      }
      this.#enqueue(records);
      this.#deliver?.();
    });
    this.#observer.observe(owner, options);
    this.#observePopovers();
    registerObserver(owner, this);
  }

  #observePopovers() {
    if (!this.#onToggle) {
      return;
    }
    const next = new Set();
    const walker = createTreeWalker(
      this.#owner.ownerDocument,
      this.#owner,
      NodeFilter.SHOW_ELEMENT,
    );
    do {
      const element = /** @type {Element} */ (walker.currentNode);
      if (element.hasAttribute("popover")) {
        next.add(element);
        if (!this.#popovers.has(element)) {
          // toggle is neither bubbling nor composed, so listen on the element,
          // including shadow-internal and assigned popovers.
          element.addEventListener("toggle", this.#onToggle);
        }
      }
    } while (walker.nextNode());
    for (const element of this.#popovers) {
      if (!next.has(element)) {
        element.removeEventListener("toggle", this.#onToggle);
      }
    }
    this.#popovers = next;
  }

  stopObserving() {
    this.capture();
    for (const element of this.#popovers) {
      element.removeEventListener("toggle", this.#onToggle);
    }
    this.#popovers.clear();
    this.#onToggle = null;
    unregisterObserver(this.#owner, this);
    this.#observer?.disconnect();
    this.#observer = null;
    this.#owner = null;
    this.#rendering = null;
    this.#pending = [];
    this.#deliver = null;
    this.#managedWrites.clear();
  }

  /** @param {{element: HTMLElement, oldValue: string|null}} write */
  beginWrite(write) {
    this.capture();
    this.#managedWrites.add(write);
  }

  /** @param {{element: HTMLElement, oldValue: string|null}} write */
  endWrite(write) {
    this.capture();
    this.#managedWrites.delete(write);
  }

  capture() {
    const records = this.#observer?.takeRecords() ?? [];
    rememberTabindexValues(records);
    for (const managedWrite of this.#managedWrites) {
      const index = records.findIndex(
        (record) =>
          record.type === "attributes" &&
          record.attributeName === "tabindex" &&
          record.target === managedWrite.element &&
          record.oldValue === managedWrite.oldValue,
      );
      if (index !== -1) {
        records.splice(index, 1);
        this.#managedWrites.delete(managedWrite);
      }
    }
    this.#enqueue(records, true);
  }

  /** @param {MutationRecord[]} records */
  #enqueue(records, remembered = false) {
    if (!records.length) {
      return;
    }
    if (!remembered) {
      rememberTabindexValues(records);
    }
    // Adoption belongs to capture, not delivery: another owner may reconcile
    // the shared rover before this observer's deferred callback runs.
    adoptControlWrites(records);
    for (const record of records) {
      if (record.type === "childList") {
        for (const node of record.removedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            registerRemovedSubtree(node, this);
          }
        }
      }
      const element = /** @type {HTMLElement} */ (record.target);
      if (
        record.attributeName === "tabindex" &&
        element.hasAttribute(DatasetName.AUTHOR_TABINDEX)
      ) {
        element.setAttribute(
          DatasetName.AUTHOR_TABINDEX,
          authoredTabindex(record) ?? "none",
        );
      }
    }
    if (!this.#pending.length) {
      queueMicrotask(() => this.#deliver?.());
    }
    this.#pending.push(...records);
  }

  flush() {
    this.capture();
  }
}
