import { defineConfig } from "vitest/config";
import { createRequire } from "module";
import { dirname, resolve } from "path";

// Nuxt's runtime entry (`#app` in the Nuxt composables), found wherever npm
// put the nuxt package (hoisted to the root since Nuxt 4), not a fixed path.
const nuxtApp = resolve(
  dirname(
    createRequire(resolve(__dirname, "packages/nuxt/package.json")).resolve(
      "nuxt/package.json",
    ),
  ),
  "dist/app/index.js",
);

export default defineConfig({
  resolve: {
    alias: {
      "@skyscribe-sdk/core": resolve(__dirname, "packages/core/src/index.ts"),
      "@skyscribe-sdk/block-content": resolve(__dirname, "packages/block-content/src/index.ts"),
      "@skyscribe-sdk/react": resolve(__dirname, "packages/react/src/index.ts"),
      "@skyscribe-sdk/angular": resolve(__dirname, "packages/angular/src/index.ts"),
      "@skyscribe-sdk/next": resolve(__dirname, "packages/next/src/index.ts"),
      "@skyscribe-sdk/vue": resolve(__dirname, "packages/vue/src/index.ts"),
      "@skyscribe-sdk/social": resolve(__dirname, "packages/social/src/index.ts"),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "core",
          include: ["packages/core/src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "block-content",
          include: ["packages/block-content/src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "react",
          include: ["packages/react/src/**/*.test.{ts,tsx}"],
          environment: "jsdom",
        },
      },
      {
        extends: true,
        test: {
          name: "react-router-framework",
          include: ["packages/react-router-framework/src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "angular",
          include: ["packages/angular/src/**/*.test.ts"],
          environment: "jsdom",
          setupFiles: ["packages/angular/src/test-setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "next",
          include: ["packages/next/src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "vue",
          include: ["packages/vue/src/**/*.test.ts"],
          environment: "jsdom",
        },
      },
      {
        extends: true,
        test: {
          name: "social",
          include: ["packages/social/src/**/*.test.{ts,tsx}"],
          environment: "jsdom",
          setupFiles: ["packages/social/src/test-setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "nuxt",
          include: ["packages/nuxt/src/**/*.test.ts"],
          environment: "node",
        },
        resolve: {
          alias: {
            "#app": nuxtApp,
          },
        },
      },
    ],
  },
});
