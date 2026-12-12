// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// Declarations only (referenced from `./index.js`): emitted as
// `build/types/v2/global.d.ts` for the unstable V2 entrypoint's types alone.

declare global {
  /**
   * Set to `true` to let a browser's native `focusgroup` support handle
   * unstable V2 definitions (which are polyfilled even when it reports
   * support otherwise).
   *
   * @experimental Part of the unstable Focusgroup V2 entrypoint.
   */
  var __FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__: boolean | undefined;
}

export {};
