// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { DatasetName } from "./constants.js";
import { DOMItemControls } from "./dom-item-controls.js";
import { ObservableItemCollection } from "./observable-item-collection.js";
import { authoredTabindex } from "./observer-registry.js";
import {
  createMutationObserver,
  createTreeWalker,
  getClosestElement,
  getParentElement,
} from "./shadow-utils/index.js";
import {
  generateUniqueId,
  getGridNavigationDirection,
  hasGenericRole,
  hidesContent,
  isCssInert,
  isKeyboardFocusable,
  isKeyConflictElement,
  parseDefinition,
} from "./utils.js";

function flatChildren(element) {
  return [...(element.shadowRoot?.children ?? element.children)].flatMap(
    (child) =>
      child.tagName === "SLOT"
        ? child.assignedElements({ flatten: true })
        : [child],
  );
}

/**
 * Whether `element` is content suppressed by a closed `<details>`: everything
 * but its first `<summary>` child isn't rendered, without computing to
 * `display: none`.
 * @param {Element} element
 * @returns {boolean}
 */
function isInClosedDetails(element) {
  const parent = element.parentElement;
  return (
    parent?.tagName === "DETAILS" &&
    !parent.open &&
    element !== parent.querySelector(":scope > summary")
  );
}

/**
 * The flat-tree parent of `element`, also following a slot's own assignment
 * (as `flatChildren` does for nested slots).
 * @param {Element} element
 * @returns {Element | null}
 */
function flatParent(element) {
  return element.assignedSlot ?? getParentElement(element);
}

/**
 * Whether `element` or any of its flat-tree ancestors is inert. An open
 * modal `<dialog>` escapes inertness inherited from outside it, and makes
 * content outside it inert.
 * @param {Element} element
 * @returns {boolean}
 */
function isInert(element) {
  for (let current = element; current; current = flatParent(current)) {
    if (current.hasAttribute("inert")) {
      return true;
    }
    if (isModalDialog(current)) {
      return false;
    }
  }
  return hasModalDialog(element.ownerDocument);
}

/**
 * Whether `element` is an open modal `<dialog>`. `false` where `:modal`
 * isn't supported.
 * @param {Element} element
 * @returns {boolean}
 */
function isModalDialog(element) {
  try {
    return element.tagName === "DIALOG" && element.matches(":modal");
  } catch {
    return false;
  }
}

/**
 * Whether `document` has an open modal `<dialog>`. `false` where `:modal`
 * isn't supported.
 * @param {Document} document
 * @returns {boolean}
 */
function hasModalDialog(document) {
  try {
    return Boolean(document.querySelector("dialog:modal"));
  } catch {
    return false;
  }
}

/**
 * Whether a structural grid row or cell participates in the grid, per the V2
 * explainer: it and its flat-tree ancestors up to (excluding) `container`
 * must be rendered and not inert. `display: contents` doesn't exclude.
 * @param {Element} element
 * @param {Element} container
 * @param {() => boolean} [isSelfTarget] - Whether `element` is itself a
 *     focus target.
 * @returns {boolean}
 */
function participates(element, container, isSelfTarget = () => false) {
  // An open modal `<dialog>` escapes inertness from above it, as in `isInert`.
  let escaped = false;
  for (
    let current = element;
    current && current !== container;
    current = flatParent(current)
  ) {
    if (
      (!escaped && current.hasAttribute("inert")) ||
      isInClosedDetails(current)
    ) {
      return false;
    }
    escaped ||= isModalDialog(current);
    const style = getComputedStyle(current);
    const { display, visibility, interactivity } = style;
    if (
      display === "none" ||
      visibility === "collapse" ||
      // Its contents (the cell targets) aren't rendered; this also covers
      // the default `hidden="until-found"` styling in Chromium. It doesn't
      // suppress the element itself, which can still be a cell target.
      (hidesContent(style) && !(current === element && isSelfTarget())) ||
      // CSS inertness, where supported (`undefined` otherwise).
      (!escaped && interactivity === "inert")
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Discovers rectangular, spanless grid topology from native tables or
 * explicitly enrolled direct-child rows.
 */
export class GridItemCollection {
  id = generateUniqueId();
  /** @type {DOMItemControls} */
  controls;
  #owner;
  #manual;
  #entries = [];
  #valid = false;
  #rowCount = 0;
  #colCount = 0;
  /**
   * Maps negative-tabindex descendants that aren't valid destination targets
   * (but share a cell with one) to that cell's `{row, col}` coordinates, so
   * they can still initiate navigation as a "source" per the V2 explainer.
   * @type {Map<Element, {row: number, col: number}>}
   */
  #sources = new Map();
  /** Whether the owner was inert (including modal-inert) at last build. */
  #ownerInert = false;
  /** Cells kept as targets whose contents `content-visibility` suppresses. */
  #contentHidden = new Set();
  /** @type {Set<Element>} */
  #decoratedStructuralElements = new Set();
  /** @type {AbortController|null} */
  #fullscreenController = null;

  /**
   * Lookups by target element and by cell, rebuilt with the entries. Entries
   * are row-major and rectangular, so coordinates index `#entries` directly.
   * @type {Map<Element, number>}
   */
  #indexByElement = new Map();
  /** @type {Map<Element, number>} */
  #indexByCell = new Map();

  /**
   * Whether the last `#build()` (via the constructor or `decorate()`)
   * resolved a valid rectangular, spanless grid topology. `polyfill.js`
   * gates `role="grid"` inference on this so a malformed grid doesn't get a
   * `grid` role.
   * @returns {boolean}
   */
  get valid() {
    return this.#valid;
  }

  constructor(owner, manual) {
    this.#owner = owner;
    this.#manual = manual;
    this.controls = new DOMItemControls(owner, this);
    this.#build();
  }

  #build() {
    this.#entries = [];
    this.#indexByElement.clear();
    this.#indexByCell.clear();
    this.#valid = false;
    this.#rowCount = 0;
    this.#colCount = 0;
    this.#sources = new Map();
    const children = flatChildren(this.#owner);
    const structuralRows = this.#manual
      ? children.filter((el) => el.hasAttribute("focusgrouprow"))
      : children.flatMap((child) =>
          child.tagName === "TR"
            ? [child]
            : ["THEAD", "TBODY", "TFOOT"].includes(child.tagName)
              ? [...child.children].filter((row) => row.tagName === "TR")
              : [],
        );
    // Non-participating structural rows and cells are resolved out before
    // coordinates and rectangularity (so hiding a column can narrow the grid);
    // `#validateFullScope` skips them too.
    const excluded = new Set();
    this.#ownerInert = isInert(this.#owner);
    this.#contentHidden = new Set();
    const keep = (element, container, isSelfTarget) => {
      if (participates(element, container, isSelfTarget)) {
        return true;
      }
      excluded.add(element);
      return false;
    };
    // Inertness from the owner or above is resolved per row, so a row that
    // is an open modal `<dialog>` escapes it.
    const rows = structuralRows.filter((row) => {
      if (isInert(row)) {
        excluded.add(row);
        return false;
      }
      return keep(row, this.#owner);
    });
    if (
      !rows.length ||
      (!this.#manual && !["TABLE"].includes(this.#owner.tagName))
    ) {
      return;
    }
    const cells = rows.map((row) =>
      flatChildren(row).filter(
        (cell) =>
          (this.#manual || ["TD", "TH"].includes(cell.tagName)) &&
          keep(cell, row, () => {
            // Kept as its own target, but its contents remain suppressed.
            const target = isKeyboardFocusable(cell, this.#owner, true);
            if (target) {
              this.#contentHidden.add(cell);
            }
            return target;
          }),
      ),
    );
    if (
      cells.some((row) => !row.length) ||
      new Set(cells.map((row) => row.length)).size !== 1
    ) {
      return;
    }
    if (
      !this.#manual &&
      cells.some((row) =>
        row.some((cell) => cell.rowSpan !== 1 || cell.colSpan !== 1),
      )
    ) {
      return;
    }
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < cells[r].length; c++) {
        const cell = cells[r][c];
        const candidates = [];
        if (isKeyboardFocusable(cell, this.#owner, true)) {
          candidates.push(cell);
        }
        const walker = createTreeWalker(
          this.#owner.ownerDocument,
          cell,
          NodeFilter.SHOW_ELEMENT,
        );
        while (walker.nextNode()) {
          const child = walker.currentNode;
          if (this.#isExcluded(child, excluded)) {
            continue;
          }
          const scope = getClosestElement(child, "[focusgroup]");
          const table = getClosestElement(child, "table");
          const inScope =
            !child.closest('[focusgroup="none"]') &&
            (!scope || scope.isSameNode(this.#owner)) &&
            (!table || table.isSameNode(this.#owner));
          if (isKeyboardFocusable(child, this.#owner, true) && inScope) {
            candidates.push(child);
          } else if (
            inScope &&
            child.getAttribute("tabindex") === "-1" &&
            !child.disabled &&
            !child.hasAttribute("disabled") &&
            !child.inert
          ) {
            // A negative-tabindex descendant isn't a valid destination
            // target, but per the V2 explainer it can still initiate
            // navigation from its nearest owned cell — track it as a
            // navigation source mapped to that cell's coordinates.
            this.#sources.set(child, { row: r, col: c });
          }
        }
        if (candidates.length !== 1) {
          this.#entries = [];
          this.#sources = new Map();
          return;
        }
        this.#entries.push({
          element: candidates[0],
          row: r,
          col: c,
          cell,
          // A shadow-internal cell's parent is its row's shadow root.
          rowElement: rows[r],
          nativelyTabbable: isKeyboardFocusable(
            candidates[0],
            this.#owner,
            true,
          ),
        });
      }
    }
    this.#valid = true;
    this.#rowCount = rows.length;
    this.#colCount = cells[0].length;

    if (!this.#validateFullScope(rows, cells, excluded)) {
      this.#entries = [];
      this.#sources = new Map();
      this.#valid = false;
      this.#rowCount = 0;
      this.#colCount = 0;
    }
    this.#index();
  }

  #index() {
    this.#indexByElement = new Map(
      this.#entries.map((entry, i) => [entry.element, i]),
    );
    this.#indexByCell = new Map(
      this.#entries.map((entry, i) => [entry.cell, i]),
    );
  }

  /** @param {Element} element */
  #entryFor(element) {
    return this.#entries[this.#indexByElement.get(element) ?? -1];
  }

  /**
   * Validates that nothing outside the enrolled rows/cells breaks the grid's
   * topology: a stray `focusgrouprow` marker elsewhere in the owner's scope,
   * a focusable descendant that isn't one of the resolved cell targets, or a
   * nested `focusgrouprow`/table wrapper that isn't itself a target should
   * all invalidate the grid, per the V2 explainer's rectangular/spanless
   * requirement.
   *
   * @param {Element[]} rows
   * @param {Element[][]} cells
   * @param {Set<Element>} excluded - Non-participating rows and cells.
   * @returns {boolean}
   */
  #validateFullScope(rows, cells, excluded) {
    const rowSet = new Set(rows);
    const cellSet = new Set(cells.flat());
    const entryElements = new Set(this.#entries.map((e) => e.element));

    const walker = createTreeWalker(
      this.#owner.ownerDocument,
      this.#owner,
      NodeFilter.SHOW_ELEMENT,
    );
    while (walker.nextNode()) {
      const node = walker.currentNode;

      if (this.#isExcluded(node, excluded)) {
        // Not rendered or inert, so it can't affect the grid.
        continue;
      }

      const scope = getClosestElement(node, "[focusgroup]");
      if (scope && !scope.isSameNode(this.#owner)) {
        // Inside a nested (possibly opted-out) focusgroup — out of scope.
        continue;
      }
      const table = getClosestElement(node, "table");
      if (table && !table.isSameNode(this.#owner)) {
        continue;
      }

      if (
        this.#manual &&
        node.hasAttribute("focusgrouprow") &&
        !rowSet.has(node)
      ) {
        // A misplaced row marker outside the enrolled rows.
        return false;
      }

      if (rowSet.has(node) || cellSet.has(node)) {
        continue;
      }

      if (
        isKeyboardFocusable(node, this.#owner, true) &&
        !entryElements.has(node) &&
        !node.closest('[focusgroup="none"]')
      ) {
        // A focusable element that isn't one of the resolved cell targets.
        return false;
      }
    }
    return true;
  }

  /**
   * Whether `node` is within an excluded row/cell, an inert subtree (by
   * attribute or CSS `interactivity`), or
   * closed-`<details>` content, between it and the owner; or inherits the
   * owner's inertness (e.g. behind a modal dialog) without an open modal
   * `<dialog>` in between to escape it.
   * @param {Element} node
   * @param {Set<Element>} excluded
   * @returns {boolean}
   */
  #isExcluded(node, excluded) {
    if (isCssInert(node)) {
      return true;
    }
    for (
      let current = node;
      current && current !== this.#owner;
      current = flatParent(current)
    ) {
      if (
        excluded.has(current) ||
        (current !== node && this.#contentHidden.has(current)) ||
        current.hasAttribute("inert") ||
        isInClosedDetails(current)
      ) {
        return true;
      }
      if (isModalDialog(current)) {
        return false;
      }
    }
    return this.#ownerInert;
  }

  /**
   * The grid's start target: the first navigable entry (in row-major order)
   * marked with `focusgroupstart`, or the first entry as a fallback, or
   * `null` for an invalid/empty grid. `FocusGroup` reads this to choose the
   * initial tab stop after decoration (remembered focus takes precedence).
   *
   * Only a marker on the cell target itself counts; markers on rows, cell
   * wrappers, or ineligible descendants are ignored, per the V2 explainer.
   * @returns {HTMLElement | null}
   */
  get start() {
    if (!this.#valid) {
      return null;
    }
    for (const entry of this.#entries) {
      if (
        entry.element.hasAttribute("focusgroupstart") &&
        this.#isNavigable(entry.element)
      ) {
        return entry.element;
      }
    }
    return this.first();
  }

  *items() {
    if (!this.#valid) {
      return;
    }
    yield* this.#entries;
  }
  first() {
    return this.#entries[0]?.element ?? null;
  }
  last() {
    return this.#entries.at(-1)?.element ?? null;
  }
  next(current) {
    const i = this.#indexByElement.get(current) ?? -1;
    return this.#entries[i + 1]?.element ?? null;
  }
  previous(current) {
    const i = this.#indexByElement.get(current) ?? -1;
    return this.#entries[i - 1]?.element ?? null;
  }
  contains(element) {
    return this.#indexByElement.has(element) || this.#sources.has(element);
  }
  isItem(element) {
    return this.#indexByElement.has(element);
  }
  /** @param {Element} node */
  itemForNode(node) {
    if (!this.#valid) {
      return null;
    }
    // Same flat-tree ancestry as `nodeContains(cell, node)`, but one map
    // lookup per ancestor instead of a containment test per cell.
    for (
      let ancestor = node;
      ancestor && ancestor !== this.#owner;
      ancestor = getParentElement(ancestor)
    ) {
      const i = this.#indexByCell.get(ancestor);
      if (i !== undefined) {
        return this.#entries[i].element;
      }
    }
    return null;
  }
  #isNavigable(element) {
    const entry = this.#entryFor(element);
    if (!entry) {
      return false;
    }
    const authorTabindex = element.getAttribute(DatasetName.AUTHOR_TABINDEX);
    return authorTabindex === "none"
      ? entry.nativelyTabbable
      : Number(authorTabindex) > -1;
  }
  sameSegment() {
    return true;
  }
  decorate() {
    this.undecorate();
    this.#build();
    if (!this.#valid) {
      return;
    }
    for (const entry of this.#entries) {
      entry.element.setAttribute(DatasetName.ITEM, this.id);
      const row = entry.rowElement;
      if (this.#manual && hasGenericRole(row) && !row.hasAttribute("role")) {
        row.setAttribute("role", "row");
        row.setAttribute(DatasetName.INFERRED_ROLE, "");
        this.#decoratedStructuralElements.add(row);
      }
      if (hasGenericRole(entry.cell) && !entry.cell.hasAttribute("role")) {
        entry.cell.setAttribute("role", "gridcell");
        entry.cell.setAttribute(DatasetName.INFERRED_ROLE, "");
        this.#decoratedStructuralElements.add(entry.cell);
      }
    }
  }
  undecorate() {
    for (const entry of this.#entries) {
      if (entry.element.getAttribute(DatasetName.ITEM) === this.id) {
        entry.element.removeAttribute(DatasetName.ITEM);
      }
    }
    for (const element of this.#decoratedStructuralElements) {
      if (element.getAttribute(DatasetName.INFERRED_ROLE) === "") {
        element.removeAttribute("role");
        element.removeAttribute(DatasetName.INFERRED_ROLE);
      }
    }
    this.#decoratedStructuralElements.clear();
  }
  navigate(event, current, definition) {
    if (isKeyConflictElement(current)) {
      return null;
    }
    const operation = getGridNavigationDirection(event, this.#owner);
    return operation
      ? this.#next(current, operation, definition, new Set())
      : null;
  }
  #next(current, operation, def, visited) {
    if (visited.has(current)) {
      return null;
    }
    visited.add(current);

    const source = this.#entryFor(current) ?? this.#sources.get(current);
    if (!source) {
      return null;
    }
    let row = source.row;
    let col = source.col;
    const rowCount = this.#rowCount;
    const colCount = this.#colCount;
    if (operation === "row-start") {
      col = 0;
    } else if (operation === "row-end") {
      col = colCount - 1;
    } else if (operation === "grid-start") {
      row = col = 0;
    } else if (operation === "grid-end") {
      row = rowCount - 1;
      col = colCount - 1;
    } else if (
      operation === "inline-forward" ||
      operation === "inline-backward"
    ) {
      const delta = operation.endsWith("forward") ? 1 : -1;
      if (col + delta < 0 || col + delta >= colCount) {
        const edge = def.rowEdge ?? "none";
        if (edge === "wrap") {
          col = delta > 0 ? 0 : colCount - 1;
        } else if (edge === "flow") {
          row += delta;
          if (row < 0 || row >= rowCount) {
            row = delta > 0 ? 0 : rowCount - 1;
          }
          col = delta > 0 ? 0 : colCount - 1;
        } else {
          return null;
        }
      } else {
        col += delta;
      }
    } else if (
      operation === "block-forward" ||
      operation === "block-backward"
    ) {
      const delta = operation.endsWith("forward") ? 1 : -1;
      if (row + delta < 0 || row + delta >= rowCount) {
        const edge = def.colEdge ?? "none";
        if (edge === "wrap") {
          row = delta > 0 ? 0 : rowCount - 1;
        } else if (edge === "flow") {
          col += delta;
          if (col < 0 || col >= colCount) {
            col = delta > 0 ? 0 : colCount - 1;
          }
          row = delta > 0 ? 0 : rowCount - 1;
        } else {
          return null;
        }
      } else {
        row += delta;
      }
    }
    const candidate =
      row >= 0 && row < rowCount && col >= 0 && col < colCount
        ? this.#entries[row * colCount + col]
        : undefined;
    const target =
      candidate?.row === row && candidate.col === col ? candidate : undefined;
    if (!target) {
      return null;
    }
    if (!this.#isNavigable(target.element)) {
      return this.#next(target.element, operation, def, visited);
    }
    return target.element;
  }
  observe(focusGroup) {
    this.#fullscreenController = new AbortController();
    this.#owner.ownerDocument.addEventListener(
      "fullscreenchange",
      () => focusGroup.update(),
      { signal: this.#fullscreenController.signal },
    );
    this.#observable.startObserving(
      this.#owner,
      (records) => {
        const authorTabindexChanges = new Map(
          records
            .filter(
              (record) =>
                record.type === "attributes" &&
                record.attributeName === "tabindex" &&
                this.#indexByElement.has(record.target),
            )
            .map((record) => [
              /** @type {HTMLElement} */ (record.target),
              authoredTabindex(record),
            ]),
        );
        const definition = records.some(
          (record) =>
            record.type === "attributes" &&
            record.target === this.#owner &&
            record.attributeName === "focusgroup",
        )
          ? parseDefinition(this.#owner)
          : undefined;
        focusGroup.update({ definition, authorTabindexChanges });
      },
      {
        attributes: true,
        attributeOldValue: true,
        childList: true,
        subtree: true,
        attributeFilter: [
          "focusgroup",
          "focusgrouprow",
          "focusgroupstart",
          "controls",
          "contenteditable",
          "disabled",
          "href",
          "hidden",
          "inert",
          "class",
          "style",
          "slot",
          "name",
          "open",
          "popover",
          "rowspan",
          "colspan",
          "tabindex",
          "type",
        ],
      },
      createMutationObserver,
    );
  }
  disconnect() {
    this.#fullscreenController?.abort();
    this.#fullscreenController = null;
    this.#observable.stopObserving();
  }
  flush() {
    this.#observable.flush();
  }

  #observable = new ObservableItemCollection();
}
