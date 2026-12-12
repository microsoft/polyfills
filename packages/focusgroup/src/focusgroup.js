// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { BehaviorToken, DatasetName } from "./constants.js";
import { state } from "./global-state.js";
import { managedTabindex, setItemTabindex } from "./managed-tabindex.js";
import { batchWrites, writeTabindex } from "./observer-registry.js";
import { nodeContains } from "./shadow-utils/index.js";
import { getNavigationDirection, shouldDeferToNative } from "./utils.js";

state.d ??= new WeakMap();
const itemOwners = state.d;

/**
 * @import {
 *   FocusGroupItemCollection,
 *   FocusGroupOptions,
 *   FocusGroupUpdateInfo,
 * } from "./focusgroup-items.js"
 * @import {FocusGroupDefinition} from "./utils.js"
 */

/**
 * What a `FocusGroupController` can reach on its `FocusGroup`.
 *
 * @typedef {Object} FocusGroupHost
 * @property {HTMLElement} owner
 * @property {() => FocusGroupItemCollection} items - The current collection.
 * @property {() => FocusGroupDefinition} definition - The current definition.
 */

/**
 * Per-instance hooks that associate nested content with owned items.
 *
 * @typedef {Object} FocusGroupController
 * @property {(target: HTMLElement) => (HTMLElement|null|undefined)} itemFor -
 *   The owned item a focused non-item node belongs to.
 * @property {(current: HTMLElement) => HTMLElement} sourceFor - The item that
 *   holds the tab stop for a navigation from `current`.
 * @property {() => (Iterable<HTMLElement>|null)} attach - (Re)discovers the
 *   associated content after decoration; returns it, or `null` when there is
 *   none to track.
 * @property {() => void} detach - Releases all associated content.
 * @property {(active: HTMLElement|null, previous: HTMLElement|null|undefined) => void} activate -
 *   Applies a change of the active item; `previous` is `undefined` after
 *   `attach()`.
 * @property {(evt: FocusEvent, target: HTMLElement, item: HTMLElement|null) => boolean} redirect -
 *   Whether it moved focus elsewhere instead of letting `target` keep it.
 */

/**
 * Hooks a `FocusGroup` subclass registers with `extendFocusGroup()`.
 *
 * @typedef {Object} FocusGroupExtension
 * @property {(definition?: FocusGroupDefinition) => boolean} deferToNative -
 *   Whether a definition is left to the native implementation.
 * @property {(previous: FocusGroupDefinition, next: FocusGroupDefinition) => boolean} modifiersChanged -
 *   Whether a definition change other than the behavior can hand the owner
 *   to the native implementation.
 * @property {(previous: FocusGroupDefinition, next: FocusGroupDefinition) => boolean} topologyChanged -
 *   Whether a definition change other than the behavior needs a new
 *   collection from `options.createItems`.
 * @property {(host: FocusGroupHost) => FocusGroupController} controller
 */

/** @type {WeakMap<Function, FocusGroupExtension>} */
const extensions = new WeakMap();

/**
 * Registers the hooks instances of `type` (and its subclasses) use.
 *
 * @param {Function} type
 * @param {FocusGroupExtension} extension
 */
export function extendFocusGroup(type, extension) {
  extensions.set(type, extension);
}

export class FocusGroup {
  /**
   * The focus group owner element.
   * @type {HTMLElement!}
   */
  #owner;

  /**
   * The items collection — exposes the focus group's items and answers
   * queries about them. Reconciliation is triggered externally via
   * `FocusGroup#update()`.
   * @type {FocusGroupItemCollection}
   */
  #items;

  /** @type {Set<HTMLElement>} */
  #decoratedItems = new Set();

  /** @type {FocusGroupExtension|undefined} */
  #extension;

  /** @type {FocusGroupController|undefined} */
  #controller;

  /**
   * The content the controller associates with items.
   * @type {HTMLElement[]}
   */
  #controls = [];

  /**
   * The focus group behavior.
   * @type {BehaviorToken | null}
   */
  #behavior = null;

  /**
   * Whether a given definition has no known behavior. Inert owners neither
   * navigate nor move tab stops; an instance without a definition, or with
   * one that only sets modifiers (no `behavior` key), is not inert.
   * @type {boolean}
   */
  #inert = false;

  /**
   * Whether the focus group remembers the previously focused element.
   * Defaults to `true`.
   * @type {boolean}
   */
  #memory = true;

  /** @type {FocusGroupDefinition} */
  #definition = {};

  /**
   * The focus group start element (initial tab stop after decoration).
   * @type {HTMLElement}
   */
  #start;

  /**
   * The current item — the most recently focused item within the group.
   * Serves as the keyboard-navigation cursor while focus is inside, and (in
   * memory mode) as the tab stop to restore on re-entry. Updated by
   * `#handleFocusin`, plus directly by `#handleKeydown` for shadow-internal
   * navigation (where focus events don't cross the shadow boundary).
   * Cleared in nomemory mode on focusout and when validation fails after
   * re-decoration.
   * @type {HTMLElement|null}
   */
  #current = null;

  /**
   * The item last activated; `undefined` when no activity has been applied
   * since the controller (re)attached.
   * @type {HTMLElement|null|undefined}
   */
  #appliedActiveItem = undefined;

  /** @type {Map<ShadowRoot, AbortController>} */
  #focusRoots = new Map();

  #handledFocusEvents = new WeakSet();

  /**
   * Whether the owner currently has `tabindex=0` set as a Tab-entry proxy so
   * sequential focus navigation can reach a tab stop inside a shadow root.
   * @type {boolean}
   */
  #ownerIsProxy = false;

  /**
   * The owner's original `tabindex` attribute value (or `null` if it had no
   * `tabindex`), saved before the polyfill sets `tabindex=0` for proxy duty.
   * @type {string|null}
   */
  #ownerTabindexBeforeProxy = null;

  /**
   * The abort controller for when `disconnect()` is called.
   * @type {AbortController}
   */
  #abort = new AbortController();

  /**
   * Optional owner-decoration hook injected via `options.decorateOwner`.
   * Called with `(owner, behavior, valid)` on decoration and `(owner, null)`
   * on undecoration. `valid` reflects the item collection's post-build
   * validity (e.g. `GridItemCollection#valid`) when applicable, and is
   * `undefined` for collections that don't expose it. When absent, no owner
   * decoration happens.
   * @type {((element: HTMLElement, behavior: BehaviorToken|null, valid?: boolean) => void) | undefined}
   */
  #decorateOwner;

  /**
   * Optional item-decoration hook injected via `options.decorateItem`.
   * Called with `(item, behavior)` on decoration and `(item, null)` on
   * undecoration. When absent, no item decoration happens.
   * @type {((element: HTMLElement, behavior: BehaviorToken|null) => void) | undefined}
   */
  #decorateItem;

  /** @type {((definition: FocusGroupDefinition) => FocusGroupItemCollection) | undefined} */
  #createItems;

  /**
   * Optional hook injected via `options.onNativeTakeover`, called with the
   * owner element and the item this instance remembered when `update()`
   * tears this instance down because the owner's behavior changed to one the
   * browser now natively supports (see `update()`). Lets the caller
   * (`polyfill.js`) remove the owner from its tracking map so a later
   * behavior change back to a polyfilled behavior re-activates polyfilling
   * instead of being silently ignored.
   * @type {((owner: HTMLElement, remembered: HTMLElement|null) => void) | undefined}
   */
  #onNativeTakeover;

  /**
   * @param {HTMLElement!} owner - The focus group owner element.
   * @param {FocusGroupItemCollection} items - The items collection providing
   *     item discovery and queries.
   * @param {FocusGroupOptions} [options]
   */
  constructor(owner, items, options = {}) {
    let type = new.target;
    while (type && !extensions.has(type)) {
      type = Object.getPrototypeOf(type);
    }
    this.#extension = extensions.get(type);
    if (
      !owner ||
      (this.#extension?.deferToNative ?? shouldDeferToNative)(
        options.definition,
      )
    ) {
      return;
    }

    this.#owner = owner;
    this.#controller = this.#extension?.controller({
      owner,
      items: () => this.#items,
      definition: () => this.#definition,
    });
    this.#items = items;
    this.#decorateOwner = options.decorateOwner;
    this.#decorateItem = options.decorateItem;
    this.#createItems = options.createItems;
    this.#onNativeTakeover = options.onNativeTakeover;

    // An entrypoint taking this owner over from another instance hands over
    // the item that instance remembered; validated when decorating.
    state.k ??= new WeakMap();
    const remembered = state.k;
    if (remembered.has(owner)) {
      this.#current = remembered.get(owner);
      remembered.delete(owner);
    }
    remembered.set(this, () => this.#current);

    this.#updateDefinition(options.definition);
    batchWrites(() => this.#decorateItems());

    const opts = { signal: this.#abort.signal };
    this.#owner.addEventListener(
      "keydown",
      (evt) => batchWrites(() => this.#handleKeydown(evt)),
      opts,
    );
    this.#owner.addEventListener(
      "focusin",
      (evt) => batchWrites(() => this.#handleFocusin(evt)),
      opts,
    );
    this.#owner.addEventListener(
      "focusout",
      (evt) => batchWrites(() => this.#handleFocusout(evt)),
      opts,
    );
    this.#items.observe?.(this);
  }

  /**
   * Tears down listeners and the collection, then restores proxy/control
   * tabindex. The collection adopts pending authored values before release.
   *
   * Other registered collections still exclude the teardown's managed writes.
   *
   * Restore decorations too so removed owners can be safely reinserted.
   */
  disconnect() {
    // Deferred-to-native and already disconnected instances have no state.
    if (!this.#owner) {
      return;
    }
    batchWrites(() => {
      this.#abort.abort();
      state.k?.delete(this);
      this.#items?.disconnect?.();
      this.#undecorateItems();
      this.#decorateOwner?.(this.#owner, null);
      this.#owner = null;
    });
  }

  /**
   * Reconciles decoration state in response to relevant changes. Call this
   * whenever the focus group should refresh — e.g. items were added or
   * removed, the owner's `focusgroup` attribute changed, or an author set
   * `tabindex` on a decorated item.
   *
   * The polyfill's default `TreeWalkerItemCollection` calls this from a
   * `MutationObserver`. App-supplied collections (or app code that knows
   * when its model changed) can call it directly.
   *
   * @param {FocusGroupUpdateInfo} [info]
   */
  update(info = {}) {
    if (!this.#owner) {
      return;
    }
    batchWrites(() => this.#update(info));
  }

  /** @param {FocusGroupUpdateInfo} info */
  #update(info) {
    // Apply author tabindex changes first: a behavior/topology change and an
    // author tabindex change can arrive in the same mutation batch, and the
    // definition-changed branch below may swap/undecorate the items
    // collection (which rewrites `data-fg-ati`) or tear this instance down
    // entirely. Applying the tabindex marker update up front ensures it's
    // never lost or overwritten by that swap.
    if (info.authorTabindexChanges) {
      for (const change of info.authorTabindexChanges) {
        const el = Array.isArray(change) ? change[0] : change;
        if (itemOwners.has(el) && itemOwners.get(el) !== this) {
          continue;
        }
        const saved = managedTabindex(el);
        const value = Array.isArray(change)
          ? change[1]
          : saved === undefined
            ? el.getAttribute("tabindex")
            : saved;
        el.setAttribute(DatasetName.AUTHOR_TABINDEX, value ?? "none");
      }
    }

    if (info.definition !== undefined) {
      const behaviorChanged = info.definition.behavior !== this.#behavior;

      if (
        (behaviorChanged ||
          this.#extension?.modifiersChanged(
            this.#definition,
            info.definition,
          )) &&
        (this.#extension?.deferToNative ?? shouldDeferToNative)(info.definition)
      ) {
        // The behavior changed to one the browser now natively supports
        // (and that we don't force-polyfill). Tear down entirely instead of
        // swapping in a different items collection and staying "polyfilled"
        // — otherwise this instance would keep managing an owner that
        // should be left to native handling. The global attribute-mutation
        // observer in `polyfill.js` will re-activate polyfilling later if
        // the behavior reverts to a polyfilled one.
        const owner = this.#owner;
        this.#undecorateItems();
        this.disconnect();
        // Teardown leaves `#current` intact: hand over the item the `state.k`
        // getter would have yielded to a higher level claiming the owner.
        this.#onNativeTakeover?.(owner, this.#current);
        return;
      }

      if (
        (behaviorChanged ||
          this.#extension?.topologyChanged(
            this.#definition,
            info.definition,
          )) &&
        this.#createItems
      ) {
        this.#undecorateItems();
        this.#items.disconnect?.();
        this.#items = this.#createItems(info.definition);
        this.#updateDefinition(info.definition);
        this.#decorateItems();
        this.#items.observe?.(this);
        return;
      }
      this.#updateDefinition(info.definition);
    }

    // Keep the controller attached across the rebuild: detaching and
    // reattaching would rewrite each associated element's tabindex twice.
    // `attach()` releases only what is gone.
    this.#undecorateItems(true);
    this.#decorateItems();
  }

  /** @param {FocusGroupDefinition} [def] */
  #updateDefinition(def) {
    this.#definition = def ?? {};
    this.#behavior = def?.behavior ?? null;
    // Parsed markup always carries `behavior` (`null` when unrecognized).
    this.#inert =
      def?.behavior === null || this.#behavior === BehaviorToken.NONE;
    this.#memory = def?.memory ?? true;
    if (!this.#memory) {
      this.#current = null;
    }
  }

  #decorateItems() {
    if (!this.#behavior || this.#behavior === BehaviorToken.NONE) {
      this.#undecorateItems();
      this.#decorateOwner?.(this.#owner, null);
      return;
    }

    this.#items.decorate?.();
    this.#decorateOwner?.(this.#owner, this.#behavior, this.#items.valid);

    for (const { element, segmentBoundary } of this.#items.items()) {
      this.#decoratedItems.add(element);
      itemOwners.set(element, this);
      // Set role
      this.#decorateItem?.(element, this.#behavior);

      // Set tabindex
      const saved = managedTabindex(element);
      element.setAttribute(
        DatasetName.AUTHOR_TABINDEX,
        element.getAttribute(DatasetName.AUTHOR_TABINDEX) ??
          (saved === undefined ? element.getAttribute("tabindex") : saved) ??
          "none",
      );
      setItemTabindex(element, segmentBoundary ? "0" : "-1");
    }

    if (
      !this.#current?.isConnected ||
      !(
        this.#items.isItem?.(this.#current) ??
        this.#items.contains(this.#current)
      )
    ) {
      this.#current = null;
    }

    this.#current = this.#activeItem() ?? this.#current;

    const startItem =
      this.#current ?? this.#items.start ?? this.#items.first?.() ?? null;

    if (startItem) {
      setItemTabindex(startItem, "0");
      this.#start = startItem;
      this.#disableFocusabilityProxy();
      this.#enableFocusabilityProxy(startItem);
    }

    this.#attachControls();
    this.#observeFocusRoots();

    this.#items.flush?.();
  }

  /** @param {boolean} [keepControls] */
  #undecorateItems(keepControls = false) {
    for (const controller of this.#focusRoots.values()) {
      controller.abort();
    }
    this.#focusRoots.clear();
    this.#disableFocusabilityProxy();
    if (!keepControls) {
      this.#controller?.detach();
      this.#controls = [];
      this.#appliedActiveItem = undefined;
    }

    let undecorated = false;

    // Items can have left the flat tree (for example after slot reassignment).
    for (const element of this.#decoratedItems) {
      if (itemOwners.get(element) !== this) {
        continue;
      }
      itemOwners.delete(element);
      undecorated = true;

      // Restore role
      this.#decorateItem?.(element, null);

      // Restore tabindex
      const authorTabIndex = element.getAttribute(DatasetName.AUTHOR_TABINDEX);
      if (authorTabIndex !== null) {
        if (authorTabIndex === "none") {
          setItemTabindex(element, null);
        } else {
          setItemTabindex(element, authorTabIndex);
        }
        element.removeAttribute(DatasetName.AUTHOR_TABINDEX);
      }
    }
    this.#decoratedItems.clear();

    this.#items.undecorate?.();

    if (undecorated) {
      this.#items.flush?.();
    }
  }

  #attachControls() {
    const controls = this.#controller?.attach();
    this.#controls = controls ? [...controls] : [];
    // Items and their associated content may have changed: reapply all.
    this.#appliedActiveItem = undefined;
    if (controls) {
      this.#activate(this.#activeItem());
    }
  }

  /** @param {HTMLElement|null} activeItem */
  #activate(activeItem) {
    if (activeItem === this.#appliedActiveItem) {
      return;
    }
    this.#controller?.activate(activeItem, this.#appliedActiveItem);
    this.#appliedActiveItem = activeItem;
    this.#items.flush?.();
  }

  #activeItem() {
    let target = this.#owner.ownerDocument.activeElement;
    while (target?.shadowRoot?.activeElement) {
      target = target.shadowRoot.activeElement;
    }
    if (!target || !nodeContains(this.#owner, target)) {
      return null;
    }
    return (
      this.#controller?.itemFor(target) ??
      ((this.#items.isItem?.(target) ?? this.#items.contains(target))
        ? target
        : null)
    );
  }

  #observeFocusRoots() {
    const ownerRoot = this.#owner.getRootNode();
    for (const element of [...this.#decoratedItems, ...this.#controls]) {
      for (
        let node = element;
        node;
        node = /** @type {HTMLElement} */ (node.assignedSlot)
      ) {
        this.#observeFocusRoot(node.getRootNode(), ownerRoot);
      }
    }
  }

  /**
   * @param {Node} root
   * @param {Node} ownerRoot
   */
  #observeFocusRoot(root, ownerRoot) {
    while (root instanceof ShadowRoot && root !== ownerRoot) {
      if (!this.#focusRoots.has(root)) {
        const controller = new AbortController();
        this.#focusRoots.set(root, controller);
        const opts = { signal: controller.signal };
        // Internal transitions retarget to one host and never reach the owner.
        root.addEventListener(
          "focusin",
          (evt) => batchWrites(() => this.#handleFocusin(evt)),
          opts,
        );
        root.addEventListener(
          "focusout",
          (evt) => batchWrites(() => this.#handleFocusout(evt)),
          opts,
        );
      }
      root = root.host.getRootNode();
    }
  }

  /** @param {KeyboardEvent} evt */
  #handleKeydown(evt) {
    if (this.#inert) {
      return;
    }
    const current = evt.composedPath()[0];

    if (evt.defaultPrevented || current === this.#owner) {
      return;
    }

    // Only handle events targeted at our own items. The collection's
    // candidacy filter excludes opted-out subtrees and items owned by
    // nested focusgroups (via an ancestor walk), so this guard alone
    // prevents nested-group double-handling — no `stopPropagation` needed,
    // which keeps author event delegation working. `contains()` is
    // intentionally lax so that untraversable (`tabindex=-1`) items still
    // count as ours when focused.
    if (!this.#items.contains(current)) {
      return;
    }

    let target;

    if (this.#items.navigate) {
      target = this.#items.navigate(evt, current, this.#definition);
    } else {
      switch (getNavigationDirection(evt, current, this.#definition.axis)) {
        case "start":
          target = this.#items.first();
          break;
        case "end":
          target = this.#items.last();
          break;
        case "forward":
          target = this.#items.next(current);
          if (!target && this.#definition.wrap) {
            target = this.#items.first();
          }
          break;
        case "backward":
          target = this.#items.previous(current);
          if (!target && this.#definition.wrap) {
            target = this.#items.last();
          }
          break;
      }
    }

    // The source can be a non-item node inside an item; the item holds the
    // tab stop and is the one to demote.
    const source = this.#controller?.sourceFor(current) ?? current;
    if (target && target !== current) {
      if (source === target) {
        setItemTabindex(target, "0");
        target.focus();
      } else {
        this.#advanceFocus(source, target, true);
      }
      // Author focus handlers may synchronously redirect to another item.
      const active = this.#activeItem();
      if (active) {
        if (active !== target) {
          this.#advanceFocus(target, active);
        }
        this.#current = active;
      }
      this.#activate(active);
      evt.preventDefault();
    }
  }

  /** @param {FocusEvent} evt */
  #handleFocusin(evt) {
    if (this.#inert) {
      return;
    }
    if (this.#handledFocusEvents.has(evt)) {
      return;
    }
    this.#handledFocusEvents.add(evt);
    const target = evt.composedPath()[0];

    // When the owner is acting as a Tab-entry proxy, redirect focus to the
    // actual tab stop and disable the proxy so it doesn't create an extra stop.
    if (
      target === this.#owner &&
      this.#ownerIsProxy &&
      (!evt.relatedTarget || !nodeContains(this.#owner, evt.relatedTarget))
    ) {
      const tabStop = this.#current || this.#start;
      this.#disableFocusabilityProxy();
      if (tabStop) {
        tabStop.focus();
      }
      evt.stopPropagation();
      return;
    }

    const associatedItem = this.#controller?.itemFor(target) ?? null;
    if (!associatedItem && !this.#items.contains(target)) {
      this.#activate(null);
      return;
    }

    if (this.#controller?.redirect(evt, target, associatedItem)) {
      return;
    }

    // Once focus is inside the group, disable the owner proxy so it doesn't
    // create an extra Tab stop when the user Shift+Tabs out.
    if (this.#ownerIsProxy) {
      this.#disableFocusabilityProxy();
    }

    const prev = this.#current;
    this.#current = associatedItem ?? target;

    if (prev === this.#current) {
      this.#activate(this.#activeItem());
      return;
    }

    this.#activate(this.#current);

    if (associatedItem && associatedItem.tabIndex < 0) {
      const transferFrom = prev ?? this.#start;
      if (transferFrom && transferFrom !== associatedItem) {
        this.#advanceFocus(transferFrom, associatedItem);
      }
    } else if (!associatedItem && target.tabIndex < 0) {
      const transferFrom = prev ?? this.#start;
      if (transferFrom) {
        this.#advanceFocus(transferFrom, target);
      }
    }
  }

  /** @param {FocusEvent} evt */
  #handleFocusout(evt) {
    if (this.#inert) {
      return;
    }
    if (this.#handledFocusEvents.has(evt)) {
      return;
    }
    this.#handledFocusEvents.add(evt);
    const focusLeavingGroup =
      !evt.relatedTarget || !nodeContains(this.#owner, evt.relatedTarget);

    // When focus leaves the group, re-enable the owner as a Tab-entry proxy
    // so Tab can re-enter the group to reach the tab stop.
    if (focusLeavingGroup) {
      this.#activate(null);
      const tabStop = this.#memory ? this.#current || this.#start : this.#start;
      if (tabStop) {
        this.#enableFocusabilityProxy(tabStop);
      }
    }

    if (
      (evt.relatedTarget && nodeContains(this.#owner, evt.relatedTarget)) ||
      this.#memory ||
      !this.#start
    ) {
      return;
    }

    // In nomemory mode, focus leaving the group resets the tab stop back to
    // the start (focusgroupstart or first item). Reset tabindex on currently-
    // decorated items and re-establish the start, without doing a full
    // undecorate+decorate cycle — the latter churns the owner proxy tabindex
    // synchronously inside focusout, which can race with the browser's
    // tab-target resolution and pull focus back to the owner proxy.
    const prev = this.#current;

    this.#current = null;

    const nextStart = this.#items.start ?? this.#items.first?.() ?? null;

    if (prev !== this.#start || nextStart !== this.#start) {
      for (const { element, segmentBoundary } of this.#items.items()) {
        setItemTabindex(element, segmentBoundary ? "0" : "-1");
      }

      if (nextStart) {
        setItemTabindex(nextStart, "0");
        this.#start = nextStart;
      }

      this.#items.flush?.();
    }
  }

  /**
   * If the tab stop is inside a shadow DOM, sets `tabindex=0` on the
   * focusgroup owner so the browser's Tab navigation can land on it, at
   * which point `#handleFocusin` will redirect focus to the real tab stop.
   * @param {HTMLElement} tabStop - The actual focusable tab stop element.
   */
  #enableFocusabilityProxy(tabStop) {
    const rootNode = (tabStop.assignedSlot ?? tabStop).getRootNode();
    const hasFocusableHost =
      rootNode instanceof ShadowRoot &&
      rootNode.host.hasAttribute(DatasetName.AUTHOR_TABINDEX);

    if (this.#ownerIsProxy || !hasFocusableHost) {
      return;
    }

    this.#ownerTabindexBeforeProxy = this.#owner.getAttribute("tabindex");
    writeTabindex(this.#owner, "0");
    this.#ownerIsProxy = true;
  }

  /** Undoes `#enableFocusabilityProxy`. */
  #disableFocusabilityProxy() {
    if (!this.#ownerIsProxy) {
      return;
    }

    writeTabindex(this.#owner, this.#ownerTabindexBeforeProxy);

    this.#ownerIsProxy = false;
    this.#ownerTabindexBeforeProxy = null;
    this.#items.flush?.();
  }

  /**
   * Advances the focusgroup's active tab stop from one item to another. Sets
   * the target's `tabindex` to `0` and optionally calls `focus()` on it. The
   * previous item's `tabindex` is set to `-1` unless it belongs to a different
   * segment (in which case it remains `0` as a segment tab stop). Also disables
   * the owner proxy.
   *
   * @param {HTMLElement} prev - The currently focused item.
   * @param {HTMLElement} next - The item to receive focus.
   * @param {boolean} [shouldCallFocus=false] - Whether to programmatically
   *     call `focus()` on the target element.
   */
  #advanceFocus(prev, next, shouldCallFocus = false) {
    setItemTabindex(next, "0");
    setItemTabindex(
      prev,
      (this.#items.sameSegment?.(prev, next) ?? true) ? "-1" : "0",
    );

    // Focus is moving within the group, so the owner proxy should stay
    // disabled (it was disabled in #handleFocusin). Just clear in case any
    // lingered.
    this.#disableFocusabilityProxy();
    if (shouldCallFocus) {
      next.focus();
    }
  }
}
