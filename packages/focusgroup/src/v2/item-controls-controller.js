// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// Unstable Focusgroup V2 behavior layered on the core `FocusGroup`: the
// `itemcontrols` filter and grid cell association. Only `src/v2/index.js`
// reaches this module.

import { state } from "../global-state.js";
import { applyTabindex, effectiveTabindex } from "../managed-tabindex.js";
import { captureObservers } from "../observer-registry.js";
import { nodeContains } from "../shadow-utils/index.js";
import { V2BehaviorToken } from "./constants.js";

/**
 * @import {FocusGroupController, FocusGroupHost} from "../focusgroup.js"
 * @import {FocusGroupItemCollection} from "./types.js"
 * @import {V2FocusGroupDefinition} from "./utils.js"
 */

const controls = state.c;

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

function setControlActive(element, owner, active) {
  let entry = controls.get(element);
  // Rebuilds reapply every control; skip those whose state and DOM value are
  // already current.
  if (
    entry?.owners.get(owner) === active &&
    element.getAttribute("tabindex") === effectiveTabindex(entry)
  ) {
    return;
  }
  captureObservers(element);
  if (!entry) {
    entry = { tabindex: element.getAttribute("tabindex"), owners: new Map() };
    controls.set(element, entry);
  }
  entry.owners.set(owner, active);
  applyTabindex(element, entry);
}

function releaseControl(element, owner) {
  captureObservers(element);
  const entry = controls.get(element);
  if (!entry) {
    return;
  }
  entry.owners.delete(owner);
  applyTabindex(element, entry);
  if (!entry.owners.size) {
    controls.delete(element);
  }
}

/**
 * Creates the controller that applies `itemcontrols` filtering and grid cell
 * association for one `FocusGroup`. The controller is the identity under
 * which nested controls are suppressed in the shared registry (`state.c`).
 *
 * @param {FocusGroupHost} host
 * @returns {FocusGroupController}
 */
export function createItemControlsController(host) {
  const { owner } = host;
  const items = /** @type {() => FocusGroupItemCollection} */ (host.items);
  const definition = /** @type {() => V2FocusGroupDefinition} */ (
    host.definition
  );
  const tabDirection = trackTabDirection(owner.ownerDocument);

  /**
   * Sequentially eligible nested content and its owner-relative item.
   * @type {Map<HTMLElement, HTMLElement>}
   */
  let itemControls = new Map();

  /**
   * Controls grouped by their item, so a focus move only touches the
   * controls of the previously and newly active items.
   * @type {Map<HTMLElement, HTMLElement[]>}
   */
  let controlsByItem = new Map();

  const isGrid = () => definition().behavior === V2BehaviorToken.GRID;

  /** @type {FocusGroupController} */
  const controller = {
    itemFor(target) {
      return (
        (definition().itemcontrols
          ? (items().controls?.itemForNode(target) ?? null)
          : null) ??
        (isGrid() && items().contains(target)
          ? items().itemForNode?.(target)
          : null)
      );
    },

    // A grid source can be a non-item node inside a cell; its cell target
    // holds the tab stop and is the one to demote.
    sourceFor(current) {
      return isGrid() && !items().isItem?.(current)
        ? (items().itemForNode?.(current) ?? current)
        : current;
    },

    attach() {
      const discovered = items().controls;
      if (!definition().itemcontrols || !discovered) {
        controller.detach();
        return null;
      }
      const previous = itemControls;
      itemControls = new Map();
      controlsByItem = new Map();
      for (const { element, item } of discovered.items()) {
        itemControls.set(element, item);
        let elements = controlsByItem.get(item);
        if (!elements) {
          elements = [];
          controlsByItem.set(item, elements);
        }
        elements.push(element);
      }
      for (const element of previous.keys()) {
        if (!itemControls.has(element)) {
          releaseControl(element, controller);
        }
      }
      return itemControls.keys();
    },

    detach() {
      for (const element of itemControls.keys()) {
        releaseControl(element, controller);
      }
      itemControls.clear();
      controlsByItem.clear();
    },

    activate(active, previous) {
      if (previous === undefined) {
        for (const [element, item] of itemControls) {
          setControlActive(element, controller, item === active);
        }
      } else {
        // Only the previously and newly active items' controls change.
        for (const element of controlsByItem.get(previous) ?? []) {
          setControlActive(element, controller, false);
        }
        for (const element of controlsByItem.get(active) ?? []) {
          setControlActive(element, controller, true);
        }
      }
    },

    // Shift+Tab into the group lands on the item rather than on one of its
    // controls.
    redirect(evt, target, item) {
      if (
        item &&
        item !== target &&
        tabDirection.reverse &&
        evt.relatedTarget &&
        !nodeContains(owner, /** @type {Node} */ (evt.relatedTarget))
      ) {
        item.focus();
        return true;
      }
      return false;
    },
  };
  return controller;
}
