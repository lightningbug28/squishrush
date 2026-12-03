// CrazyGames HTML5 SDK v3 adapter.
// - SDK script in index.html before game code; `await SDK.init()` before use.
// - Progress lives in the Data module only (synced for logged-in users, local for guests).
// - settings.muteAudio overrides in-game audio.
// - Rewarded: grant only on adFinished, never on adError. Mute on adStarted, not on request.
import type { AdHooks, Platform } from "./types.ts";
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
    requestAd(type: "midgame" | "rewarded", cb: { adStarted?: () => void; adFinished?: () => void; adError?: (e: unknown) => void }): void;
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

function ad(type: "midgame" | "rewarded", hooks: AdHooks): Promise<boolean> {
  return new Promise((resolve) => {
    if (!sdk || !ready || sdk.environment === "disabled") return resolve(false);
    sdk.ad.requestAd(type, {
      adStarted: () => hooks.started(),
      adFinished: () => resolve(true),
      adError: () => resolve(false),
    });
  });
}

const platform: Platform = {
  id: "crazygames",
  adsSupported: true,
  async init() {
    sdk = window.CrazyGames?.SDK ?? null;
    if (!sdk) return;
    try {
      await sdk.init();
      ready = true;
    } catch {
      ready = false;
    }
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
  rewarded: (_id, hooks) => ad("rewarded", hooks),
  interstitial: async (hooks) => { await ad("midgame", hooks); },
  submitScore() {},
  celebrate() { if (ready) sdk!.game.happytime(); },
  reportProgress(pct) { if (ready) sdk!.game.reportGameCompletedPercentage?.(Math.round(pct)); },
  deviceType() { return (ready && sdk!.user.systemInfo?.device?.type) || null; },
};

export default platform;
