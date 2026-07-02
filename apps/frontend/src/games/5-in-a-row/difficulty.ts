// Player-facing difficulty tiers for 5-in-a-row (custom-agent council 2026-07-02).
// Pure config: no DOM, no save, no UI imports. Maps a tier to the tuning
// overrides that shape the difficulty curve.
//
// SCOPE: difficulty governs the Infinite and Timed modes. The daily "Max Points"
// mode does NOT apply a profile -- it runs at the canonical balance.json config
// for every player so the shared daily board stays identical regardless of the
// player's difficulty pick (see index.ts mount + docs/concepts/
// 5-in-a-row-gameplay.md).

export type Difficulty = "easy" | "medium" | "hard";

export const DIFFICULTIES: readonly Difficulty[] = ["easy", "medium", "hard"];

export type DifficultyProfile = {
  // Chips that spawn on a non-clearing move (the core lever the player asked for).
  readonly spawn_per_turn: number;
  // Ghost previews shown. KEPT EQUAL to spawn_per_turn per tier so every ghost is
  // a chip that actually lands -- the preview stays an honest promise -- AND the
  // merged effective balance (which BYPASSES BalanceSchema.superRefine, since only
  // balance.json is parsed) can never violate preview_count >= spawn_per_turn.
  readonly preview_count: number;
  // Distinct colours in play. Fewer colours = lines form more readily. CAPPED at
  // 6 by the theme art: every theme ships exactly motif-1..6, so there is no 7th
  // colour to render (a hard ceiling, not a tuning choice).
  readonly num_run_groups: number;
  // Opening same-colour run planted in the initial seed. Bigger = a faster first
  // clear; Easy hands a newcomer an almost-finished line so the first-60-seconds
  // win is inevitable (Palm). 0 = no gift (pure-random opening).
  readonly opening_cluster_size: number;
  // Stuck-valve shuffles allowed per run. Infinity = unlimited (Easy mercy valve);
  // 0 = none (Hard earns no lifeline). Runtime-only -- never persisted, so the
  // non-finite value is safe.
  readonly shuffle_max: number;
};

// The tier table. preview_count === spawn_per_turn on every row (invariant above);
// num_run_groups <= 6 on every row (theme-art ceiling above). Both are asserted by
// difficulty-profile.test.ts so a future edit that breaks them fails loudly.
export const DIFFICULTY_PROFILES: Readonly<Record<Difficulty, DifficultyProfile>> = {
  easy: {
    spawn_per_turn: 1,
    preview_count: 1,
    num_run_groups: 4,
    opening_cluster_size: 4,
    shuffle_max: Infinity,
  },
  medium: {
    spawn_per_turn: 2,
    preview_count: 2,
    num_run_groups: 5,
    opening_cluster_size: 3,
    shuffle_max: 3,
  },
  hard: {
    spawn_per_turn: 3,
    preview_count: 3,
    num_run_groups: 6,
    opening_cluster_size: 0,
    shuffle_max: 0,
  },
};

// The tier a brand-new player starts on (user call 2026-07-02: Medium -- friendlier
// than the shipped 3-per-turn, still genre-standard Color Lines pace).
export const DEFAULT_DIFFICULTY: Difficulty = "medium";

// Narrow an arbitrary string (a persisted pref / URL param) to a Difficulty, or
// null if it isn't one. Keeps the enum in ONE place for readers that hold a raw
// string (save-blob field, app-pref field) without importing Zod.
export function asDifficulty(value: unknown): Difficulty | null {
  return value === "easy" || value === "medium" || value === "hard" ? value : null;
}

// Overlay a tier's tuning onto a base balance-like object. Only the difficulty-
// scoped knobs are overridden; everything else (min_line_length -- the game's
// identity -- reward/clear timings, ...) carries through untouched. Pure: returns
// a NEW object, never mutates `base`.
export function applyDifficulty<
  T extends {
    spawn_per_turn: number;
    preview_count: number;
    num_run_groups: number;
    opening_cluster_size?: number;
  },
>(base: T, tier: Difficulty): T {
  const profile = DIFFICULTY_PROFILES[tier];
  return {
    ...base,
    spawn_per_turn: profile.spawn_per_turn,
    preview_count: profile.preview_count,
    num_run_groups: profile.num_run_groups,
    opening_cluster_size: profile.opening_cluster_size,
  };
}
