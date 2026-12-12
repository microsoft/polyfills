// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// Unstable Focusgroup V2 type extensions of the V1 `FocusGroup` contracts in
// `../focusgroup-items.js`.

/**
 * @import {
 *   FocusGroupItemCollection as V1FocusGroupItemCollection,
 * } from "../focusgroup-items.js"
 * @import {V2BehaviorToken} from "./constants.js"
 * @import {FocusGroup} from "./focusgroup.js"
 * @import {V2FocusGroupDefinition} from "./utils.js"
 */

/**
 * Nested item controls and their association with owned items.
 *
 * Experimental: part of the unstable Focusgroup V2 entrypoint and may change
 * in a minor release.
 *
 * @experimental
 *
 * @typedef {Object} FocusGroupItemControls
 * @property {() => Iterable<{element: HTMLElement, item: HTMLElement}>} items -
 *   Sequentially eligible controls and their owned item boundaries.
 * @property {(node: Element) => (HTMLElement | null)} itemForNode - Resolves
 *   any nested node, including pointer/script focus on ineligible controls, to
 *   its owned item.
 */

/**
 * The V1 collection contract plus the V2 hooks used by `itemcontrols` and
 * `grid`. `navigate` receives the V2 definition (including grid modifiers
 * such as `rowEdge`), and `observe` receives the V2 `FocusGroup`, so
 * `update()` accepts V2 definitions. `itemForNode` resolves an associated
 * nested node to its owned item; for grids it maps a node inside a cell to
 * that cell's target. `controls` supplies itemcontrols discovery and
 * association: the built-in collections discover these from the DOM, while
 * applications can supply them from their model without importing DOM
 * discovery code. `valid` reports grid topology validity to the
 * owner-decoration hook.
 *
 * Experimental: part of the unstable Focusgroup V2 entrypoint and may change
 * in a minor release.
 *
 * @experimental
 *
 * @typedef {Omit<V1FocusGroupItemCollection, "navigate" | "observe"> & {
 *   navigate?: (event: KeyboardEvent, current: HTMLElement, definition: V2FocusGroupDefinition) => (HTMLElement | null),
 *   observe?: (focusGroup: FocusGroup) => void,
 *   itemForNode?: (node: Element) => (HTMLElement | null),
 *   controls?: FocusGroupItemControls,
 * }} FocusGroupItemCollection
 */

/**
 * Options accepted by the V2 `new FocusGroup(owner, items, options)`.
 *
 * Experimental: part of the unstable Focusgroup V2 entrypoint and may change
 * in a minor release.
 *
 * @experimental
 *
 * @typedef {Object} FocusGroupOptions
 * @property {V2FocusGroupDefinition} [definition]
 * @property {(element: HTMLElement, behavior: V2BehaviorToken|null, valid?: boolean) => void} [decorateOwner]
 * @property {(element: HTMLElement, behavior: V2BehaviorToken|null) => void} [decorateItem]
 * @property {(definition: V2FocusGroupDefinition) => FocusGroupItemCollection} [createItems]
 * @property {(owner: HTMLElement, remembered: HTMLElement|null) => void} [onNativeTakeover]
 */

/**
 * Payload accepted by the V2 `FocusGroup#update()`.
 *
 * Experimental: part of the unstable Focusgroup V2 entrypoint and may change
 * in a minor release.
 *
 * @experimental
 *
 * @typedef {Object} FocusGroupUpdateInfo
 * @property {V2FocusGroupDefinition} [definition]
 * @property {Node[]} [removedNodes]
 * @property {HTMLElement[]|Map<HTMLElement, string|null>} [authorTabindexChanges]
 */

export {};
