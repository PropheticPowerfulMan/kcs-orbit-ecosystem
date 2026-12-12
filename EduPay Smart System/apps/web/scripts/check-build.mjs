import { readFileSync, existsSync } from "node:fs";
import { resolve, relative, isAbsolute, sep } from "node:path";
import assert from "node:assert/strict";
const base = process.env.VITE_BASE_PATH || (process.env.GITHUB_PAGES === "true" ? "/EduPay-Smart-System/" : "/");
const html = readFileSync("dist/index.html", "utf8");
const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(match => match[1]);
assert(assets.some(url => url.endsWith(".js")), "Missing application entry script");
for (const url of assets) {
  assert(url.startsWith(base), `Unexpected asset base: ${url}`);
  const file = resolve("dist", url.slice(base.length));
  const within = relative(resolve("dist"), file);
  assert(!isAbsolute(within) && within !== ".." && !within.startsWith(".." + sep) && existsSync(file), `Missing build asset: ${url}`);
}
if ((process.env.VITE_DISABLE_PWA || "").toLowerCase() !== "true") {
const manifest = JSON.parse(readFileSync("dist/manifest.webmanifest", "utf8"));
assert.equal(manifest.scope, base, "PWA scope differs from the hosting path");
assert.equal(manifest.start_url, base + "#/", "PWA start URL differs from the hosting path");
console.log(`PWA scope checked: ${manifest.scope}`);
}
console.log(`Build artifact check passed: ${assets.length} entry assets, base ${base}`);
