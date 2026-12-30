// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

/** @see https://github.com/microsoft/tabster/tree/master/src/Shadowdomize */

import { nodeContains } from "./dom.js";

export class ShadowMutationObserver {
  static #shadowObservers = new Set();

  _root;
  _options;
  _callback;
  _observer;
  _subObservers;
  _isObserving = false;

  static #overrideAttachShadow(win) {
    const origAttachShadow = win.Element.prototype.attachShadow;

    if (origAttachShadow.__origAttachShadow) {
      return;
    }

    Element.prototype.attachShadow = function (options) {
      const shadowRoot = origAttachShadow.call(this, options);

      for (const shadowObserver of ShadowMutationObserver.#shadowObservers) {
        shadowObserver._addSubObserver(shadowRoot);
      }

      return shadowRoot;
    };

    Element.prototype.attachShadow.__origAttachShadow = origAttachShadow;
  }

  constructor(callback) {
    this._callback = callback;
    this._observer = new MutationObserver(this._callbackWrapper);
    this._subObservers = new Map();
  }

  // Delegates so subclasses can extend mutation handling.
  _callbackWrapper = (mutations, observer) =>
    this._handleMutations(mutations, observer);

  _handleMutations(mutations, observer) {
    this._trackShadows(mutations);
    this._callback(mutations, observer);
  }

  _trackShadows(mutations) {
    for (const mutation of mutations) {
      if (mutation.type === "childList") {
        const removed = mutation.removedNodes;
        const added = mutation.addedNodes;

        for (let i = 0; i < removed.length; i++) {
          this._walkShadows(removed[i], true);
        }

        for (let i = 0; i < added.length; i++) {
          this._walkShadows(added[i]);
        }
      }
    }
  }

  _addSubObserver(shadowRoot) {
    if (
      !this._options ||
      !this._callback ||
      this._subObservers.has(shadowRoot)
    ) {
      return;
    }

    if (this._options.subtree && nodeContains(this._root, shadowRoot)) {
      const subObserver = new MutationObserver(this._callbackWrapper);

      this._subObservers.set(shadowRoot, subObserver);

      if (this._isObserving) {
        subObserver.observe(shadowRoot, this._options);
      }

      this._walkShadows(shadowRoot);
    }
  }

  _removeSubObserver(shadowRoot) {
    const observer = this._subObservers.get(shadowRoot);

    if (observer) {
      observer.disconnect();
      this._subObservers.delete(shadowRoot);
    }

    if (!this._subObservers.size) {
      this._subObservers.clear();
    }
  }

  disconnect() {
    this._isObserving = false;

    this._options = {};

    ShadowMutationObserver.#shadowObservers.delete(this);

    for (const shadowRoot of this._subObservers.keys()) {
      this._removeSubObserver(shadowRoot);
    }

    this._observer.disconnect();
  }

  observe(target, options) {
    const doc =
      target.nodeType === Node.DOCUMENT_NODE ? target : target.ownerDocument;
    const win = doc?.defaultView;

    if (!doc || !win) {
      return;
    }

    ShadowMutationObserver.#overrideAttachShadow(win);
    ShadowMutationObserver.#shadowObservers.add(this);

    this._root = target;
    this._options = options;

    this._isObserving = true;

    this._observer.observe(target, options);

    this._walkShadows(target);
  }

  _walkShadows(target, remove) {
    const doc =
      target.nodeType === Node.DOCUMENT_NODE ? target : target.ownerDocument;

    if (!doc) {
      return;
    }

    if (target === doc) {
      target = doc.body;
    } else {
      const shadowRoot = target.shadowRoot;

      if (shadowRoot) {
        if (remove) {
          this._removeShadowObserver(shadowRoot);
        } else {
          this._addSubObserver(shadowRoot);
        }

        return;
      }
    }

    const walker = doc.createTreeWalker(target, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (remove) {
            this._removeShadowObserver(node);
          } else {
            const shadowRoot = node.shadowRoot;

            if (shadowRoot) {
              this._addSubObserver(shadowRoot);
            }
          }
        }

        return NodeFilter.FILTER_SKIP;
      },
    });

    walker.nextNode();
  }

  /**
   * Stops observing a removed shadow root and any shadow roots nested in it.
   * @param {Node} node - A shadow root, or an element (its host) while walking.
   */
  _removeShadowObserver(node) {
    const shadowRoot =
      node.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? node : node.shadowRoot;

    if (shadowRoot) {
      this._walkShadows(shadowRoot, true);
      this._removeSubObserver(shadowRoot);
    }
  }

  takeRecords() {
    const records = this._observer.takeRecords();

    for (const subObserver of this._subObservers.values()) {
      records.push(...subObserver.takeRecords());
    }

    return records;
  }
}

export function createMutationObserver(callback) {
  return new ShadowMutationObserver(callback);
}
