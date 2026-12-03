import { defineConfig, type Plugin } from "vite";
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

export default defineConfig(({ mode }) => {
  const m = (["standalone", "crazygames", "youtube"].includes(mode) ? mode : "standalone") as Mode;
  return {
    base: "./", // both platforms require relative paths
    plugins: [platformSdk(m)],
    resolve: {
      alias: { "virtual:platform": fileURLToPath(new URL(`./src/platform/${m}.ts`, import.meta.url)) },
    },
    build: {
      outDir: `dist/${m}`,
      emptyOutDir: true,
      target: "es2020",
      assetsInlineLimit: 0,
      modulePreload: { polyfill: false },
    },
    server: { host: true },
  };
});
