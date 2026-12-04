// The game talks only to this interface. One implementation is bundled per build
// (vite alias `virtual:platform`), so YouTube builds never contain CrazyGames code and vice versa.

export interface AdHooks {
  /** Called when the ad actually starts playing: mute and block input. */
  started(): void;
}

/** "closed" = the player left the ad early (no reward); "unavailable" = there was no ad to show. */
export type AdResult = "earned" | "closed" | "unavailable";

export interface Platform {
  readonly id: "standalone" | "crazygames" | "youtube";
  /** Whether ads can be shown here at all (read after init). */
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
  /** The only ad type in the game: optional, asked for by the player. Never rejects. */
  rewarded(rewardId: string, hooks: AdHooks): Promise<AdResult>;
  submitScore(score: number): void;
  celebrate(): void;
  reportProgress(percent: number): void;
  deviceType(): "desktop" | "mobile" | "tablet" | null;
}

/** Shared page-visibility pause for platforms that allow it (YouTube forbids it). */
export function visibilityPause(onPause: () => void, onResume: () => void): void {
  document.addEventListener("visibilitychange", () => (document.hidden ? onPause() : onResume()));
}
