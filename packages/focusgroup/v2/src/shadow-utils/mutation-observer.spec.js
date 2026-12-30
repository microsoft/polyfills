// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/test.html");
});

test("shadow observers stop reporting slot assignments after disconnect", async ({
  page,
}) => {
  await page.setContent(`
    <div id="host"><span slot="one" id="assigned">Item</span>
      <template shadowrootmode="open"><div id="owner"><slot name="one"></slot></div><slot name="two"></slot></template>
    </div>`);
  expect(
    await page.evaluate(async () => {
      const { createMutationObserver } = await import(
        "/v2/src/shadow-utils/mutation-observer.js"
      );
      let notifications = 0;
      const owner = document
        .querySelector("#host")
        .shadowRoot.querySelector("#owner");
      const observer = createMutationObserver(() => {
        notifications++;
      });
      observer.observe(owner, { subtree: true, childList: true });
      document.querySelector("#assigned").slot = "two";
      await new Promise((resolve) => setTimeout(resolve, 0));
      const before = notifications;
      observer.disconnect();
      document.querySelector("#assigned").slot = "one";
      await new Promise((resolve) => setTimeout(resolve, 0));
      return { before, after: notifications };
    }),
  ).toEqual({ before: 1, after: 1 });
});

test("assigned subtree observers drain records and release subscriptions", async ({
  page,
}) => {
  await page.setContent("<x-host></x-host>");
  const results = await page.evaluate(async () => {
    const { createMutationObserver } = await import(
      "/v2/src/shadow-utils/mutation-observer.js"
    );
    const host = document.querySelector("x-host");
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML =
      '<div id="scope"><slot></slot></div><slot name="outside"></slot>';
    const assigned = document.createElement("div");
    assigned.innerHTML = "<button>Action</button>";
    host.append(assigned);
    await new Promise(requestAnimationFrame);
    const button = assigned.firstElementChild;
    const delivered = [];
    const observer = createMutationObserver((records) =>
      delivered.push(...records),
    );
    observer.observe(root.getElementById("scope"), {
      subtree: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ["tabindex"],
    });
    button.setAttribute("tabindex", "-1");
    const captured = observer.takeRecords().map((record) => record.oldValue);
    assigned.slot = "outside";
    await new Promise(requestAnimationFrame);
    delivered.length = 0;
    button.setAttribute("tabindex", "0");
    await new Promise(requestAnimationFrame);
    const afterReassignment = delivered.length;
    assigned.slot = "";
    await new Promise(requestAnimationFrame);
    delivered.length = 0;
    button.setAttribute("tabindex", "2");
    await new Promise(requestAnimationFrame);
    const reconnected = delivered.map((record) => record.oldValue);
    observer.disconnect();
    delivered.length = 0;
    button.setAttribute("tabindex", "3");
    await new Promise(requestAnimationFrame);
    return {
      captured,
      afterReassignment,
      reconnected,
      afterDisconnect: delivered.length,
    };
  });
  expect(results).toEqual({
    captured: [null],
    afterReassignment: 0,
    reconnected: ["0"],
    afterDisconnect: 0,
  });
});
