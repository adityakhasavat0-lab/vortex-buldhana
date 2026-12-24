import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const source = resolve(root, "static");
const output = resolve(root, "www");

if (!existsSync(resolve(source, "index.html"))) {
  throw new Error(`Vortex web entry point was not found in ${source}.`);
}

await Promise.all([
  build({
    entryPoints: [resolve(source, "firebase-auth.js")],
    bundle: true,
    format: "iife",
    globalName: "VortexFirebaseAuth",
    target: ["es2020"],
    outfile: resolve(source, "firebase-auth.bundle.js")
  }),
  build({
    entryPoints: [resolve(source, "firebase-realtime.js")],
    bundle: true,
    format: "iife",
    globalName: "VortexFirebaseRealtime",
    target: ["es2020"],
    outfile: resolve(source, "firebase-realtime.bundle.js")
  })
]);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
cpSync(source, output, {
  recursive: true,
  force: true,
  filter: (path) =>
    !path.toLowerCase().endsWith(".apk") &&
    !path.endsWith(`${sep}media${sep}vinsta-test-reel.mp4`)
});
console.log(`Copied Vortex web assets from ${source} to ${output}.`);
