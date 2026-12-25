import { mkdir, copyFile, cp, readdir, readFile, writeFile, rm, access } from "node:fs/promises";
import { transform } from "esbuild";
import { join } from "node:path";

const dest = "dist";
await rm(dest, { recursive: true, force: true });
await mkdir(dest, { recursive: true });

for (const f of ["index.html", "privacy.html", "manifest.json", "icon.png", "icon-192.png", "icon-512.png", "icon-512-maskable.png", "sw.js"]) {
  await copyFile(f, join(dest, f));
}
for (const dir of ["css", "src"]) {
  await cp(dir, join(dest, dir), { recursive: true });
}
try {
  await access("src-case-files");
  await cp("src-case-files", join(dest, "src", "case-files"), { recursive: true });
} catch {}

async function minifyDir(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) await minifyDir(full);
    else if (/\.(m?js|css)$/.test(e.name)) {
      const code = await readFile(full, "utf8");
      const out = await transform(code, { loader: e.name.endsWith(".css") ? "css" : "js", minify: true, keepNames: true, target: "es2022" });
      await writeFile(full, out.code, "utf8");
    }
  }
}
await minifyDir(join(dest, "src"));
await minifyDir(join(dest, "css"));

const CACHE_VER = "2.0.10";
const mainJsPath = join(dest, "src", "main.js");
const mainJsCode = await readFile(mainJsPath, "utf8");
await writeFile(mainJsPath, mainJsCode.replace(/(\.\/features\/[a-z0-9-]+\.js)(["'])/g, `$1?v=${CACHE_VER}$2`), "utf8");
console.log("vyaj-cases-app v2.0 built & minified cleanly in dist/.");
