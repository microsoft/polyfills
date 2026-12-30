// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { BehaviorToken, DatasetName } from "./constants.js";
import { flushAllObservers } from "./observer-registry.js";
import { nodeContains } from "./shadow-utils/index.js";
import { getNavigationDirection, supportsFocusGroup } from "./utils.js";

/**
 * @import {
 *   FocusGroupItemCollection,
 *   FocusGroupOptions,
 *   FocusGroupUpdateInfo,
 * } from "./focusgroup-items.js"
 * @import {FocusGroupDefinition} from "./utils.js"
 */

export class FocusGroup {
  /**
   * The focus group owner element.
   * @type {HTMLElement!}
   * @protected
   */
  _owner;

  /**
   * The items collection — exposes the focus group's items and answers
   * queries about them. Reconciliation is triggered externally via
   * `FocusGroup#update()`.
   * @type {FocusGroupItemCollection}
   * @protected
   */
  _items;

  /**
   * The focus group behavior.
   * @type {BehaviorToken | null}
   * @protected
   */
  _behavior = null;

  /**
   * The focus group navigation axis limitation.
   * @type {("inline" | "block" | undefined)}
   * @protected
   */
  _axis = undefined;

  /**
   * Whether the focus group wraps. Defaults to `false`.
   * @type {boolean}
   * @protected
   */
  _wrap = false;

  /**
   * Whether the focus group remembers the previously focused element.
   * Defaults to `true`.
   * @type {boolean}
   * @protected
   */
  _memory = true;

  /**
   * The focus group start element (initial tab stop after decoration).
   * @type {HTMLElement}
   * @protected
   */
  _start;

  /**
   * The current item — the most recently focused item within the group.
   * Serves as the keyboard-navigation cursor while focus is inside, and (in
   * memory mode) as the tab stop to restore on re-entry. Updated by
   * `_handleFocusin`, plus directly by `_handleKeydown` for shadow-internal
   * navigation (where focus events don't cross the shadow boundary).
   * Cleared in nomemory mode on focusout and when validation fails after
   * re-decoration.
   * @type {HTMLElement|null}
   * @protected
   */
  _current = null;

  /**
   * Whether the owner currently has `tabindex=0` set as a Tab-entry proxy so
   * sequential focus navigation can reach a tab stop inside a shadow root.
   * @type {boolean}
   * @protected
   */
  _ownerIsProxy = false;

  /**
   * The owner's original `tabindex` attribute value (or `null` if it had no
   * `tabindex`), saved before the polyfill sets `tabindex=0` for proxy duty.
   * @type {string|null}
   * @protected
   */
  _ownerTabindexBeforeProxy = null;

  /**
   * The abort controller for when `disconnect()` is called.
   * @type {AbortController}
   * @protected
   */
  _abort = new AbortController();

  /**
   * Optional owner-decoration hook injected via `options.decorateOwner`.
   * Called with `(owner, behavior)` on decoration and `(owner, null)` on
   * undecoration. When absent, no owner decoration happens.
   * @type {((element: HTMLElement, behavior: BehaviorToken|null) => void) | undefined}
   * @protected
   */
  _decorateOwner;

  /**
   * Optional item-decoration hook injected via `options.decorateItem`.
   * Called with `(item, behavior)` on decoration and `(item, null)` on
   * undecoration. When absent, no item decoration happens.
   * @type {((element: HTMLElement, behavior: BehaviorToken|null) => void) | undefined}
   * @protected
   */
  _decorateItem;

  /**
   * @param {HTMLElement!} owner - The focus group owner element.
   * @param {FocusGroupItemCollection} items - The items collection providing
   *     item discovery and queries.
   * @param {FocusGroupOptions} [options]
   */
  constructor(owner, items, options = {}) {
    if (!owner || supportsFocusGroup()) {
      return;
    }

    this._connect(owner, items, options);
  }

  /**
   * Decorates the group and starts handling its focus and keyboard events.
   * @protected
   * @param {HTMLElement!} owner
   * @param {FocusGroupItemCollection} items
   * @param {FocusGroupOptions} options
   */
  _connect(owner, items, options) {
    this._owner = owner;
    this._items = items;
    this._decorateOwner = options.decorateOwner;
    this._decorateItem = options.decorateItem;

    this._updateDefinition(options.definition);
    this._decorate();

    const opts = { signal: this._abort.signal };
    this._owner.addEventListener(
      "keydown",
      this._handleKeydown.bind(this),
      opts,
    );
    this._owner.addEventListener(
      "focusin",
      this._handleFocusin.bind(this),
      opts,
    );
    this._owner.addEventListener(
      "focusout",
      this._handleFocusout.bind(this),
      opts,
    );
  }

  /**
   * Tears down the focus group: disables the owner proxy, removes all event
   * listeners (via the abort signal), then disconnects the items collection
   * if it supports it.
   *
   * Ordering matters: owner-proxy teardown can trigger `flushAllObservers()`,
   * which expects the items' observer to still be in the global registry.
   * The items' own `disconnect()` is therefore called last.
   *
   * NOTE: This method does not undecorate the elements. Call it only after
   * the focusgroup owner has been removed from the DOM.
   */
  disconnect() {
    this._disableFocusabilityProxy();
    this._abort.abort();
    this._items?.disconnect?.();
    this._owner = null;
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

    if (info.definition !== undefined) {
      this._updateDefinition(info.definition);
      this._decorateOwner?.(this._owner, this._behavior);
    }

    if (info.authorTabindexChanges) {
      for (const el of info.authorTabindexChanges) {
        el.setAttribute(
          DatasetName.AUTHOR_TABINDEX,
          el.getAttribute("tabindex") ?? "none",
        );
      }
    }

    this._undecorateItems();
    this._decorateItems();
  }

  /** @protected */
  _decorate() {
    this._decorateOwner?.(this._owner, this._behavior);
    this._decorateItems();
  }

  /**
   * @protected
   * @param {FocusGroupDefinition} [def]
   */
  _updateDefinition(def) {
    this._behavior = def?.behavior ?? null;
    this._wrap = def?.wrap ?? false;
    this._axis = def?.axis;
    this._memory = def?.memory ?? true;
    if (!this._memory) {
      this._current = null;
    }
  }

  /** @protected */
  _decorateItems() {
    if (!this._behavior || this._behavior === BehaviorToken.NONE) {
      this._undecorateItems();
      return;
    }

    this._items.decorate?.();
    this._itemsDecorated();

    for (const { element, segmentBoundary } of this._items.items()) {
      this._decorateElement(element, segmentBoundary);
    }

    if (
      !this._current?.isConnected ||
      !(
        this._items.isItem?.(this._current) ??
        this._items.contains(this._current)
      )
    ) {
      this._current = null;
    }

    const startItem = this._startItem();

    if (startItem) {
      this._writeTabindex(startItem, "0");
      this._start = startItem;
      this._disableFocusabilityProxy();
      this._enableFocusabilityProxy(startItem);
    }

    this._items.flush?.();
  }

  /** Called after the collection marks its items. @protected */
  _itemsDecorated() {}

  /**
   * @protected
   * @param {HTMLElement} element
   * @param {boolean} segmentBoundary
   */
  _decorateElement(element, segmentBoundary) {
    // Set role
    this._decorateItem?.(element, this._behavior);

    // Set tabindex
    element.setAttribute(
      DatasetName.AUTHOR_TABINDEX,
      this._authorTabindex(element) ?? "none",
    );
    this._writeTabindex(element, segmentBoundary ? "0" : "-1");
  }

  /**
   * The author `tabindex` to save before decorating `element`.
   * @protected
   * @param {HTMLElement} element
   * @returns {string|null}
   */
  _authorTabindex(element) {
    return element.getAttribute("tabindex");
  }

  /**
   * The item that becomes the tab stop after decoration.
   * @protected
   * @returns {HTMLElement|null}
   */
  _startItem() {
    return this._current ?? this._items.start ?? this._items.first?.() ?? null;
  }

  /** @protected */
  _undecorateItems() {
    this._disableFocusabilityProxy();

    let undecorated = false;

    for (const element of this._decoratedElements()) {
      undecorated = true;

      // Restore role
      this._decorateItem?.(element, null);

      this._restoreTabindex(element);
    }

    this._items.undecorate?.();

    if (undecorated) {
      this._items.flush?.();
    }
  }

  /**
   * @protected
   * @returns {Iterable<HTMLElement>}
   */
  *_decoratedElements() {
    for (const { element } of this._items.items()) {
      yield element;
    }
  }

  /**
   * @protected
   * @param {HTMLElement} element
   */
  _restoreTabindex(element) {
    const authorTabIndex = element.getAttribute(DatasetName.AUTHOR_TABINDEX);
    if (authorTabIndex) {
      this._writeTabindex(
        element,
        authorTabIndex === "none" ? null : authorTabIndex,
      );
      element.removeAttribute(DatasetName.AUTHOR_TABINDEX);
    }
  }

  /**
   * @protected
   * @param {KeyboardEvent} evt
   */
  _handleKeydown(evt) {
    const current = evt.composedPath()[0];

    if (evt.defaultPrevented || current === this._owner) {
      return;
    }

    // Only handle events targeted at our own items. The collection's
    // candidacy filter excludes opted-out subtrees and items owned by
    // nested focusgroups (via an ancestor walk), so this guard alone
    // prevents nested-group double-handling — no `stopPropagation` needed,
    // which keeps author event delegation working. `contains()` is
    // intentionally lax so that untraversable (`tabindex=-1`) items still
    // count as ours when focused.
    if (!this._items.contains(current)) {
      return;
    }

    const target = this._navigate(evt, current);

    if (target && target !== current) {
      this._moveFocus(current, target);
      evt.preventDefault();
    }
  }

  /**
   * @protected
   * @param {KeyboardEvent} evt
   * @param {HTMLElement} current
   * @returns {HTMLElement|null|undefined}
   */
  _navigate(evt, current) {
    let target;

    switch (getNavigationDirection(evt, current, this._axis)) {
      case "start":
        target = this._items.first();
        break;
      case "end":
        target = this._items.last();
        break;
      case "forward":
        target = this._items.next(current);
        if (!target && this._wrap) {
          target = this._items.first();
        }
        break;
      case "backward":
        target = this._items.previous(current);
        if (!target && this._wrap) {
          target = this._items.last();
        }
        break;
    }

    return target;
  }

  /**
   * @protected
   * @param {HTMLElement} current
   * @param {HTMLElement} target
   */
  _moveFocus(current, target) {
    this._advanceFocus(current, target, true);
    // Focus events don't cross shadow boundaries for moves within the
    // same shadow tree, so update _current directly here.
    this._current = target;
  }

  /**
   * @protected
   * @param {FocusEvent} evt
   */
  _handleFocusin(evt) {
    const target = evt.composedPath()[0];

    // When the owner is acting as a Tab-entry proxy, redirect focus to the
    // actual tab stop and disable the proxy so it doesn't create an extra stop.
    if (
      target === this._owner &&
      this._ownerIsProxy &&
      (!evt.relatedTarget || !nodeContains(this._owner, evt.relatedTarget))
    ) {
      const tabStop = this._current || this._start;
      this._disableFocusabilityProxy();
      if (tabStop) {
        tabStop.focus();
      }
      evt.stopPropagation();
      return;
    }

    this._focusItem(target, evt);
  }

  /**
   * Handles focus moving to `target`.
   * @protected
   * @param {HTMLElement} target
   * @param {FocusEvent} [evt] - The focus event, for subclasses.
   */
  // biome-ignore lint/correctness/noUnusedFunctionParameters: Used by subclasses.
  _focusItem(target, evt) {
    if (!this._items.contains(target)) {
      return;
    }

    // Once focus is inside the group, disable the owner proxy so it doesn't
    // create an extra Tab stop when the user Shift+Tabs out.
    if (this._ownerIsProxy) {
      this._disableFocusabilityProxy();
    }

    const prev = this._current;
    this._current = target;

    if (prev === target) {
      return;
    }

    if (target.tabIndex < 0) {
      const transferFrom = prev ?? this._start;
      if (transferFrom) {
        this._advanceFocus(transferFrom, target);
      }
    }
  }

  /**
   * @protected
   * @param {FocusEvent} evt
   */
  _handleFocusout(evt) {
    const focusLeavingGroup =
      !evt.relatedTarget || !nodeContains(this._owner, evt.relatedTarget);

    // When focus leaves the group, re-enable the owner as a Tab-entry proxy
    // so Tab can re-enter the group to reach the tab stop.
    if (focusLeavingGroup) {
      const tabStop = this._memory ? this._current || this._start : this._start;
      if (tabStop) {
        this._enableFocusabilityProxy(tabStop);
      }
    }

    if (
      (evt.relatedTarget && nodeContains(this._owner, evt.relatedTarget)) ||
      this._memory ||
      !this._start
    ) {
      return;
    }

    // In nomemory mode, focus leaving the group resets the tab stop back to
    // the start (focusgroupstart or first item). Reset tabindex on currently-
    // decorated items and re-establish the start, without doing a full
    // undecorate+decorate cycle — the latter churns the owner proxy tabindex
    // synchronously inside focusout, which can race with the browser's
    // tab-target resolution and pull focus back to the owner proxy.
    const prev = this._current;

    this._current = null;

    const nextStart = this._items.start ?? this._items.first?.() ?? null;

    if (prev !== this._start || nextStart !== this._start) {
      for (const { element, segmentBoundary } of this._items.items()) {
        this._writeTabindex(element, segmentBoundary ? "0" : "-1");
      }

      if (nextStart) {
        this._writeTabindex(nextStart, "0");
        this._start = nextStart;
      }

      this._items.flush?.();
    }
  }

  /**
   * If the tab stop is inside a shadow DOM, sets `tabindex=0` on the
   * focusgroup owner so the browser's Tab navigation can land on it, at
   * which point `_handleFocusin` will redirect focus to the real tab stop.
   * @param {HTMLElement} tabStop - The actual focusable tab stop element.
   * @protected
   */
  _enableFocusabilityProxy(tabStop) {
    const rootNode = (tabStop.assignedSlot ?? tabStop).getRootNode();
    const hasFocusableHost =
      rootNode instanceof ShadowRoot &&
      rootNode.host.hasAttribute(DatasetName.AUTHOR_TABINDEX);

    if (this._ownerIsProxy || !hasFocusableHost) {
      return;
    }

    this._ownerTabindexBeforeProxy = this._owner.getAttribute("tabindex");
    this._writeTabindex(this._owner, "0");
    this._ownerIsProxy = true;

    this._flush();
  }

  /**
   * Undoes `_enableFocusabilityProxy`.
   * @protected
   */
  _disableFocusabilityProxy() {
    if (!this._ownerIsProxy) {
      return;
    }

    this._writeTabindex(this._owner, this._ownerTabindexBeforeProxy);

    this._ownerIsProxy = false;
    this._ownerTabindexBeforeProxy = null;
    this._items.flush?.();

    this._flush();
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
   * @protected
   */
  _advanceFocus(prev, next, shouldCallFocus = false) {
    this._writeTabindex(next, "0");
    if (shouldCallFocus) {
      next.focus();
    }
    this._writeTabindex(
      prev,
      (this._items.sameSegment?.(prev, next) ?? true) ? "-1" : "0",
    );

    // Focus is moving within the group, so the owner proxy should stay
    // disabled (it was disabled in _handleFocusin). Just clear in case any
    // lingered.
    this._disableFocusabilityProxy();

    this._flush();
  }

  /**
   * Writes a `tabindex` attribute, or removes it when `value` is `null`.
   * @protected
   * @param {HTMLElement} element
   * @param {string|null} value
   */
  _writeTabindex(element, value) {
    if (value === null) {
      element.removeAttribute("tabindex");
    } else {
      element.setAttribute("tabindex", value);
    }
  }

  /**
   * Discards observer records caused by the polyfill's own writes.
   * @protected
   */
  _flush() {
    flushAllObservers();
  }
}
