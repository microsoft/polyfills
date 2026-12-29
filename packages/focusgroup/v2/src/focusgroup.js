// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { FocusGroup as BaseFocusGroup } from "../../src/focusgroup.js";
import { BehaviorToken, DatasetName } from "./constants.js";
import { state } from "./global-state.js";
import {
  managedTabindex,
  releaseControl,
  setControlActive,
  setItemTabindex,
} from "./item-controls.js";
import { batchWrites, writeTabindex } from "./observer-registry.js";
import { nodeContains } from "./shadow-utils/index.js";
import { getNavigationDirection, shouldDeferToNative } from "./utils.js";

state.d ??= new WeakMap();
const itemOwners = state.d;

/**
 * Whether the latest Tab keydown in each document had Shift held. One shared
 * listener pair per document, rather than per FocusGroup instance.
 * @type {WeakMap<Document, {reverse: boolean}>}
 */
const tabDirections = new WeakMap();

/** @param {Document} doc */
function trackTabDirection(doc) {
  let direction = tabDirections.get(doc);
  if (!direction) {
    direction = { reverse: false };
    tabDirections.set(doc, direction);
    const reset = () => {
      direction.reverse = false;
    };
    doc.addEventListener(
      "keydown",
      (event) => {
        direction.reverse = event.key === "Tab" && event.shiftKey;
      },
      true,
    );
    doc.addEventListener("keyup", reset, true);
    // A keyup can be delivered to another window (e.g. after Alt+Tab).
    doc.defaultView?.addEventListener("blur", reset);
  }
  return direction;
}

/**
 * @import {
 *   FocusGroupItemCollection,
 *   FocusGroupOptions,
 *   FocusGroupUpdateInfo,
 * } from "./focusgroup-items.js"
 * @import {FocusGroupDefinition} from "./utils.js"
 */

/**
 * Extends the stable `FocusGroup` with feed/grid behaviors, item controls,
 * batched managed writes, and native V2 deferral.
 */
export class FocusGroup extends BaseFocusGroup {
  /** @type {Set<HTMLElement>} */
  #decoratedItems = new Set();

  /** @type {FocusGroupDefinition} */
  #definition = {};

  /**
   * Sequentially eligible nested content and its owner-relative item.
   * @type {Map<HTMLElement, HTMLElement>}
   */
  #itemControls = new Map();

  /**
   * Controls grouped by their item, so a focus move only touches the
   * controls of the previously and newly active items.
   * @type {Map<HTMLElement, HTMLElement[]>}
   */
  #controlsByItem = new Map();

  /**
   * The item whose controls were last activated; `undefined` when no
   * activity has been applied since the controls were (re)discovered.
   * @type {HTMLElement|null|undefined}
   */
  #appliedActiveItem = undefined;

  /** @type {{reverse: boolean}} */
  #tabDirection = { reverse: false };

  /** @type {Map<ShadowRoot, AbortController>} */
  #focusRoots = new Map();

  #handledFocusEvents = new WeakSet();

  /** @type {((definition: FocusGroupDefinition) => FocusGroupItemCollection) | undefined} */
  #createItems;

  /**
   * Optional hook injected via `options.onNativeTakeover`, called with the
   * owner element when `update()` tears this instance down because the
   * owner's behavior changed to one the browser now natively supports (see
   * `update()`). Lets the caller (`polyfill.js`) remove the owner from its
   * tracking map so a later behavior change back to a polyfilled behavior
   * re-activates polyfilling instead of being silently ignored.
   * @type {((owner: HTMLElement) => void) | undefined}
   */
  #onNativeTakeover;

  /**
   * `options.decorateOwner` also receives the item collection's post-build
   * validity (e.g. `GridItemCollection#valid`), or `undefined` for
   * collections that don't expose it.
   *
   * @param {HTMLElement!} owner - The focus group owner element.
   * @param {FocusGroupItemCollection} items - The items collection providing
   *     item discovery and queries.
   * @param {FocusGroupOptions} [options]
   */
  constructor(owner, items, options = {}) {
    // Connect only after this class's fields exist; the base class skips
    // owner-less construction.
    super(null, items, options);
    if (!owner || shouldDeferToNative(options.definition)) {
      return;
    }

    this.#createItems = options.createItems;
    this.#onNativeTakeover = options.onNativeTakeover;
    this._connect(owner, items, options);
    this.#tabDirection = trackTabDirection(owner.ownerDocument);
    this._items.observe?.(this);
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
    if (!this._owner) {
      return;
    }
    batchWrites(() => {
      this._abort.abort();
      this._items?.disconnect?.();
      this._undecorateItems();
      this._decorateOwner?.(this._owner, null);
      this._owner = null;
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
    if (!this._owner) {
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
      const behaviorChanged = info.definition.behavior !== this._behavior;

      if (
        (behaviorChanged ||
          info.definition.itemcontrols !== this.#definition.itemcontrols ||
          info.definition.noitemcontrols !== this.#definition.noitemcontrols) &&
        shouldDeferToNative(info.definition)
      ) {
        // The behavior changed to one the browser now natively supports
        // (and that we don't force-polyfill). Tear down entirely instead of
        // swapping in a different items collection and staying "polyfilled"
        // — otherwise this instance would keep managing an owner that
        // should be left to native handling. The global attribute-mutation
        // observer in `polyfill.js` will re-activate polyfilling later if
        // the behavior reverts to a polyfilled one.
        const owner = this._owner;
        this._undecorateItems();
        this.disconnect();
        this.#onNativeTakeover?.(owner);
        return;
      }

      const topologyChanged =
        (this._behavior === "grid" &&
          info.definition.behavior === "grid" &&
          info.definition.manual !== this.#definition.manual) ||
        info.definition.itemcontrols !== this.#definition.itemcontrols;
      if ((behaviorChanged || topologyChanged) && this.#createItems) {
        this._undecorateItems();
        this._items.disconnect?.();
        this._items = this.#createItems(info.definition);
        this._updateDefinition(info.definition);
        this._decorateItems();
        this._items.observe?.(this);
        return;
      }
      this._updateDefinition(info.definition);
    }

    // Keep item controls suppressed across the rebuild: releasing and
    // re-suppressing every control would rewrite each one's tabindex twice.
    // `#decorateItemControls()` releases only controls that are gone.
    this._undecorateItems(true);
    this._decorateItems();
  }

  // Owner decoration happens in `_itemsDecorated()`, once validity is known.
  _decorate() {
    batchWrites(() => this._decorateItems());
  }

  /** @param {FocusGroupDefinition} [def] */
  _updateDefinition(def) {
    this.#definition = def ?? {};
    super._updateDefinition(def);
  }

  _decorateItems() {
    super._decorateItems();
    if (!this._behavior || this._behavior === BehaviorToken.NONE) {
      this._decorateOwner?.(this._owner, null);
      return;
    }
    this.#decorateItemControls();
    this.#observeFocusRoots();
    this._items.flush?.();
  }

  _itemsDecorated() {
    this._decorateOwner?.(this._owner, this._behavior, this._items.valid);
  }

  /**
   * @param {HTMLElement} element
   * @param {boolean} segmentBoundary
   */
  _decorateElement(element, segmentBoundary) {
    this.#decoratedItems.add(element);
    itemOwners.set(element, this);
    super._decorateElement(element, segmentBoundary);
  }

  /** @param {HTMLElement} element */
  _authorTabindex(element) {
    const saved = managedTabindex(element);
    return (
      element.getAttribute(DatasetName.AUTHOR_TABINDEX) ??
      (saved === undefined ? element.getAttribute("tabindex") : saved)
    );
  }

  _startItem() {
    this._current = this.#activeItem() ?? this._current;
    return super._startItem();
  }

  /** @param {boolean} [keepControls] */
  _undecorateItems(keepControls = false) {
    for (const controller of this.#focusRoots.values()) {
      controller.abort();
    }
    this.#focusRoots.clear();
    if (!keepControls) {
      this.#undecorateItemControls();
    }
    super._undecorateItems();
  }

  // Items can have left the flat tree (for example after slot reassignment).
  *_decoratedElements() {
    for (const element of this.#decoratedItems) {
      if (itemOwners.get(element) === this) {
        itemOwners.delete(element);
        yield element;
      }
    }
    this.#decoratedItems.clear();
  }

  /** @param {HTMLElement} element */
  _restoreTabindex(element) {
    // Unlike the stable class, also restores an empty authored value.
    const authorTabIndex = element.getAttribute(DatasetName.AUTHOR_TABINDEX);
    if (authorTabIndex !== null) {
      this._writeTabindex(
        element,
        authorTabIndex === "none" ? null : authorTabIndex,
      );
      element.removeAttribute(DatasetName.AUTHOR_TABINDEX);
    }
  }

  #decorateItemControls() {
    if (!this.#definition.itemcontrols || !this._items.controls) {
      this.#undecorateItemControls();
      return;
    }

    const previous = this.#itemControls;
    this.#itemControls = new Map();
    this.#controlsByItem = new Map();
    for (const { element, item } of this._items.controls.items()) {
      this.#itemControls.set(element, item);
      let controls = this.#controlsByItem.get(item);
      if (!controls) {
        controls = [];
        this.#controlsByItem.set(item, controls);
      }
      controls.push(element);
    }
    for (const element of previous.keys()) {
      if (!this.#itemControls.has(element)) {
        releaseControl(element, this);
      }
    }

    // Items and their controls may have changed: reapply every control.
    this.#appliedActiveItem = undefined;
    this.#applyItemControls(this.#activeItem());
  }

  #undecorateItemControls() {
    for (const element of this.#itemControls.keys()) {
      releaseControl(element, this);
    }
    this.#itemControls.clear();
    this.#controlsByItem.clear();
    this.#appliedActiveItem = undefined;
  }

  /** @param {HTMLElement|null} activeItem */
  #applyItemControls(activeItem) {
    if (activeItem === this.#appliedActiveItem) {
      return;
    }
    if (this.#appliedActiveItem === undefined) {
      for (const [element, item] of this.#itemControls) {
        setControlActive(element, this, item === activeItem);
      }
    } else {
      // Only the previously and newly active items' controls change.
      for (const element of this.#controlsByItem.get(this.#appliedActiveItem) ??
        []) {
        setControlActive(element, this, false);
      }
      for (const element of this.#controlsByItem.get(activeItem) ?? []) {
        setControlActive(element, this, true);
      }
    }
    this.#appliedActiveItem = activeItem;
    this._items.flush?.();
  }

  #activeItem() {
    let target = this._owner.ownerDocument.activeElement;
    while (target?.shadowRoot?.activeElement) {
      target = target.shadowRoot.activeElement;
    }
    if (!target || !nodeContains(this._owner, target)) {
      return null;
    }
    return (
      this.#associatedItem(target) ??
      (this._behavior === BehaviorToken.GRID && this._items.contains(target)
        ? this._items.itemForNode?.(target)
        : null) ??
      ((this._items.isItem?.(target) ?? this._items.contains(target))
        ? target
        : null)
    );
  }

  #observeFocusRoots() {
    const ownerRoot = this._owner.getRootNode();
    for (const element of [
      ...this.#decoratedItems,
      ...this.#itemControls.keys(),
    ]) {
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
          (evt) => this._handleFocusin(evt),
          opts,
        );
        root.addEventListener(
          "focusout",
          (evt) => this._handleFocusout(evt),
          opts,
        );
      }
      root = root.host.getRootNode();
    }
  }

  /** @param {HTMLElement} element */
  #associatedItem(element) {
    return this.#definition.itemcontrols
      ? (this._items.controls?.itemForNode(element) ?? null)
      : null;
  }

  /** @param {KeyboardEvent} evt */
  _handleKeydown(evt) {
    batchWrites(() => super._handleKeydown(evt));
  }

  /**
   * @param {KeyboardEvent} evt
   * @param {HTMLElement} current
   */
  _navigate(evt, current) {
    if (this._items.navigate) {
      return this._items.navigate(evt, current, this.#definition);
    }
    switch (getNavigationDirection(evt, current, this.#definition.axis)) {
      case "start":
        return this._items.first();
      case "end":
        return this._items.last();
      case "forward":
        return (
          this._items.next(current) ??
          (this.#definition.wrap ? this._items.first() : null)
        );
      case "backward":
        return (
          this._items.previous(current) ??
          (this.#definition.wrap ? this._items.last() : null)
        );
    }
  }

  /**
   * @param {HTMLElement} current
   * @param {HTMLElement} target
   */
  _moveFocus(current, target) {
    // A grid source can be a non-item node inside a cell; its cell target
    // holds the tab stop and is the one to demote.
    const source =
      this._behavior === BehaviorToken.GRID && !this._items.isItem?.(current)
        ? (this._items.itemForNode?.(current) ?? current)
        : current;
    if (source === target) {
      setItemTabindex(target, "0");
      target.focus();
    } else {
      this._advanceFocus(source, target, true);
    }
    // Author focus handlers may synchronously redirect to another item.
    const active = this.#activeItem();
    if (active) {
      if (active !== target) {
        this._advanceFocus(target, active);
      }
      this._current = active;
    }
    this.#applyItemControls(active);
  }

  /** @param {FocusEvent} evt */
  #isHandled(evt) {
    if (this.#handledFocusEvents.has(evt)) {
      return true;
    }
    this.#handledFocusEvents.add(evt);
    return false;
  }

  /** @param {FocusEvent} evt */
  _handleFocusin(evt) {
    if (!this.#isHandled(evt)) {
      batchWrites(() => super._handleFocusin(evt));
    }
  }

  /**
   * @param {HTMLElement} target
   * @param {FocusEvent} evt
   */
  _focusItem(target, evt) {
    const associatedItem =
      this.#associatedItem(target) ??
      (this._behavior === BehaviorToken.GRID && this._items.contains(target)
        ? this._items.itemForNode?.(target)
        : null);
    if (!associatedItem && !this._items.contains(target)) {
      this.#applyItemControls(null);
      return;
    }

    if (
      associatedItem &&
      associatedItem !== target &&
      this.#tabDirection.reverse &&
      evt.relatedTarget &&
      !nodeContains(this._owner, evt.relatedTarget)
    ) {
      associatedItem.focus();
      return;
    }

    // Once focus is inside the group, disable the owner proxy so it doesn't
    // create an extra Tab stop when the user Shift+Tabs out.
    if (this._ownerIsProxy) {
      this._disableFocusabilityProxy();
    }

    const prev = this._current;
    this._current = associatedItem ?? target;

    if (prev === this._current) {
      this.#applyItemControls(this.#activeItem());
      return;
    }

    this.#applyItemControls(this._current);

    if (associatedItem && associatedItem.tabIndex < 0) {
      const transferFrom = prev ?? this._start;
      if (transferFrom && transferFrom !== associatedItem) {
        this._advanceFocus(transferFrom, associatedItem);
      }
    } else if (!associatedItem && target.tabIndex < 0) {
      const transferFrom = prev ?? this._start;
      if (transferFrom) {
        this._advanceFocus(transferFrom, target);
      }
    }
  }

  /** @param {FocusEvent} evt */
  _handleFocusout(evt) {
    if (this.#isHandled(evt)) {
      return;
    }
    batchWrites(() => {
      if (!evt.relatedTarget || !nodeContains(this._owner, evt.relatedTarget)) {
        this.#applyItemControls(null);
      }
      super._handleFocusout(evt);
    });
  }

  /**
   * Unlike the stable class, sets both tab stops before moving focus, so
   * focus handlers observe the final roving state.
   *
   * @param {HTMLElement} prev
   * @param {HTMLElement} next
   * @param {boolean} [shouldCallFocus=false]
   */
  _advanceFocus(prev, next, shouldCallFocus = false) {
    setItemTabindex(next, "0");
    setItemTabindex(
      prev,
      (this._items.sameSegment?.(prev, next) ?? true) ? "-1" : "0",
    );

    // Focus is moving within the group, so the owner proxy should stay
    // disabled (it was disabled in _handleFocusin). Just clear in case any
    // lingered.
    this._disableFocusabilityProxy();
    if (shouldCallFocus) {
      next.focus();
    }
  }

  /**
   * Item writes keep item-control bookkeeping in sync; owner writes are
   * excluded from overlapping observers.
   * @param {HTMLElement} element
   * @param {string|null} value
   */
  _writeTabindex(element, value) {
    if (element === this._owner) {
      writeTabindex(element, value);
    } else {
      setItemTabindex(element, value);
    }
  }

  // Managed writes are excluded at their source instead.
  _flush() {}
}
