import { existsSync, readFileSync } from "node:fs";
import { posix, resolve as resolvePath } from "node:path";

const packagePath = (path) => resolvePath(import.meta.dirname, path);

const entries = {
  index: packagePath("src/index.js"),
  "unstable-v2": packagePath("v2/src/index.js"),
};
const shadowlessUtils = packagePath("src/shadow-utils/index-shadowless.js");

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
 * Deduplicate identical chunks only when their shadowless dependencies also
 * deduplicate. Resolve specifiers relative to each chunk, including `v2/`.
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
      for (const c of Object.values(bundle)) {
        if (c.type === "chunk") {
          const dir = posix.dirname(c.fileName);
          c.code = c.code.replace(specifiers, (m, q, spec) =>
            renamed.has(posix.join(dir, spec)) ? q + unsuffixed(spec) + q : m,
          );
        }
      }
    },
  };
}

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
            // `_name` members are protected class members shared with V2 subclasses.
            regex: /^(savedSlotted|hostNode|walker|_[a-z]\w*)$/,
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
                preserveModulesRoot: import.meta.dirname,
                entryFileNames: (chunk) => {
                  // Keep the emitted paths independent of the source layout.
                  const name = chunk.name
                    .replace(/^src\//, "")
                    .replace(/^v2\/src\//, "v2/");
                  return `${name.endsWith(variant) ? name : `${name}${variant}`}.mjs`;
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
              find: /\.\/shadow-utils\/index\.js$/,
              replacement: shadowlessUtils,
            },
          ]
        : [],
    },
  };
};
