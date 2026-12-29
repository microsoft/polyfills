import { defineConfig, devices } from "@playwright/test";

// V2 unit specs also run against the shadowless bundle and Canary.
const integrationTests = {
  testMatch: ["**/tests/**/*.spec.js", "v2/src/**/*.spec.js"],
};

export default defineConfig({
  testMatch: "**/*.spec.js",
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 3 : 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: "on-first-retry",
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },

    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
    },

    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },

    {
      name: "chromium Shadowless",
      use: { ...devices["Desktop Chrome"] },
      grepInvert: /@shadow/,
      ...integrationTests,
    },

    {
      name: "firefox Shadowless",
      use: { ...devices["Desktop Firefox"] },
      grepInvert: /@shadow/,
      ...integrationTests,
    },

    {
      name: "webkit Shadowless",
      use: { ...devices["Desktop Safari"] },
      grepInvert: /@shadow/,
      ...integrationTests,
    },

    {
      name: "Google Chrome Canary",
      ...integrationTests,
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome-canary",
        launchOptions: {
          args: ["--enable-experimental-web-platform-features"],
        },
      },
    },
  ],

  /* Run your local dev server before starting the tests */
  webServer: {
    command: "npm run build && npm run dev",
    port: 5173,
    stdout: "pipe",
    stderr: "pipe",
  },
});
