// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { state } from "./global-state.js";
import {
  authoredTabindex,
  captureObservers,
  writeTabindex,
} from "./observer-registry.js";

/**
 * Multiple enclosing focusgroups can filter the same nested boundary. Keep
 * its authored tabindex until every owner releases it.
 * @type {Map<HTMLElement, {tabindex: string|null, owners: Map<object, boolean>}>}
 */
state.c ??= new Map();
const controls = state.c;

export function managedTabindex(element) {
  return controls.get(element)?.tabindex;
}

export function setItemTabindex(element, value) {
  const entry = controls.get(element);
  // Rebuilds reapply every item's stop; an unchanged one needs no write and
  // therefore no observer capture, which walks the element's ancestors.
  if (
    entry
      ? entry.tabindex === value &&
        element.getAttribute("tabindex") === effectiveTabindex(entry)
      : element.getAttribute("tabindex") === value
  ) {
    return;
  }
  captureObservers(element);
  if (entry) {
    entry.tabindex = value;
    applyTabindex(element, entry);
  } else {
    writeTabindex(element, value);
  }
}

/**
 * Adopt author values retained by the observer, not the possibly overwritten
 * DOM value after a synchronous focus change.
 * @param {MutationRecord[]} records
 */
export function adoptControlWrites(records) {
  for (const record of records) {
    if (record.attributeName !== "tabindex") {
      continue;
    }
    const entry = controls.get(/** @type {HTMLElement} */ (record.target));
    if (entry) {
      entry.tabindex = authoredTabindex(record);
    }
  }
}

/**
 * The tabindex an entry resolves to: `-1` while any owner suppresses it.
 * @param {{tabindex: string|null, owners: Map<object, boolean>}} entry
 */
export function effectiveTabindex(entry) {
  for (const active of entry.owners.values()) {
    if (!active) {
      return "-1";
    }
  }
  return entry.tabindex;
}

/**
 * @param {HTMLElement} element
 * @param {{tabindex: string|null, owners: Map<object, boolean>}} entry
 */
export function applyTabindex(element, entry) {
  writeTabindex(element, effectiveTabindex(entry));
}
