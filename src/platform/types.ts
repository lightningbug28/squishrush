// The game talks only to this interface. One implementation is bundled per build
// (vite alias `virtual:platform`), so YouTube builds never contain CrazyGames code and vice versa.

export interface AdHooks {
  /** Called when the ad actually starts playing: mute and block input. */
  started(): void;
}

export interface Platform {
  readonly id: "standalone" | "crazygames" | "youtube";
  /** Whether this platform can show ads at all in this environment. */
  readonly adsSupported: boolean;
  init(): Promise<void>;
  loadingStart(): void;
  loadingStop(): void;
  firstFrameReady(): void;
  gameReady(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  /** Resolves with the saved string ("" or null for none). Rejects if storage is unreachable. */
  load(): Promise<string | null>;
  save(data: string): Promise<void>;
  audioEnabled(): boolean;
  onAudioChange(cb: (enabled: boolean) => void): void;
  onPause(cb: () => void): void;
  onResume(cb: () => void): void;
  /** Resolves true only if the reward was earned. Never rejects. */
  rewarded(rewardId: string, hooks: AdHooks): Promise<boolean>;
  /** Resolves when done or skipped. Never rejects. */
  interstitial(hooks: AdHooks): Promise<void>;
  submitScore(score: number): void;
  celebrate(): void;
  reportProgress(percent: number): void;
  deviceType(): "desktop" | "mobile" | "tablet" | null;
}

/** Shared page-visibility pause for platforms that allow it (YouTube forbids it). */
export function visibilityPause(onPause: () => void, onResume: () => void): void {
  document.addEventListener("visibilitychange", () => (document.hidden ? onPause() : onResume()));
}
