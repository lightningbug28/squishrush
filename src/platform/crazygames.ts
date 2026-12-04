// CrazyGames HTML5 SDK v3 adapter.
// - SDK script in index.html before game code; `await SDK.init()` before use.
// - Progress lives in the Data module only (synced for logged-in users, local for guests).
// - settings.muteAudio overrides in-game audio.
// - Rewarded: grant only on adFinished, never on adError. Mute on adStarted, not on request.
import type { AdHooks, AdResult, Platform } from "./types.ts";
import { visibilityPause } from "./types.ts";

interface CrazySdk {
  init(): Promise<void>;
  environment: "local" | "crazygames" | "disabled";
  game: {
    gameplayStart(): void;
    gameplayStop(): void;
    loadingStart(): void;
    loadingStop(): void;
    happytime(): void;
    settings: { muteAudio?: boolean };
    addSettingsChangeListener(cb: (s: { muteAudio?: boolean }) => void): void;
    reportGameCompletedPercentage?(pct: number): void;
  };
  ad: {
    requestAd(type: "rewarded", cb: { adStarted?: () => void; adFinished?: () => void; adError?: (e: unknown) => void }): void;
    hasAdblock?(): Promise<boolean>;
  };
  data: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
  };
  user: { systemInfo?: { device?: { type?: "desktop" | "mobile" | "tablet" } } };
}

declare global {
  interface Window { CrazyGames?: { SDK: CrazySdk } }
}

const KEY = "squishrush";
let sdk: CrazySdk | null = null;
let ready = false;

let adsOff = false;

/** A stuck SDK must not keep the player on the loading screen. */
const within = <T>(ms: number, p: Promise<T>) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);

function rewardedAd(hooks: AdHooks): Promise<AdResult> {
  return new Promise((resolve) => {
    if (!sdk || !platform.adsSupported) return resolve("unavailable");
    try {
      sdk.ad.requestAd("rewarded", {
        adStarted: () => hooks.started(),
        adFinished: () => resolve("earned"),
        adError: (e) => {
          // Basic Launch, kids mode, offline mode and ad blockers: no ad will come, so hide the buttons for good.
          const code = (e as { code?: string } | undefined)?.code;
          if (code === "adsDisabled" || code === "adblock") adsOff = true;
          resolve("unavailable");
        },
      });
    } catch {
      resolve("unavailable");
    }
  });
}

const platform: Platform = {
  id: "crazygames",
  get adsSupported() { return ready && !adsOff; },
  async init() {
    sdk = window.CrazyGames?.SDK ?? null;
    if (!sdk || location.protocol === "file:") return; // opened from a folder: playable, without saves or ads
    try {
      await within(8000, sdk.init());
      ready = sdk.environment !== "disabled"; // on other sites every SDK call throws
    } catch {
      ready = false;
    }
    // Ad buttons must not show when an ad can't play. Don't hold up loading for the answer.
    if (ready) void sdk.ad.hasAdblock?.().then((on) => { adsOff ||= on; }, () => {});
  },
  loadingStart() { if (ready) sdk!.game.loadingStart(); },
  loadingStop() { if (ready) sdk!.game.loadingStop(); },
  firstFrameReady() {},
  gameReady() {},
  gameplayStart() { if (ready) sdk!.game.gameplayStart(); },
  gameplayStop() { if (ready) sdk!.game.gameplayStop(); },
  async load() {
    if (!ready) throw new Error("CrazyGames SDK unavailable");
    return sdk!.data.getItem(KEY);
  },
  async save(data) {
    if (ready) sdk!.data.setItem(KEY, data);
  },
  audioEnabled() { return !(ready && sdk!.game.settings.muteAudio); },
  onAudioChange(cb) { if (ready) sdk!.game.addSettingsChangeListener((s) => cb(!s.muteAudio)); },
  onPause(cb) { visibilityPause(cb, () => {}); },
  onResume(cb) { visibilityPause(() => {}, cb); },
  rewarded: (_id, hooks) => rewardedAd(hooks),
  submitScore() {},
  celebrate() { if (ready) sdk!.game.happytime(); },
  reportProgress(pct) { if (ready) sdk!.game.reportGameCompletedPercentage?.(Math.round(pct)); },
  deviceType() { return (ready && sdk!.user.systemInfo?.device?.type) || null; },
};

export default platform;
