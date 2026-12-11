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
 * @property {(owner: HTMLElement, definition: FocusGroupDefinition, onNativeTakeover: (owner: HTMLElement) => void) => FocusGroup} create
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

  /** @type {HTMLElement[]} */
  let initQueue = [];
  let initScheduled = false;

  if (hasDocument() && typeof MutationObserver !== "undefined") {
    elementPolyfillMap = state.m ??= new Map();
    levels = state.v ??= new WeakMap();

    // A superset entrypoint takes over the observers a lower one installed,
    // so added and restored owners get its behaviors. Legacy bundles'
    // observers have no level and are kept. A shadowless build's plain
    // `MutationObserver` runs alongside, rather than replaces, one that also
    // observes shadow roots, which a later full build can still take over.
    /**
     * @param {"r"|"g"} key
     * @param {MutationObserver} observer
     */
    const install = (key, observer) => {
      if (
        !(
          state[key] &&
          !(state[key] instanceof MutationObserver) &&
          observer instanceof MutationObserver
        )
      ) {
        state[key]?.disconnect();
        state[key] = observer;
        levels.set(observer, level);
      }
    };

    // Legacy bundles may already own `g`; install the current removal
    // protocol independently so their containment-based cleanup cannot
    // suppress it.
    if (!state.r || levels.get(state.r) < level) {
      // Owners torn down while detached. Detached DOM is often reinserted
      // later (cached tabs, `<KeepAlive>`, virtualized lists), and
      // `polyfill()` alone does not observe additions, so reinstate exactly
      // these owners when they return. Weak references let permanently
      // removed subtrees be collected. Shared, so an entrypoint taking over
      // `r` restores owners swept before it did.
      state.s ??= new Set();
      /** @type {Set<WeakRef<HTMLElement>>} */
      const swept = state.s;
      const removalObserver = createMutationObserver((entries) => {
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
      });
      removalObserver.observe(document.body, {
        childList: true,
        subtree: true,
      });
      install("r", removalObserver);
    }
    if (!state.g || levels.get(state.g) < level) {
      // Observe shadow trees too: custom elements commonly render their
      // `focusgroup` element into a shadow root *after* the polyfill is
      // installed (e.g. Lit renders in a microtask following the upgrade),
      // and a plain `MutationObserver` never sees those additions. The
      // shadowless build swaps this for a plain `MutationObserver`.
      const observer = createMutationObserver((entries) => {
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
      });
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ["focusgroup"],
        childList: true,
        subtree: true,
      });
      install("g", observer);
    }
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
      // owner) is replaced when the owner needs this entrypoint.
      const group = elementPolyfillMap.get(element);
      if (
        elementPolyfillMap.has(element) &&
        !(levels.get(group ?? element) < level && upgrades?.(element))
      ) {
        continue;
      }

      if (deferToNative(parse(element))) {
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
      return null;
    }
    const fg = create(element, definition, (owner) => {
      elementPolyfillMap.delete(owner);
      // A higher level's observer may still need to take the owner over.
      levels.set(owner, level);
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
