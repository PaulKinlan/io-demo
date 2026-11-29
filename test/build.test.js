import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("vite build produces dist/index.html, dist/carousel.html, and bundled assets", () => {
  execFileSync("npm", ["run", "build"], {
    cwd: rootDir,
    stdio: "pipe",
  });

  const distDir = resolve(rootDir, "dist");
  const indexHtmlPath = resolve(distDir, "index.html");
  const carouselHtmlPath = resolve(distDir, "carousel.html");
  const assetsDir = resolve(distDir, "assets");

  assert.equal(existsSync(indexHtmlPath), true, "dist/index.html should exist");
  assert.equal(existsSync(carouselHtmlPath), true, "dist/carousel.html should exist");
  assert.equal(existsSync(assetsDir), true, "dist/assets should exist");
  assert.equal(existsSync(resolve(distDir, "css/style.css")), true, "dist/css/style.css should be copied from public/");

  const indexHtml = readFileSync(indexHtmlPath, "utf8");
  assert.match(indexHtml, /<script type="module"[^>]+src="\.\/assets\/main-[^"]+\.js"/);
  assert.match(indexHtml, /<option value="ja">/);
  assert.match(indexHtml, /<\/html>\s*$/);

  const carouselHtml = readFileSync(carouselHtmlPath, "utf8");
  assert.match(carouselHtml, /<link rel="stylesheet"[^>]+href="\.\/assets\/carousel-[^"]+\.css"/);
  assert.match(carouselHtml, /<\/html>\s*$/);

  const assetFiles = readdirSync(assetsDir);
  assert.ok(
    assetFiles.some((f) => /^main-.*\.js$/.test(f)),
    "expected bundled main-*.js in dist/assets"
  );
  assert.ok(
    assetFiles.some((f) => /^carousel-.*\.css$/.test(f)),
    "expected bundled carousel-*.css in dist/assets"
  );
});
