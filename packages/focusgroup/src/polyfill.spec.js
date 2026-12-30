// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/test.html");
});

/** Polyfills the page and returns whether `#owner` is tracked afterward. */
async function trackAfter(page, html, mutate) {
  await page.setContent(html);
  return page.evaluate(async (mutate) => {
    const { polyfill } = await import("/src/polyfill.js");
    polyfill();
    await new Promise(requestAnimationFrame);
    const host = document.getElementById("host");
    const owner = (host?.shadowRoot ?? document).getElementById("owner");
    const tracked = globalThis.__FOCUSGROUP_POLYFILL__.m;
    const instance = tracked.get(owner);
    new Function(mutate)();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return {
      before: !!instance,
      after: tracked.has(owner),
      sameInstance: tracked.get(owner) === instance,
    };
  }, mutate);
}

const toolbar = `<div focusgroup="toolbar" id="owner"><button>A</button><button>B</button></div>`;

test("removing a wrapper disconnects the owners inside it", async ({
  page,
}) => {
  expect(
    await trackAfter(
      page,
      `<section id="wrapper">${toolbar}</section>`,
      'document.getElementById("wrapper").remove();',
    ),
  ).toMatchObject({ before: true, after: false });
});

test("removing a shadow host disconnects the owners inside its shadow root", async ({
  page,
}) => {
  expect(
    await trackAfter(
      page,
      `<section id="wrapper"><div id="host"><template shadowrootmode="open">${toolbar}</template></div></section>`,
      'document.getElementById("wrapper").remove();',
    ),
  ).toMatchObject({ before: true, after: false });
});

test("moving a wrapper within the document keeps the owner's instance", async ({
  page,
}) => {
  expect(
    await trackAfter(
      page,
      `<section id="wrapper">${toolbar}</section><aside id="destination"></aside>`,
      'document.getElementById("destination").append(document.getElementById("wrapper"));',
    ),
  ).toEqual({ before: true, after: true, sameInstance: true });
});

test("the polyfill root is not an owner unless it has a focusgroup attribute", async ({
  page,
}) => {
  await page.setContent(toolbar);
  const owners = await page.evaluate(async () => {
    const { polyfillBodyAndObserve } = await import("/src/polyfill.js");
    polyfillBodyAndObserve();
    await new Promise(requestAnimationFrame);
    return [...globalThis.__FOCUSGROUP_POLYFILL__.m.keys()].map(
      (element) => element.localName,
    );
  });
  expect(owners).toEqual(["div"]);
});
