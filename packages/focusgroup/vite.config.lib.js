import { existsSync, readFileSync } from "node:fs";
import { posix, resolve as resolvePath } from "node:path";

const src = (path) => resolvePath(import.meta.dirname, path);

// The stable entrypoint and the opt-in unstable Focusgroup V2 superset. The
// unminified builds emit both from one module graph so they share modules.
// Entry chunks are named after their key: `src/v2/index.js` emits
// `build/unstable-v2.mjs` next to `build/index.mjs`, not `build/v2/index.mjs`.
const entries = {
  index: src("src/index.js"),
  "unstable-v2": src("src/v2/index.js"),
};
const shadowlessUtils = src("src/shadow-utils/index-shadowless.js");

/** @returns {import("vite").Plugin} */
function stripPureAnnotations() {
  return {
    name: "strip-pure-annotations",
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === "chunk" && chunk.code.includes("@__PURE__")) {
          chunk.code = chunk.code.replaceAll("/* @__PURE__ */", "");
        }
      }
    },
  };
}

/**
 * Drop `-shadowless` chunks whose emitted code is identical to the full
 * build's unsuffixed chunk, and rewrite imports to point at that file. Code
 * is compared after normalizing `-shadowless` specifiers, so a chunk only
 * dedupes when every `-shadowless` chunk it imports dedupes too. Constants
 * such as `SHADOW` are folded at build time: a chunk can differ without
 * importing anything shadow-specific.
 * @returns {import("vite").Plugin}
 */
function dedupeShadowlessChunks() {
  return {
    name: "dedupe-shadowless-chunks",
    generateBundle(_, bundle) {
      const outDir = this.environment?.config?.build?.outDir || "build";
      const unsuffixed = (spec) => spec.replace(/-shadowless\.mjs$/, ".mjs");
      const specifiers = /(["'])(\.{1,2}\/[^"']+?-shadowless\.mjs)\1/g;
      const chunks = Object.values(bundle).filter((c) => c.type === "chunk");

      const renamed = new Set();
      for (const c of chunks) {
        if (
          !c.fileName.endsWith("-shadowless.mjs") ||
          c.fileName.startsWith("index-shadowless") ||
          c.fileName.startsWith("unstable-v2-shadowless")
        ) {
          continue;
        }
        const target = resolvePath(outDir, unsuffixed(c.fileName));
        if (
          existsSync(target) &&
          c.code.replace(
            specifiers,
            (_m, q, spec) => q + unsuffixed(spec) + q,
          ) === readFileSync(target, "utf8")
        ) {
          renamed.add(c.fileName);
        }
      }
      // A chunk importing a `-shadowless` chunk that stays cannot point at
      // the full build's copy, which imports the full chunk instead.
      for (let changed = true; changed; ) {
        changed = false;
        for (const fileName of renamed) {
          if (
            bundle[fileName].imports.some(
              (imp) => imp.endsWith("-shadowless.mjs") && !renamed.has(imp),
            )
          ) {
            renamed.delete(fileName);
            changed = true;
          }
        }
      }

      for (const fileName of renamed) {
        delete bundle[fileName];
      }
      if (renamed.size === 0) {
        return;
      }
      // Resolve each specifier against its importer: `utils-shadowless.mjs`
      // and `v2/utils-shadowless.mjs` are different modules.
      for (const c of Object.values(bundle)) {
        if (c.type !== "chunk") {
          continue;
        }
        const dir = posix.dirname(c.fileName);
        c.code = c.code.replace(specifiers, (m, q, spec) =>
          renamed.has(posix.join(dir, spec)) ? q + unsuffixed(spec) + q : m,
        );
      }
    },
  };
}

/**
 * Modes: (default) and `shadowless` emit both entrypoints unminified with
 * shared modules. `minified`, `shadowless-minified`, `unstable-v2-minified`
 * and `unstable-v2-shadowless-minified` each emit one single-file bundle.
 */
export default ({ mode }) => {
  const isShadowless = mode.includes("shadowless");
  const isMinified = mode.includes("minified");
  const entryName = mode.startsWith("unstable-v2") ? "unstable-v2" : "index";

  const variant = isShadowless ? "-shadowless" : "";
  const min = isMinified ? ".min" : "";

  return {
    plugins: [
      ...(isMinified && !isShadowless ? [stripPureAnnotations()] : []),
      ...(isShadowless && !isMinified ? [dedupeShadowlessChunks()] : []),
    ],
    build: {
      lib: {
        entry: isMinified ? { [entryName]: entries[entryName] } : entries,
        formats: ["es"],
        fileName: (_, name) => `${name}${variant}${min}.mjs`,
      },
      target: "es2022",
      minify: isMinified ? "terser" : false,
      terserOptions: {
        module: true,
        ecma: 2020,
        compress: {
          ecma: 2020,
          module: true,
          toplevel: true,
          passes: 3,
          pure_getters: true,
          unsafe: true,
          unsafe_comps: true,
          unsafe_math: true,
          unsafe_methods: true,
          unsafe_proto: true,
          unsafe_regexp: true,
          hoist_funs: true,
          hoist_props: true,
          keep_fargs: false,
          global_defs: {
            "NodeFilter.SHOW_ELEMENT": 1,
            "NodeFilter.FILTER_ACCEPT": 1,
            "NodeFilter.FILTER_REJECT": 2,
            "NodeFilter.FILTER_SKIP": 3,
            "Node.DOCUMENT_NODE": 9,
            "Node.ELEMENT_NODE": 1,
            "Node.DOCUMENT_FRAGMENT_NODE": 11,
            "document.DOCUMENT_FRAGMENT_NODE": 11,
          },
        },
        mangle: {
          module: true,
          toplevel: true,
          properties: {
            regex: /^(savedSlotted|hostNode|walker)$/,
          },
        },
        format: {
          comments: false,
          ecma: 2020,
          preserve_annotations: false,
        },
      },
      rolldownOptions: {
        treeshake: {
          propertyReadSideEffects: false,
        },
        ...(isMinified
          ? {}
          : {
              output: {
                preserveModules: true,
                preserveModulesRoot: "src",
                entryFileNames: (chunk) => {
                  const name = chunk.name.endsWith(variant)
                    ? chunk.name
                    : `${chunk.name}${variant}`;
                  return `${name}.mjs`;
                },
              },
            }),
      },
      outDir: "build",
      emptyOutDir: !isShadowless && !isMinified,
    },
    resolve: {
      alias: isShadowless
        ? [
            {
              find: /^(?:\.\.?\/)+shadow-utils\/index\.js$/,
              replacement: shadowlessUtils,
            },
          ]
        : [],
    },
  };
};
