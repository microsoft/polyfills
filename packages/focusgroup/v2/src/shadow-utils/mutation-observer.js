// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

/** @see https://github.com/microsoft/tabster/tree/master/src/Shadowdomize */

import { nodeContains } from "../../../src/shadow-utils/dom.js";
import { ShadowMutationObserver as BaseShadowMutationObserver } from "../../../src/shadow-utils/mutation-observer.js";

/**
 * Also follows slot assignment: assigned light-DOM elements outside the
 * observed subtree are observed, and slot reassignment (which changes the flat
 * tree without a mutation under the observed owner) is reported.
 */
class ShadowMutationObserver extends BaseShadowMutationObserver {
  #assignedObservers = new Map();

  // An empty batch signals that topology needs refreshing.
  #onSlotChange = () => {
    const records = this.takeRecords();
    records.push(...this.#observeAssigned());
    if (records.length) {
      this._callback(records, this);
    }
    this._callback([], this);
  };

  _handleMutations(mutations, observer) {
    this._trackShadows(mutations);
    if (this.#changesAssignment(mutations)) {
      mutations.push(...this.#observeAssigned());
    }
    this._callback(mutations, observer);
  }

  #changesAssignment(records) {
    return records.some(
      (record) =>
        record.type === "childList" ||
        (record.type === "attributes" &&
          (record.attributeName === "slot" || record.attributeName === "name")),
    );
  }

  #observeAssigned() {
    const records = [];
    if (!this._options?.subtree || !this._isObserving) {
      return records;
    }
    const roots = [this._root, ...this._subObservers.keys()];
    const assigned = new Set();
    for (const root of roots) {
      const slots = [
        ...(root.matches?.("slot") ? [root] : []),
        ...root.querySelectorAll("slot"),
      ];
      for (const slot of slots) {
        for (const node of slot.assignedElements({ flatten: true })) {
          if (!roots.some((observedRoot) => observedRoot.contains(node))) {
            assigned.add(node);
          }
        }
      }
    }
    for (const [node, observer] of this.#assignedObservers) {
      if (!assigned.has(node)) {
        records.push(...observer.takeRecords());
        observer.disconnect();
        this.#assignedObservers.delete(node);
        if (!nodeContains(this._root, node)) {
          this._walkShadows(node, true);
        }
      }
    }
    for (const node of assigned) {
      if (!this.#assignedObservers.has(node)) {
        const observer = new MutationObserver(this._callbackWrapper);
        observer.observe(node, this._options);
        this.#assignedObservers.set(node, observer);
        this._walkShadows(node);
      }
    }
    return records;
  }

  _addSubObserver(shadowRoot) {
    super._addSubObserver(shadowRoot);
    if (this._isObserving && this._subObservers.has(shadowRoot)) {
      shadowRoot.addEventListener("slotchange", this.#onSlotChange);
    }
  }

  _removeSubObserver(shadowRoot) {
    shadowRoot.removeEventListener("slotchange", this.#onSlotChange);
    super._removeSubObserver(shadowRoot);
  }

  // Also stops observing nested shadow roots of removed content.
  _removeShadowObserver(key) {
    const shadowRoot = key instanceof ShadowRoot ? key : key.shadowRoot;
    if (shadowRoot) {
      this._walkShadows(shadowRoot, true);
      this._removeSubObserver(shadowRoot);
    }
  }

  disconnect() {
    super.disconnect();
    for (const observer of this.#assignedObservers.values()) {
      observer.disconnect();
    }
    this.#assignedObservers.clear();
    this._root?.removeEventListener("slotchange", this.#onSlotChange);
  }

  observe(target, options) {
    super.observe(target, options);
    if (!this._isObserving || this._root !== target) {
      return;
    }
    if (options.subtree) {
      target.addEventListener("slotchange", this.#onSlotChange);
    }
    this.#observeAssigned();
  }

  takeRecords() {
    const records = super.takeRecords();
    for (const observer of this.#assignedObservers.values()) {
      records.push(...observer.takeRecords());
    }

    this._trackShadows(records);
    if (this.#changesAssignment(records)) {
      records.push(...this.#observeAssigned());
    }
    return records;
  }
}

export function createMutationObserver(callback) {
  return new ShadowMutationObserver(callback);
}
