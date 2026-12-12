// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// Single shared bag of cross-module state, hung off `globalThis` so that
// multiple copies of the polyfill (e.g. duplicated bundles) coordinate via
// one registry. Short property names so bundlers can mangle local references
// freely; only the one long key on `globalThis` survives minification.
//
//   o: Set<MutationObserver> — legacy bundles' observer registry. Keep its
//      contract unchanged when multiple versions run on the same page.
//   p: Set<ObservableItemCollection> — provenance-aware collection observers;
//      separate from `o` so legacy flushes cannot discard their author records.
//   m: Map<HTMLElement, FocusGroup> — element → polyfilled FocusGroup.
//   g: MutationObserver — singleton observer on `document.body` for
//      auto-disconnect on removal and (when `b` is true) auto-polyfill on add.
//   r: MutationObserver — current disconnected-owner sweep, installed even
//      when a legacy bundle owns `g`.
//   h: WeakMap<object, Function> — the handler each leveled `g`/`r` (and
//      `a`) observer currently calls, so a higher level takes it over in
//      place, keeping its queued records and the shadow roots it observes.
//   a: {g?, r?} — a shadowless build's plain `MutationObserver`s running
//      beside a lower level's shadow-aware `g`/`r`, until a shadow-aware
//      entrypoint of at least their level takes those over and retires them.
//   s: Set<WeakRef<HTMLElement>> — owners `r` tore down while detached, to
//      restore on reinsertion. Shared so an `r` that took over restores them.
//   b: boolean — whether the global observer should also polyfill new nodes.
//   c: Map<HTMLElement, *> — retained authored `tabindex` of nested
//      boundaries an enclosing owner filters.
//   w: {depth, roots, unindexed} — write batching and observer-root index.
//   d: WeakMap<Element, FocusGroup> — current behavioral decoration owner.
//   k: WeakMap<object, *> — remembered items handed over when a higher level
//      replaces an owner's FocusGroup: FocusGroup → getter of its current
//      item, and owner → the item its next FocusGroup starts from (briefly
//      kept across a native takeover for a higher level claiming it).
//   v: WeakMap<object, number> — the level of the entrypoint (1: stable,
//      2: its superset) whose handler `g`, `r` or `a` observers run, that
//      created a FocusGroup in `m`, or reserved an owner in `m` (keyed by
//      the owner until created). Legacy bundles' have none. A higher level
//      takes over lower ones.
//   n: WeakMap<HTMLElement, (owner: HTMLElement) => boolean> — the higher
//      level's live native-deferral predicate for an owner it handed to
//      native support, so lower levels re-evaluate its current markup rather
//      than a stale copy before polyfilling a fallback behavior for it.
/**
 * @type {{ o: Set<MutationObserver>, p?: Set<import("./observable-item-collection.js").ObservableItemCollection>, m?: Map<HTMLElement, *>, g?: MutationObserver, r?: MutationObserver, h?: WeakMap<object, (entries: MutationRecord[]) => void>, a?: {g?: MutationObserver, r?: MutationObserver}, s?: Set<WeakRef<HTMLElement>>, b: boolean, c?: Map<HTMLElement, *>, d?: WeakMap<Element, import("./focusgroup.js").FocusGroup>, k?: WeakMap<object, *>, w?: {depth: number, roots: WeakMap<Element, Set<import("./observable-item-collection.js").ObservableItemCollection>>, unindexed: import("./observable-item-collection.js").ObservableItemCollection[]}, v?: WeakMap<object, number>, n?: WeakMap<HTMLElement, (owner: HTMLElement) => boolean> }}
 * @global
 */
globalThis.__FOCUSGROUP_POLYFILL__ ??= {
  o: new Set(),
  b: false,
};
export const state = globalThis.__FOCUSGROUP_POLYFILL__;
