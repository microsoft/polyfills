// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { BehaviorMap, BehaviorToken, DatasetName } from "./constants.js";
import { managedTabindex } from "./managed-tabindex.js";
import { createTreeWalker, getParentElement } from "./shadow-utils/index.js";

/**
 * Whether the current user agent has the `document` global object.
 *
 * @returns {boolean}
 */
export function hasDocument() {
  return typeof document !== "undefined";
}

/**
 * Whether the current user agent natively supports a focusgroup behavior.
 * Without a behavior, reports whether `focusgroup` is supported at all
 * (`document.body.focusGroup`).
 *
 * @param {BehaviorToken | null} [behavior]
 * @returns {boolean}
 */
export function supportsFocusGroup(behavior) {
  if (!hasDocument()) {
    return false;
  }
  const focusGroup = document.body.focusGroup;
  if (typeof focusGroup?.supports === "function") {
    return behavior ? focusGroup.supports(behavior) : true;
  }
  return false;
}

/**
 * Whether an owner should be left to the native implementation because the
 * user agent supports its behavior.
 *
 * @param {FocusGroupDefinition} [definition]
 * @returns {boolean}
 */
export function shouldDeferToNative(definition) {
  return supportsFocusGroup(definition?.behavior);
}

/**
 * @typedef {Object} FocusGroupDefinition
 * @property {BehaviorToken | null} [behavior]
 * @property {boolean} [wrap]
 * @property {("inline"|"block"|undefined)} [axis]
 * @property {boolean} [memory]
 */

/**
 * Splits an element's `focusgroup` attribute into its tokens.
 *
 * @param {Element} owner
 * @returns {string[]}
 */
export function tokenize(owner) {
  return (owner.getAttribute("focusgroup") ?? "").split(/\s+/).filter(Boolean);
}

/**
 * Parse a `FocusGroupDefinition` from the owner element's `focusgroup`
 * attribute according to the HTML focusgroup spec. Used by `polyfill()` to
 * configure the `FocusGroup` constructor's `options.definition`.
 *
 * The behavior is the first token that is `none` or a key of `behaviorMap`;
 * unknown tokens are ignored.
 *
 * @param {HTMLElement} owner
 * @param {Record<string, import("./constants.js").Behavior>} [behaviorMap] -
 *   Supported behaviors and their defaults.
 * @returns {FocusGroupDefinition}
 */
export function parseDefinition(owner, behaviorMap = BehaviorMap) {
  const tokens = tokenize(owner);
  const behavior =
    tokens.find(
      (token) =>
        token === BehaviorToken.NONE || Object.hasOwn(behaviorMap, token),
    ) ?? null;
  const base = behaviorMap[behavior];
  let wrap = base?.wrap ?? false;
  if (tokens.includes("wrap")) {
    wrap = true;
  } else if (tokens.includes("nowrap")) {
    wrap = false;
  }
  const hasInline = tokens.includes("inline");
  const hasBlock = tokens.includes("block");
  const axis =
    hasInline === hasBlock
      ? hasInline
        ? undefined
        : base?.axis
      : hasInline
        ? "inline"
        : "block";
  return {
    behavior,
    wrap,
    axis,
    memory: !tokens.includes("nomemory"),
  };
}

/**
 * Collects keyboard modifier and writing-direction state for directional
 * navigation.
 * @param {KeyboardEvent} event
 * @param {HTMLElement} owner
 */
export function getKeyboardNavigationContext(event, owner) {
  const { writingMode, direction } = window.getComputedStyle(owner);
  return {
    commandModified: event.ctrlKey || event.metaKey,
    optionModified: event.shiftKey || event.altKey,
    writingMode,
    vertical: !writingMode.startsWith("horizontal-"),
    rtl: direction === "rtl",
  };
}

/**
 * Resolves the logical axis ("inline"/"block") and base direction (forward/
 * backward, before writing-mode/direction reversal) for one of the four
 * arrow keys. Returns `null` for any other key. Shared by every directional
 * navigation helper so the writing-mode-aware arrow-key mapping only lives in
 * one place.
 *
 * `group` is the physical key pairing ("row" for Up/Down, "col" for
 * Left/Right) — kept distinct from `axis` because in vertical writing modes
 * the logical axis swaps (Up/Down becomes the inline axis) while the
 * reversal formula (see `isAxisReversed()`) still depends on which physical
 * pairing the key belongs to.
 *
 * @param {string} key
 * @param {boolean} vertical
 * @returns {{axis: "inline"|"block", group: "row"|"col", forward: boolean}|null}
 */
export function getArrowKeyAxis(key, vertical) {
  const map = {
    ArrowLeft: {
      axis: vertical ? "block" : "inline",
      group: "col",
      forward: false,
    },
    ArrowRight: {
      axis: vertical ? "block" : "inline",
      group: "col",
      forward: true,
    },
    ArrowUp: {
      axis: vertical ? "inline" : "block",
      group: "row",
      forward: false,
    },
    ArrowDown: {
      axis: vertical ? "inline" : "block",
      group: "row",
      forward: true,
    },
  };
  return map[key] ?? null;
}

/**
 * Whether the given physical key pairing's direction is reversed given the
 * writing mode and direction. See `getArrowKeyAxis()` for `group`.
 *
 * @param {"row"|"col"} group
 * @param {string} writingMode
 * @param {boolean} vertical
 * @param {boolean} rtl
 * @returns {boolean}
 */
export function isAxisReversed(group, writingMode, vertical, rtl) {
  if (group === "col") {
    return vertical ? writingMode.endsWith("-rl") !== rtl : rtl;
  }
  return vertical && rtl;
}

/**
 * Generate a page-wide unique ID for a focusgroup.
 * @returns {string}
 */
let focusgroupCount = 0;
export function generateUniqueId() {
  return String(focusgroupCount++);
}

/**
 * HTML integer parsing accepts an optional sign and a leading digit sequence,
 * not JavaScript number syntax (hex, exponents, or whitespace-only zero).
 * Out-of-range values use the element's default tabindex.
 * @param {string|null} value
 * @returns {number|null}
 */
export function parseTabIndex(value) {
  const digits = value?.match(/^[\t\n\f\r ]*([+-]?\d+)/)?.[1];
  if (digits === undefined) {
    return null;
  }
  const parsed = Number(digits);
  return parsed >= -2147483648 && parsed <= 2147483647 ? parsed : null;
}

/**
 * Resolve an authored tabindex without mutating a currently suppressed node.
 * @param {HTMLElement} element
 * @param {string|null} authored
 */
function unsuppressedTabIndex(element, authored) {
  return (
    parseTabIndex(authored) ??
    (NATIVE_TABBABLE.has(element.localName) ||
    (isLink(element) && element.hasAttribute("href"))
      ? 0
      : -1)
  );
}

// Tag checks instead of `matches()`: these run for every element in an owner
// on each reconciliation, where selector matching dominated the profile.
const NATIVE_TABBABLE = new Set([
  "button",
  "input",
  "select",
  "textarea",
  "summary",
  "iframe",
  "object",
  "embed",
]);

/** @param {Element} element */
function isLink(element) {
  return element.localName === "a" || element.localName === "area";
}

/** @param {Element} element */
function isMedia(element) {
  return element.localName === "audio" || element.localName === "video";
}

/**
 * Whether the given element is keyboard focusable (tabbable).
 *
 * @param {HTMLElement} element
 * @param {HTMLElement=} owner
 * @param {boolean=} ignorePolyfillTabindex
 * @param {string|null} [authoredTabindex] - Test an unsuppressed tabindex;
 *   null tests implicit native focusability while a control is suppressed.
 * @returns {boolean}
 */
export function isKeyboardFocusable(
  element,
  owner,
  ignorePolyfillTabindex = false,
  authoredTabindex = undefined,
) {
  // An enclosing owner may hold this element at -1 while its item is
  // inactive; judge it by the tabindex it would otherwise have.
  // null is meaningful (no authored attribute), so only fill in undefined.
  if (authoredTabindex === undefined) {
    authoredTabindex = managedTabindex(element);
  }
  let tabIndex = element.tabIndex;
  if (authoredTabindex !== undefined) {
    tabIndex = unsuppressedTabIndex(element, authoredTabindex);
  }
  return (
    // Is content editable
    (element.isContentEditable ||
      // A media element with controls, this check is necessary because
      // `tabIndex` is `-1` in WebKit in this case
      (isMedia(element) && element.hasAttribute("controls")) ||
      // Is tabbable
      tabIndex > -1 ||
      (ignorePolyfillTabindex &&
        element.hasAttribute(DatasetName.AUTHOR_TABINDEX) &&
        element.getAttribute(DatasetName.AUTHOR_TABINDEX) !== "none" &&
        unsuppressedTabIndex(
          element,
          element.getAttribute(DatasetName.AUTHOR_TABINDEX),
        ) > -1)) &&
    !(
      // Not disabled
      (
        element.disabled ||
        element.hasAttribute("disabled") ||
        // Not an anchor or area without href
        (isLink(element) && !element.hasAttribute("href")) ||
        // Not inert
        element.inert ||
        // Not hidden
        !checkVisibility(element, owner) ||
        // Not a media element without controls
        (isMedia(element) && !element.hasAttribute("controls")) ||
        // Has not been assigned a tabindex by the polyfill
        (!ignorePolyfillTabindex &&
          element.hasAttribute(DatasetName.AUTHOR_TABINDEX))
      )
    )
  );
}

/**
 * Gets the navigation direction (“forward” or “backward”) based on:
 *
 * - The key that the user just pressed
 * - The owner element’s writing mode and direction
 * - The current focus group’s directional limit (“inline”, “block”, none)
 *
 * @param {KeyboardEvent} event - The keyboard event object.
 * @param {HTMLElement} owner - The owner element.
 * @param {("inline" | "block" | undefined)} axis - The directional limitation.
 * @returns {("forward" | "backward" | "start" | "end" | null)} Returns `null`
 *     if there shouldn’t be navigation, e.g. when directional limit applies.
 */
export function getNavigationDirection(event, owner, axis) {
  if (isKeyConflictElement(event.composedPath()[0])) {
    return event.key === "Tab"
      ? event.shiftKey
        ? "backward"
        : "forward"
      : null;
  }

  const { commandModified, optionModified, writingMode, vertical, rtl } =
    getKeyboardNavigationContext(event, owner);

  if (optionModified || commandModified) {
    return null;
  }

  if (event.key === "Home") {
    return "start";
  }
  if (event.key === "End") {
    return "end";
  }

  const action = getArrowKeyAxis(event.key, vertical);
  if (!action || (axis && action.axis !== axis)) {
    return null;
  }

  const reversed = isAxisReversed(action.group, writingMode, vertical, rtl);
  const forward = reversed ? !action.forward : action.forward;
  return forward ? "forward" : "backward";
}

/**
 * Whether a given element has keyboard conflicts with navigation keys, in which
 * case they should be considered as segmentors.
 *
 * @param {HTMLElement} element
 * @returns {boolean}
 */
export function isKeyConflictElement(el) {
  return (
    el?.nodeType === Node.ELEMENT_NODE &&
    // Is an editable form element
    ((["INPUT", "TEXTAREA", "SELECT"].includes(el.nodeName) &&
      !["checkbox", "radio"].includes(el.getAttribute("type"))) ||
      // Is content editable
      el.isContentEditable ||
      // Scrollable and scroll direction aligns with the direction limit
      // TODO
      // Element with preventDefault() on arrow keys
      (["AUDIO", "VIDEO"].includes(el.nodeName) &&
        el.hasAttribute("controls")) ||
      // iframes and object
      ["IFRAME", "OBJECT"].includes(el.nodeName))
  );
}

/**
 * Whether a nested focusgroup element creates a segment boundary.
 *
 * A segmentor is:
 * - A focusable element with focusgroup="none" (opted-out tab stop), or
 * - A non-focusable nested focusgroup whose subtree contains focusable
 *   elements (the subtree is an independent tab stop)
 *
 * @param {HTMLElement} element
 * @param {HTMLElement=} owner
 * @returns {boolean}
 */
export function isSegmentor(element, owner) {
  if (!checkVisibility(element)) {
    return false;
  }
  if (isKeyboardFocusable(element, owner)) {
    return element.getAttribute("focusgroup").includes(BehaviorToken.NONE);
  }
  const walker = createTreeWalker(document, element, NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    if (
      walker.currentNode !== element &&
      isKeyboardFocusable(walker.currentNode, owner, true)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * A light-weight, non-comprehensive ponyfill for `Element.checkVisibility()`.
 * @see https://developer.mozilla.org/en-US/docs/Web/API/Element/checkVisibility
 * @param {HTMLElement} element - The element whose visibility to check.
 * @param {HTMLElement=} ancestor - An element in the ancestry chain of
 *     `element`. When provided, walk up from `element` to `ancestor`
 *     (inclusive) checking `visibility` and `content-visibility` on ancestors.
 *     When omitted, only `element` itself is checked.
 * @returns {boolean}
 */
export function checkVisibility(element, ancestor) {
  if ("checkVisibility" in Element.prototype) {
    return element.checkVisibility({
      visibilityProperty: true,
      contentVisibilityAuto: true,
    });
  }

  if (element.getClientRects().length === 0) {
    return false;
  }

  // Walk the ancestry chain checking two properties:
  // - `visibility: hidden/collapse` — hides the element itself, so check from
  //   `element` upward.
  // - `content-visibility: hidden` — hides an element's *content* (descendants,
  //   not itself), so check from `element`'s parent upward.
  let current = element;
  while (current) {
    const { visibility, contentVisibility } = window.getComputedStyle(current);
    if (["hidden", "collapse"].includes(visibility)) {
      return false;
    }
    if (current !== element && contentVisibility === "hidden") {
      return false;
    }
    if (!ancestor || current === ancestor) {
      break;
    }
    current = getParentElement(current);
  }

  return true;
}

/**
 * Infer or clear the ARIA role on a focusgroup element.
 *
 * Looks up the role from RoleMap for the given behavior and kind.
 * Sets the role if the element has no author-defined role (or already has an
 * inferred one). Clears a previously inferred role when the behavior has no
 * mapped role for that kind.
 *
 * @param {HTMLElement} element
 * @param {string} behavior - The focusgroup behavior token.
 * @param {"owner" | "child"} kind - Which role to look up from RoleMap.
 * @param {Record<string, import("./constants.js").Behavior>} [behaviorMap] -
 *   Supported behaviors and their roles.
 */
export function inferRole(element, behavior, kind, behaviorMap = BehaviorMap) {
  const inferredKind = element.getAttribute(DatasetName.INFERRED_ROLE);
  if (kind === "child") {
    const ownBehavior = parseDefinition(element, behaviorMap).behavior;
    if (
      inferredKind === "owner" ||
      (ownBehavior && ownBehavior !== BehaviorToken.NONE)
    ) {
      return;
    }
  }
  const cfg = behaviorMap[behavior];
  const mappedRole = kind === "owner" ? cfg?.ownerRole : cfg?.childRole;
  const genericTag =
    ["DIV", "SPAN"].includes(element.nodeName) ||
    element.nodeName.includes("-");
  const allowRoleInferring =
    hasGenericRole(element) ||
    // Repeated decoration must not mistake our own role for authored semantics.
    (genericTag && element.hasAttribute(DatasetName.INFERRED_ROLE)) ||
    // Native inference on generic tags can disappear when we rove tabindex.
    (["DIV", "SPAN"].includes(element.nodeName) &&
      element.computedRole === mappedRole) ||
    // Only mapped roles permitted on buttons by ARIA in HTML.
    (kind === "child" &&
      element.nodeName === "BUTTON" &&
      ["tab", "radio", "option", "menuitem"].includes(mappedRole));
  const role = allowRoleInferring ? mappedRole : undefined;

  if (role) {
    if (
      !element.hasAttribute("role") ||
      element.hasAttribute(DatasetName.INFERRED_ROLE)
    ) {
      element.setAttribute("role", role);
      element.setAttribute(DatasetName.INFERRED_ROLE, kind);
    }
  } else if (element.hasAttribute(DatasetName.INFERRED_ROLE)) {
    element.removeAttribute("role");
    element.removeAttribute(DatasetName.INFERRED_ROLE);
  }
}

/**
 * Whether the given element has a ARIA `generic` role.
 * NOTE: This function leverages a non-Baseline property, `computedRole`, and
 * falls back to only check if the given element is a `<div>`, a `<span>`, or a
 * custom element, which is far from comprehensive, but it should cover most of
 * the use cases and maintain reasonable performance. For a comprehensive list
 * of HTML elements with a `generic` role, see:
 * https://www.w3.org/TR/html-aria/#docconformance
 *
 * @param {HTMLElement} element
 * @returns {boolean}
 */
export function hasGenericRole(element) {
  if ("computedRole" in HTMLElement.prototype) {
    return element.computedRole === "generic";
  }
  return (
    ["DIV", "SPAN"].includes(element.nodeName) || element.nodeName.includes("-")
  );
}
