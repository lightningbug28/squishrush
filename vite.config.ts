import { defineConfig, type Plugin } from "vite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

type Mode = "standalone" | "crazygames" | "youtube";

// Each platform requires its SDK to load before any game code.
const SDK_TAGS: Record<Mode, string> = {
  standalone: "",
  crazygames: '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>',
  youtube: '<script src="https://www.youtube.com/game_api/v1"></script>',
};

function platformSdk(mode: Mode): Plugin {
  return {
    name: "platform-sdk",
    transformIndexHtml: (html) => html.replace("<!--PLATFORM_SDK-->", SDK_TAGS[mode]),
  };
}

/**
 * Lets a build's index.html be opened straight from a folder. Browsers refuse module scripts there, and they refuse
 * to hand image files to WebGL, so the toy art also ships as a script that is only loaded in that case.
 */
function opensFromFolder(): Plugin {
  const dir = "public/assets/";
  return {
    name: "opens-from-folder",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler: (html) => html.replace(/<script type="module" crossorigin/g, "<script defer").replace(/<link rel="stylesheet" crossorigin/g, '<link rel="stylesheet"'),
    },
    generateBundle() {
      const art = Object.fromEntries(readdirSync(dir).filter((f) => f.startsWith("squishy_"))
        .map((f) => [`assets/${f}`, `data:image/webp;base64,${readFileSync(dir + f).toString("base64")}`]));
      this.emitFile({ type: "asset", fileName: "assets/folder-art.js", source: `window.folderArt=${JSON.stringify(art)}` });
    },
  };
}

export default defineConfig(({ mode }) => {
  const m = (["standalone", "crazygames", "youtube"].includes(mode) ? mode : "standalone") as Mode;
  return {
    base: "./", // both platforms require relative paths
    plugins: [platformSdk(m), ...(m === "youtube" ? [] : [opensFromFolder()])],
    resolve: {
      alias: { "virtual:platform": fileURLToPath(new URL(`./src/platform/${m}.ts`, import.meta.url)) },
    },
    build: {
      outDir: `dist/${m}`,
      emptyOutDir: true,
      target: "es2020",
      assetsInlineLimit: 0,
      modulePreload: { polyfill: false },
      rollupOptions: m === "youtube" ? {} : { output: { format: "iife" } },
    },
    server: { host: true },
  };
});
