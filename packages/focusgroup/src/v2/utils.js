// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// Unstable Focusgroup V2 parsing, native-deferral policy and helpers. Only
// `src/v2/index.js` reaches this module.

import {
  getArrowKeyAxis,
  getKeyboardNavigationContext,
  isAxisReversed,
  parseDefinition,
  parseTabIndex,
  supportsFocusGroup,
  tokenize,
} from "../utils.js";
import { V2BehaviorMap, V2BehaviorToken } from "./constants.js";

/**
 * A V1 `FocusGroupDefinition` plus the unstable V2 modifiers.
 *
 * @typedef {Object} V2FocusGroupDefinition
 * @property {V2BehaviorToken | null} [behavior]
 * @property {boolean} [wrap]
 * @property {("inline"|"block"|undefined)} [axis]
 * @property {boolean} [memory]
 * @property {boolean} [itemcontrols]
 * @property {boolean} [noitemcontrols]
 * @property {("none"|"wrap"|"flow")} [rowEdge]
 * @property {("none"|"wrap"|"flow")} [colEdge]
 * @property {boolean} [manual]
 */

/**
 * Whether a definition uses any V2 surface: the `feed` or `grid` behaviors, or
 * the `itemcontrols` / `noitemcontrols` modifiers.
 *
 * @param {V2FocusGroupDefinition} [definition]
 * @returns {boolean}
 */
export function hasV2Tokens(definition) {
  const { behavior, itemcontrols, noitemcontrols } = definition ?? {};
  return (
    behavior === V2BehaviorToken.GRID ||
    behavior === V2BehaviorToken.FEED ||
    !!itemcontrols ||
    !!noitemcontrols
  );
}

/**
 * V2 is still an early-stage, unstable explainer/spec: the shape of the
 * attribute and its behaviors can still change before any browser ships a
 * matching implementation. If the polyfill deferred to a native
 * implementation whenever one exists, sites could get caught in a
 * compatibility trap — a browser could ship a V2 implementation that matches
 * an older iteration of the spec than the one the polyfill (and the site)
 * has moved on to, silently changing behavior underneath the site once the
 * polyfill defers to it.
 *
 * To avoid that, usage of V2 behaviors is unconditionally polyfilled by
 * default, regardless of native support, until there's confidence the API
 * shape has stabilized (e.g. once a browser ships it). Authors can opt back
 * into deferring to a native implementation — e.g. for an origin trial, demo
 * site, or test that needs to exercise the native behavior — by setting
 * `globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__` to `true`.
 *
 * The V2 `itemcontrols` and `noitemcontrols` modifiers follow the same rule on
 * any behavior, so `toolbar itemcontrols` and `feed` behave consistently on
 * the same page.
 *
 * @param {V2FocusGroupDefinition} [definition]
 * @returns {boolean}
 */
export function shouldPolyfillV2(definition) {
  return (
    hasV2Tokens(definition) &&
    !globalThis?.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__
  );
}

/**
 * Whether an owner should be left to the native implementation: it uses no
 * force-polyfilled V2 surface, its behavior is natively supported, and every
 * modifier that changes its semantics is natively supported too. With native
 * V2 allowed, `noitemcontrols` only matters when the user agent could
 * otherwise apply `itemcontrols`.
 *
 * @param {V2FocusGroupDefinition} [definition]
 * @returns {boolean}
 */
export function shouldDeferToNativeV2(definition) {
  const { behavior, itemcontrols, noitemcontrols } = definition ?? {};
  return (
    !shouldPolyfillV2(definition) &&
    supportsFocusGroup(behavior) &&
    (!itemcontrols || supportsFocusGroup("itemcontrols")) &&
    (!noitemcontrols ||
      !supportsFocusGroup("itemcontrols") ||
      supportsFocusGroup("noitemcontrols"))
  );
}

/**
 * Parse a `V2FocusGroupDefinition` from the owner element's `focusgroup`
 * attribute: the V1 definition plus the `feed`/`grid` behaviors, the
 * `itemcontrols`/`noitemcontrols` modifiers and the grid edge modifiers.
 *
 * @param {HTMLElement} owner
 * @returns {V2FocusGroupDefinition}
 */
export function parseV2Definition(owner) {
  /** @type {V2FocusGroupDefinition} */
  const definition = parseDefinition(owner, V2BehaviorMap);
  const tokens = tokenize(owner);
  const noitemcontrols = tokens.includes("noitemcontrols");
  definition.itemcontrols =
    !noitemcontrols &&
    (tokens.includes("itemcontrols") ||
      (V2BehaviorMap[definition.behavior]?.itemControls ?? false));
  definition.noitemcontrols = noitemcontrols;
  if (definition.behavior === V2BehaviorToken.GRID) {
    const resolveEdge = (wrapToken, flowToken) => {
      const hasWrap = tokens.includes(wrapToken) || tokens.includes("wrap");
      const hasFlow = tokens.includes(flowToken) || tokens.includes("flow");
      if (tokens.includes("nowrap") || (hasWrap && hasFlow)) {
        return "none";
      }
      return hasWrap ? "wrap" : hasFlow ? "flow" : "none";
    };
    definition.manual = tokens.includes("manual");
    definition.rowEdge = resolveEdge("rowwrap", "rowflow");
    definition.colEdge = resolveEdge("colwrap", "colflow");
  }
  return definition;
}

/**
 * @typedef {(
 *   "grid-start" | "grid-end" | "row-start" | "row-end" |
 *   "inline-forward" | "inline-backward" |
 *   "block-forward" | "block-backward"
 * )} GridNavigationDirection
 */

/**
 * Returns a grid operation for a directional key, accounting for writing mode
 * and direction.
 * @param {KeyboardEvent} event
 * @param {HTMLElement} owner
 * @returns {GridNavigationDirection|null}
 */
export function getGridNavigationDirection(event, owner) {
  const { commandModified, optionModified, writingMode, vertical, rtl } =
    getKeyboardNavigationContext(event, owner);
  if (commandModified && !optionModified && !(event.ctrlKey && event.metaKey)) {
    return event.key === "Home"
      ? "grid-start"
      : event.key === "End"
        ? "grid-end"
        : null;
  }
  if (optionModified || event.metaKey) {
    return null;
  }
  if (event.key === "Home") {
    return "row-start";
  }
  if (event.key === "End") {
    return "row-end";
  }
  const action = getArrowKeyAxis(event.key, vertical);
  if (!action) {
    return null;
  }
  const reversed = isAxisReversed(action.group, writingMode, vertical, rtl);
  const forward = reversed ? !action.forward : action.forward;
  return `${action.axis}-${forward ? "forward" : "backward"}`;
}

/**
 * @param {HTMLElement} element
 * @param {string|null} [authored]
 */
export function hasNegativeTabIndex(element, authored) {
  return (
    (parseTabIndex(
      authored === undefined ? element.getAttribute("tabindex") : authored,
    ) ?? 0) < 0
  );
}

/** @type {string|undefined} */
let topLayerSelector;

/**
 * Whether the element is a modal dialog or an open popover. Pseudo-classes the
 * engine doesn't support are skipped, since an unsupported selector would make
 * `matches()` throw (e.g. `:popover-open` before Safari 17 / Firefox 125).
 *
 * Called for every ancestor during item-control discovery, so only the
 * elements that can match (dialogs, popovers and the fullscreen element, which
 * `:modal` also matches) pay for selector matching.
 *
 * @param {Element} element
 * @returns {boolean}
 */
export function isTopLayer(element) {
  if (
    element.localName !== "dialog" &&
    !element.hasAttribute?.("popover") &&
    !(
      element.ownerDocument?.fullscreenElement &&
      /** @type {Document|ShadowRoot} */ (element.getRootNode())
        .fullscreenElement === element
    )
  ) {
    return false;
  }
  topLayerSelector ??= [":modal", ":popover-open"]
    .filter((selector) => {
      try {
        element.matches(selector);
        return true;
      } catch {
        return false;
      }
    })
    .join();
  return !!topLayerSelector && !!element.matches?.(topLayerSelector);
}
