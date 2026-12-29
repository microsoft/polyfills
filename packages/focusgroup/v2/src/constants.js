// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import {
  BehaviorMap as StableBehaviorMap,
  BehaviorToken as StableBehaviorToken,
} from "../../src/constants.js";

export { DatasetName } from "../../src/constants.js";

/** @enum {string} */
export const BehaviorToken = {
  ...StableBehaviorToken,
  FEED: "feed",
  GRID: "grid",
};

export const BEHAVIOR_TOKENS = Object.values(BehaviorToken);

/**
 * @typedef {Object} Behavior
 * @property {string} ownerRole
 * @property {(string|null)} childRole
 * @property {boolean} wrap
 * @property {("inline"|"block"|undefined)} axis
 * @property {boolean} itemControls
 */

/** @type {Record<BehaviorToken, Behavior>} */
export const BehaviorMap = {
  ...Object.fromEntries(
    Object.entries(StableBehaviorMap).map(([token, behavior]) => [
      token,
      { ...behavior, itemControls: false },
    ]),
  ),
  feed: {
    ownerRole: "feed",
    childRole: "article",
    wrap: false,
    axis: "block",
    itemControls: true,
  },
  grid: {
    ownerRole: "grid",
    childRole: "gridcell",
    wrap: false,
    axis: undefined,
    itemControls: true,
  },
};
