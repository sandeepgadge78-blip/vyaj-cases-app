import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

const pkgDir = join("android", "app", "src", "main", "java", "com", "vyaj", "casespro");
await mkdir(pkgDir, { recursive: true });
await copyFile(join("android-native", "VyajNativePlugin.java"), join(pkgDir, "VyajNativePlugin.java"));

// Register plugin in MainActivity.java
const mainActPath = join(pkgDir, "MainActivity.java");
if (existsSync(mainActPath)) {
  let ma = await readFile(mainActPath, "utf8");
  if (!ma.includes("VyajNativePlugin.class")) {
    ma = ma.replace(
      "public class MainActivity extends BridgeActivity {}",
      `public class MainActivity extends BridgeActivity {\n    @Override\n    public void onCreate(android.os.Bundle savedInstanceState) {\n        registerPlugin(VyajNativePlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n}`
    );
    await writeFile(mainActPath, ma, "utf8");
  }
}

// Add ML Kit Devanagari OCR + AndroidX Biometric to android/app/build.gradle
const gradlePath = join("android", "app", "build.gradle");
let gr = await readFile(gradlePath, "utf8");
const deps = [
  '    implementation "com.google.mlkit:text-recognition-devanagari:16.0.1"',
  '    implementation "androidx.biometric:biometric:1.1.0"'
];
if (!gr.includes("text-recognition-devanagari")) {
  gr = gr.replace("dependencies {", "dependencies {\n" + deps.join("\n"));
  await writeFile(gradlePath, gr, "utf8");
}

// Copy app icon (legacy + Android 8+ adaptive foreground/background) to all mipmap folders
if (existsSync("icon-512.png")) {
  const fgSrc = existsSync("icon-512-maskable.png") ? "icon-512-maskable.png" : "icon-512.png";
  for (const d of ["mipmap-hdpi", "mipmap-mdpi", "mipmap-xhdpi", "mipmap-xxhdpi", "mipmap-xxxhdpi"]) {
    const dir = join("android", "app", "src", "main", "res", d);
    await mkdir(dir, { recursive: true });
    await copyFile("icon-512.png", join(dir, "ic_launcher.png")).catch(() => {});
    await copyFile("icon-512.png", join(dir, "ic_launcher_round.png")).catch(() => {});
    await copyFile(fgSrc, join(dir, "ic_launcher_foreground.png")).catch(() => {});
  }
  const valuesDir = join("android", "app", "src", "main", "res", "values");
  await mkdir(valuesDir, { recursive: true });
  await writeFile(
    join(valuesDir, "ic_launcher_background.xml"),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#152847</color>\n</resources>\n'
  );
  const anydpiDir = join("android", "app", "src", "main", "res", "mipmap-anydpi-v26");
  await mkdir(anydpiDir, { recursive: true });
  const adaptiveXml = '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n';
  await writeFile(join(anydpiDir, "ic_launcher.xml"), adaptiveXml);
  await writeFile(join(anydpiDir, "ic_launcher_round.xml"), adaptiveXml);
}
console.log("Android native plugin (ML Kit Devanagari + PdfRenderer + Biometric + FLAG_SECURE) configured!");

import { readFileSync as __rV, writeFileSync as __wV, existsSync as __eV } from 'node:fs';
if (__eV('android/variables.gradle')) {
  let __vc = __rV('android/variables.gradle', 'utf8');
  if (!__vc.includes('rgcfaIncludeGoogle')) {
    __vc = __vc.replace('ext {', 'ext {\n    rgcfaIncludeGoogle = true');
    __wV('android/variables.gradle', __vc);
  }
}

import { readFileSync as __rBG, writeFileSync as __wBG, existsSync as __eBG } from 'node:fs';
if (__eBG('android/app/build.gradle')) {
  let __bg = __rBG('android/app/build.gradle', 'utf8');
  if (!__bg.includes('vyaj-debug.keystore')) {
    __bg = __bg.replace(/android\s*\{/, 'android {\n    signingConfigs {\n        debug {\n            storeFile file("vyaj-debug.keystore")\n            storePassword "android"\n            keyAlias "androiddebugkey"\n            keyPassword "android"\n        }\n    }');
    __wBG('android/app/build.gradle', __bg);
  }
}
