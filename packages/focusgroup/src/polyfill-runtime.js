// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { state } from "./global-state.js";
import { batchWrites } from "./observer-registry.js";
import {
  createMutationObserver,
  createTreeWalker,
  getParentElement,
} from "./shadow-utils/index.js";
import { hasDocument } from "./utils.js";

/**
 * @import {FocusGroup} from "./focusgroup.js"
 * @import {FocusGroupDefinition} from "./utils.js"
 */

/**
 * @typedef {Object} PolyfillRuntimeOptions
 * @property {number} level - Which entrypoint this is: `1` for the stable
 *   one, higher for supersets of it. A higher level takes over the body
 *   observers and, where `upgrades()` says so, the owners of a lower one.
 * @property {(owner: HTMLElement) => FocusGroupDefinition} parse
 * @property {(definition: FocusGroupDefinition) => boolean} deferToNative
 * @property {(owner: HTMLElement, definition: FocusGroupDefinition, onNativeTakeover: (owner: HTMLElement, remembered: HTMLElement|null) => void) => FocusGroup} create
 * @property {(owner: HTMLElement) => boolean} [upgrades] - Whether an owner
 *   a lower level polyfilled (or reserved) needs this entrypoint instead.
 */

/**
 * Creates `polyfill()` and `polyfillBodyAndObserve()` for an entrypoint.
 *
 * @param {PolyfillRuntimeOptions} options
 */
export function createPolyfill({
  level,
  parse,
  deferToNative,
  create,
  upgrades,
}) {
  /** @type {Map<HTMLElement, FocusGroup|null>} */
  let elementPolyfillMap;

  /** @type {WeakMap<object, number>} */
  let levels;

  /** @type {WeakMap<HTMLElement, (owner: HTMLElement) => boolean>} */
  let nativeDefer;

  /** @type {HTMLElement[]} */
  let initQueue = [];
  let initScheduled = false;

  // Whether this entrypoint leaves an owner's current markup to native
  // support where a lower one would polyfill a fallback behavior for it.
  /** @param {HTMLElement} element */
  const isNativeDeferred = (element) =>
    Boolean(upgrades?.(element) && deferToNative(parse(element)));

  // Lower levels ask it again before polyfilling the owner, as its markup
  // may change unobserved.
  /** @param {HTMLElement} element */
  const deferNative = (element) =>
    upgrades?.(element) && nativeDefer.set(element, isNativeDeferred);

  if (hasDocument() && typeof MutationObserver !== "undefined") {
    elementPolyfillMap = state.m ??= new Map();
    levels = state.v ??= new WeakMap();
    nativeDefer = state.n ??= new WeakMap();

    /** @type {WeakMap<object, (entries: MutationRecord[]) => void>} */
    let handlers;
    /** @type {{g?: MutationObserver, r?: MutationObserver}} */
    let aux;
    handlers = state.h ??= new WeakMap();
    aux = state.a ??= {};
    // Whether an observer exists that this entrypoint must not take over.
    // Coalesce: the minifier may rewrite a negated comparison as its inverse.
    /** @param {*} observer */
    const kept = (observer) =>
      observer && (levels.get(observer) ?? level) >= level;

    // A superset entrypoint takes over the observers a lower one installed,
    // so added and restored owners get its behaviors. It takes one that
    // observes the same trees over in place: that keeps the records it
    // queued and the shadow roots it found (closed ones cannot be found
    // again, and only its own bundle's `attachShadow` reports new ones).
    // It replaces a shadowless one, replaying its records. A shadowless
    // build's plain `MutationObserver` runs alongside (in `a`), rather than
    // replaces, one that also observes shadow roots, until a full build takes
    // that one over and retires it. Legacy bundles' observers have no level
    // and are kept.
    /**
     * @param {"r"|"g"} key
     * @param {(entries: MutationRecord[]) => void} handler
     * @param {MutationObserverInit} options
     */
    const install = (key, handler, options) => {
      if (kept(state[key])) {
        return;
      }
      const observer = createMutationObserver((entries) =>
        handlers.get(observer)(entries),
      );
      const shadowless = observer instanceof MutationObserver;
      const slot =
        shadowless && state[key] && !(state[key] instanceof MutationObserver)
          ? aux
          : state;
      let current = slot[key];
      if (kept(current)) {
        return;
      }
      if (
        !handlers.has(current) ||
        current instanceof MutationObserver !== shadowless
      ) {
        const pending = current?.takeRecords();
        current?.disconnect();
        observer.observe(document.body, options);
        slot[key] = current = observer;
        // Delivered after this task, as the replaced observer would have:
        // an owner removed and reinserted meanwhile is not swept. Whichever
        // level then handles this observer handles them.
        if (pending?.length) {
          queueMicrotask(() => handlers.get(observer)(pending));
        }
      }
      handlers.set(current, handler);
      levels.set(current, level);
      if (!shadowless && !(levels.get(aux[key]) > level)) {
        // It only saw what the observer just taken over also did.
        aux[key]?.disconnect();
        delete aux[key];
      }
    };

    // Owners torn down while detached. Detached DOM is often reinserted
    // later (cached tabs, `<KeepAlive>`, virtualized lists), and
    // `polyfill()` alone does not observe additions, so reinstate exactly
    // these owners when they return. Weak references let permanently
    // removed subtrees be collected. Shared, so an entrypoint taking over
    // `r` restores owners swept before it did.
    state.s ??= new Set();
    /** @type {Set<WeakRef<HTMLElement>>} */
    const swept = state.s;
    // Legacy bundles may already own `g`; install the current removal
    // protocol independently so their containment-based cleanup cannot
    // suppress it.
    install(
      "r",
      (entries) => {
        if (entries.some((entry) => entry.removedNodes.length)) {
          for (const [owner, group] of elementPolyfillMap) {
            if (!owner.isConnected) {
              const ownerLevel = levels.get(group ?? owner);
              group?.disconnect();
              elementPolyfillMap.delete(owner);
              if (ownerLevel) {
                levels.set(owner, ownerLevel);
              }
              swept.add(new WeakRef(owner));
            }
          }
        }
        if (!swept.size || !entries.some((entry) => entry.addedNodes.length)) {
          return;
        }
        const restored = [];
        for (const ref of swept) {
          const owner = ref.deref();
          if (!owner) {
            swept.delete(ref);
          } else if (owner.isConnected && !((levels.get(owner) ?? 0) > level)) {
            // A higher level's owners are left for its own observer.
            swept.delete(ref);
            restored.push(owner);
          }
        }
        // Ancestors first, matching the walker order `queueOwners()` expects.
        const depths = new Map();
        for (const owner of restored) {
          let depth = 0;
          for (
            let ancestor = getParentElement(owner);
            ancestor;
            ancestor = getParentElement(ancestor)
          ) {
            depth++;
          }
          depths.set(owner, depth);
        }
        restored.sort((a, b) => depths.get(a) - depths.get(b));
        queueOwners(restored);
      },
      {
        childList: true,
        subtree: true,
      },
    );
    // Observe shadow trees too: custom elements commonly render their
    // `focusgroup` element into a shadow root *after* the polyfill is
    // installed (e.g. Lit renders in a microtask following the upgrade), and
    // a plain `MutationObserver` never sees those additions. The shadowless
    // build swaps this for a plain `MutationObserver`.
    install(
      "g",
      (entries) => {
        for (const entry of entries) {
          const target = /** @type {HTMLElement} */ (entry.target);
          if (entry.type === "attributes") {
            if (state.b) {
              polyfill(target);
            } else if (
              levels.get(elementPolyfillMap.get(target) ?? target) < level
            ) {
              // A lower level's owner (or pending reservation, or owner it
              // handed to native support) may now need this entrypoint.
              queueOwners([target]);
            }
            continue;
          }

          if (!state.b) {
            continue;
          }

          for (const node of entry.addedNodes) {
            if (node.nodeType === Node.ELEMENT_NODE) {
              polyfill(/** @type {HTMLElement} */ (node));
            }
          }
        }
      },
      {
        attributes: true,
        attributeFilter: ["focusgroup"],
        childList: true,
        subtree: true,
      },
    );
  }

  /**
   * Polyfills the `focusgroup` HTML attribute for the given element and its
   * descendants.
   *
   * @param {HTMLElement} [root] - The polyfill target. Defaults to `<body>`.
   */
  function polyfill(root) {
    if (!hasDocument()) {
      return;
    }

    root ??= document.body;

    const walker = createTreeWalker(
      document,
      root,
      NodeFilter.SHOW_ELEMENT,
      (node) =>
        node.hasAttribute("focusgroup")
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP,
    );

    const candidates = [];
    do {
      candidates.push(/** @type {HTMLElement} */ (walker.currentNode));
    } while (walker.nextNode());
    queueOwners(candidates);
  }

  /**
   * Reserves and schedules FocusGroups for `elements`, given in tree order.
   * @param {HTMLElement[]} elements
   */
  function queueOwners(elements) {
    const pending = [];
    const replaced = [];
    for (const element of elements) {
      // The walker's filter never runs on its own root, so `root` has to be
      // vetted here — otherwise every element passed to `polyfill()`
      // (including the default `<body>` and every node reported by the
      // mutation observer) would be treated as a focusgroup owner.
      if (!element.hasAttribute?.("focusgroup")) {
        continue;
      }

      // A lower level's instance (or pending reservation, keyed by its
      // owner) is replaced when the owner needs this entrypoint. The stable
      // one, which upgrades none, leaves markup a higher level still hands
      // to native support.
      const group = elementPolyfillMap.get(element);
      if (
        elementPolyfillMap.has(element)
          ? !(levels.get(group ?? element) < level && upgrades?.(element))
          : !upgrades && nativeDefer.get(element)?.(element)
      ) {
        continue;
      }

      if (deferToNative(parse(element))) {
        // A lower level's owner (or reservation) this entrypoint leaves to
        // native support is retired like one of its own, so a scoped body
        // observer no longer treats it as that level's. Native support
        // keeps no remembered item, even one a lower level's native takeover
        // kept for a claim...
        if (elementPolyfillMap.delete(element)) {
          levels.delete(element);
          if (group) {
            replaced.push(group);
          }
        }
        state.k?.delete(element);
        // ...and lower levels leave it alone while it stays that way.
        deferNative(element);
        continue;
      }

      if (group) {
        // Its replacement starts from the item it remembered (only a
        // registered getter yields one, so `state.k` exists then).
        const remembered = state.k?.get(group)?.();
        if (remembered) {
          state.k.set(element, remembered);
        }
        replaced.push(group);
      }
      // Reserve the slot synchronously so a re-entrant polyfill() call (e.g.
      // from the global mutation observer) cannot schedule a duplicate
      // FocusGroup before the rAF callback below installs the real instance.
      elementPolyfillMap.set(element, null);
      levels.set(element, level);
      // A native handoff no longer holds.
      nativeDefer.delete(element);
      pending.push(element);
    }
    if (replaced.length) {
      // Tearing owners down one by one would capture every observer per write.
      batchWrites(() => {
        for (const group of replaced) {
          group.disconnect();
        }
      });
    }

    // Descendants must establish their own tab stops before an ancestor can
    // decide which nested boundaries to filter.
    initQueue.push(...pending.reverse());
    if (pending.length && !initScheduled) {
      initScheduled = true;
      requestAnimationFrame(initPending);
    }
  }

  /**
   * Creates every FocusGroup queued in this frame in one batch of managed
   * writes, then reconciles each affected ancestor once. Updating ancestors
   * per created descendant would rebuild an owner once per nested owner.
   */
  function initPending() {
    const queue = initQueue;
    initQueue = [];
    initScheduled = false;
    batchWrites(() => {
      /** @type {Map<HTMLElement, number>} */
      const created = new Map();
      for (const element of queue) {
        const fg = createFocusGroup(element);
        if (fg) {
          created.set(element, created.size);
        }
      }
      // An ancestor created after its descendant already saw it.
      const stale = new Set();
      for (const [element, index] of created) {
        // Walk ancestors rather than scanning every tracked owner, which
        // would make initial polyfilling quadratic in the number of owners.
        for (
          let ancestor = getParentElement(element);
          ancestor;
          ancestor = getParentElement(ancestor)
        ) {
          if (
            elementPolyfillMap.get(ancestor) &&
            !((created.get(ancestor) ?? -1) > index)
          ) {
            stale.add(ancestor);
          }
        }
      }
      for (const ancestor of stale) {
        elementPolyfillMap.get(ancestor)?.update();
      }
    });
  }

  /** @param {HTMLElement} element */
  function createFocusGroup(element) {
    // The element may have been removed (and its slot deleted) before the
    // rAF fired, or a higher level took over its reservation; bail out so we
    // don't resurrect a tracking entry.
    if (
      !elementPolyfillMap.has(element) ||
      elementPolyfillMap.get(element) ||
      levels.get(element) !== level
    ) {
      state.k?.delete(element);
      return null;
    }
    levels.delete(element);
    const definition = parse(element);
    if (deferToNative(definition)) {
      state.k?.delete(element);
      elementPolyfillMap.delete(element);
      // Its markup changed before its frame.
      deferNative(element);
      return null;
    }
    const fg = create(element, definition, (owner, remembered) => {
      elementPolyfillMap.delete(owner);
      deferNative(owner);
      // A higher level's observer may still need to take the owner over,
      // starting from the item this instance remembered. Native support,
      // or this level polyfilling the owner again, keeps none.
      levels.set(owner, level);
      if (remembered) {
        state.k.set(owner, remembered);
        // By now such an observer has claimed it, or none will. A higher
        // level's native handoff is no claim (coalesced: see `kept`).
        queueMicrotask(
          () =>
            (elementPolyfillMap.has(owner) &&
              (levels.get(elementPolyfillMap.get(owner) ?? owner) ?? 0) >
                level) ||
            state.k.delete(owner),
        );
      }
    });
    elementPolyfillMap.set(element, fg);
    levels.set(fg, level);
    return fg;
  }

  /**
   * Polyfills all potential focusgroups in `document.body`, observes DOM
   * changes, and polyfills any newly added focusgroups.
   */
  function polyfillBodyAndObserve() {
    if (!hasDocument()) {
      return;
    }

    state.b = true;
    polyfill();
  }

  return { polyfill, polyfillBodyAndObserve };
}
