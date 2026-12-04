// Standalone / local development adapter: localStorage saves, no real ads.
// `?fakeads=1` simulates ad flows so they can be tested without a portal.
import type { AdHooks, AdResult, Platform } from "./types.ts";
import { visibilityPause } from "./types.ts";

const KEY = "squishrush-save";
const fakeAds = new URLSearchParams(location.search).has("fakeads");

async function fakeAd(hooks: AdHooks): Promise<AdResult> {
  hooks.started();
  const el = document.createElement("div");
  el.className = "fake-ad";
  el.textContent = "Ad playing (simulated)";
  document.body.append(el);
  await new Promise((r) => setTimeout(r, 1500));
  el.remove();
  return "earned";
}

const platform: Platform = {
  id: "standalone",
  adsSupported: fakeAds,
  async init() {},
  loadingStart() {},
  loadingStop() {},
  firstFrameReady() {},
  gameReady() {},
  gameplayStart() {},
  gameplayStop() {},
  async load() { return localStorage.getItem(KEY); },
  async save(data) { localStorage.setItem(KEY, data); },
  audioEnabled() { return true; },
  onAudioChange() {},
  onPause(cb) { visibilityPause(cb, () => {}); },
  onResume(cb) { visibilityPause(() => {}, cb); },
  rewarded: async (_id, hooks) => (fakeAds ? fakeAd(hooks) : "unavailable"),
  submitScore() {},
  celebrate() {},
  reportProgress() {},
  deviceType() { return null; },
};

export default platform;
