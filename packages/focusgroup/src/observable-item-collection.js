// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { DatasetName } from "./constants.js";
import { adoptControlWrites } from "./managed-tabindex.js";
import {
  authoredTabindex,
  registerObserver,
  registerRemovedSubtree,
  rememberTabindexValues,
  unregisterObserver,
} from "./observer-registry.js";

/**
 * Optionally refines which batches reach a collection's `onRecords`.
 *
 * @typedef {Object} RecordFilter
 * @property {string[]} attributes - More attributes to observe.
 * @property {(records: MutationRecord[]) => void} deliver - Passes a batch
 *   on to `onRecords`, or drops it.
 * @property {() => void} reset - Called before a refresh without records.
 * @property {() => void} disconnect
 */

/**
 * Creates a `RecordFilter`; `flush()` delivers the pending records.
 *
 * @typedef {(owner: HTMLElement, onRecords: (records: MutationRecord[]) => void, flush: () => void) => RecordFilter} RecordFilterFactory
 */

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

  /** @type {MutationRecord[]} */
  #pending = [];

  /** @type {(() => void)|null} */
  #deliver = null;

  /** @type {Set<{element: HTMLElement, oldValue: string|null}>} */
  #managedWrites = new Set();

  /** @type {RecordFilter|null} */
  #filter = null;

  /**
   * @param {HTMLElement} owner
   * @param {(records: MutationRecord[]) => void} onRecords
   * @param {MutationObserverInit} options
   * @param {(cb: MutationCallback) => MutationObserver} createObserver
   * @param {RecordFilterFactory} [createFilter]
   */
  startObserving(owner, onRecords, options, createObserver, createFilter) {
    this.#owner = owner;
    const filter =
      createFilter?.(owner, onRecords, () => {
        this.capture();
        this.#deliver?.();
      }) ?? null;
    this.#filter = filter;
    this.#deliver = () => {
      const records = this.#pending;
      this.#pending = [];
      if (!records.length || !this.#observer) {
        return;
      }
      if (filter) {
        filter.deliver(records);
      } else {
        onRecords(records);
      }
    };
    this.#observer = createObserver((records) => {
      // Slot assignment changes have no MutationRecord in the owner's DOM tree.
      if (!records.length) {
        this.capture();
        this.#deliver?.();
        filter?.reset();
        onRecords(records);
        return;
      }
      this.#enqueue(records);
      this.#deliver?.();
    });
    this.#observer.observe(
      owner,
      filter
        ? {
            ...options,
            attributeFilter: [
              ...(options.attributeFilter ?? []),
              ...filter.attributes,
            ],
          }
        : options,
    );
    registerObserver(owner, this);
  }

  stopObserving() {
    this.capture();
    this.#filter?.disconnect();
    this.#filter = null;
    unregisterObserver(this.#owner, this);
    this.#observer?.disconnect();
    this.#observer = null;
    this.#owner = null;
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
