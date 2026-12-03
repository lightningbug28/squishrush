// YouTube Playables adapter. Rules this file enforces (from the certification docs):
// - SDK script is in index.html before game code (vite plugin injects it).
// - firstFrameReady before gameReady; gameReady only when interactive.
// - Saves only through loadData/saveData, and never save before loadData succeeded.
// - Pause/resume only via onPause/onResume (no Page Visibility API).
// - Audio follows isAudioEnabled/onAudioEnabledChange.
import type { AdHooks, Platform } from "./types.ts";

interface YtGame {
  IN_PLAYABLES_ENV: boolean;
  game: {
    firstFrameReady(): void;
    gameReady(): void;
    loadData(): Promise<string>;
    saveData(data: string): Promise<void>;
  };
  system: {
    isAudioEnabled(): boolean;
    onAudioEnabledChange(cb: (enabled: boolean) => void): () => void;
    onPause(cb: () => void): () => void;
    onResume(cb: () => void): () => void;
  };
  ads: {
    requestInterstitialAd(): Promise<void>;
    requestRewardedAd(rewardId: string): Promise<boolean>;
  };
  engagement: { sendScore(score: { value: number }): Promise<void> };
  health: { logError(): void; logWarning(): void };
}

declare const ytgame: YtGame | undefined;

const sdk = (): YtGame | null => (typeof ytgame !== "undefined" ? ytgame : null);

let loaded = false;

const platform: Platform = {
  id: "youtube",
  adsSupported: true,
  async init() {
    window.addEventListener("error", () => sdk()?.health.logError());
    window.addEventListener("unhandledrejection", () => sdk()?.health.logWarning());
  },
  loadingStart() {},
  loadingStop() {},
  firstFrameReady() { sdk()?.game.firstFrameReady(); },
  gameReady() { sdk()?.game.gameReady(); },
  gameplayStart() {},
  gameplayStop() {},
  async load() {
    const y = sdk();
    if (!y) throw new Error("Playables SDK missing");
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const data = await y.game.loadData();
        loaded = true;
        return data || null;
      } catch (e) {
        lastError = e;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    throw lastError;
  },
  async save(data) {
    const y = sdk();
    if (!y || !loaded) return; // never overwrite cloud data we failed to read
    if (typeof data.isWellFormed === "function" && !data.isWellFormed()) return;
    await y.game.saveData(data);
  },
  audioEnabled() { return sdk()?.system.isAudioEnabled() ?? true; },
  onAudioChange(cb) { sdk()?.system.onAudioEnabledChange(cb); },
  onPause(cb) { sdk()?.system.onPause(cb); },
  onResume(cb) { sdk()?.system.onResume(cb); },
  async rewarded(rewardId: string, hooks: AdHooks) {
    const y = sdk();
    if (!y) return false;
    hooks.started();
    try {
      return await y.ads.requestRewardedAd(rewardId);
    } catch {
      return false;
    }
  },
  async interstitial(hooks: AdHooks) {
    const y = sdk();
    if (!y) return;
    hooks.started();
    try {
      await y.ads.requestInterstitialAd();
    } catch {
      /* unfilled or unavailable: carry on */
    }
  },
  submitScore(score) {
    const value = Math.min(Math.floor(score), Number.MAX_SAFE_INTEGER);
    sdk()?.engagement.sendScore({ value }).catch(() => {});
  },
  celebrate() {},
  reportProgress() {},
  deviceType() { return null; },
};

export default platform;
