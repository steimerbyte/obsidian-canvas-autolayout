import esbuild from "esbuild";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2] ?? "dev";
const production = mode === "production";

const shared = {
  bundle: true,
  target: "es2018",
  logLevel: "info",
  sourcemap: production ? false : "inline",
  treeShaking: true,
};

const pluginConfig = {
  ...shared,
  entryPoints: [path.join(root, "src/main.ts")],
  outfile: path.join(root, "main.js"),
  format: "cjs",
  platform: "browser",
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
  minify: false,
};

if (mode === "test") {
  await esbuild.build({
    ...shared,
    entryPoints: [
      path.join(root, "tests/layout.test.ts"),
      path.join(root, "tests/plugin.test.ts"),
    ],
    outdir: path.join(root, "tests/.build"),
    outExtension: { ".js": ".mjs" },
    format: "esm",
    platform: "node",
    alias: { obsidian: path.join(root, "tests/obsidian-mock.ts") },
  });
} else if (mode === "watch") {
  const ctx = await esbuild.context({ ...pluginConfig, sourcemap: "inline" });
  await ctx.watch();
} else {
  await esbuild.build(pluginConfig);
}
