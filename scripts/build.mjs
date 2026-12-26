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

const version = JSON.parse(await readFile("package.json","utf8")).version;
const html=await readFile(join(dest,"index.html"),"utf8");
if(!html.includes("main.js?v="+version)||!(await readFile("src-ts/main.ts","utf8")).includes('"v'+version+'"'))throw Error("Release version mismatch");
const assets=["./index.html","./manifest.json","./icon-192.png"];
for(const folder of ["src","css"]){
  for(const path of await readdir(join(dest,folder),{recursive:true})){
    if(/\.(?:m?js|css)$/.test(path)) assets.push("./"+folder+"/"+path.replaceAll("\\","/"));
  }
}
const sdk=[...html.matchAll(/src="(https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+)"/g)].map(m=>m[1]);
const sw=await readFile("sw.js","utf8");
await writeFile(join(dest,"sw.js"),sw.replace("__RELEASE__",version).replace("/*ASSETS*/[]",JSON.stringify(assets)).replace("/*SDK*/[]",JSON.stringify(sdk)));
console.log("Vyaj Cases Pro v"+version+" built with "+assets.length+" offline assets");
