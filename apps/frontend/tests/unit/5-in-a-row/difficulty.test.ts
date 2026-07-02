import { describe, expect, it } from "vitest";

import {
  applyDifficulty,
  asDifficulty,
  DEFAULT_DIFFICULTY,
  DIFFICULTIES,
  DIFFICULTY_PROFILES,
} from "@/games/5-in-a-row/difficulty.js";

// Contract for the difficulty tier table (council 2026-07-02). The profiles are
// merged onto the base balance at runtime and BYPASS BalanceSchema.superRefine
// (only balance.json is Zod-parsed), so the invariants that schema would enforce
// -- chiefly preview_count >= spawn_per_turn -- must be pinned here instead.
describe("difficulty profiles (contract)", () => {
  it("spawn_per_turn is 1 / 2 / 3 for easy / medium / hard (the user's core lever)", () => {
    expect(DIFFICULTY_PROFILES.easy.spawn_per_turn).toBe(1);
    expect(DIFFICULTY_PROFILES.medium.spawn_per_turn).toBe(2);
    expect(DIFFICULTY_PROFILES.hard.spawn_per_turn).toBe(3);
  });

  it("preview_count === spawn_per_turn on every tier (fairness + the preview>=spawn invariant)", () => {
    for (const tier of DIFFICULTIES) {
      const p = DIFFICULTY_PROFILES[tier];
      expect(p.preview_count).toBe(p.spawn_per_turn);
    }
  });

  it("num_run_groups is 1..6 on every tier (6 = the theme-art ceiling: motif-1..6, no 7th)", () => {
    for (const tier of DIFFICULTIES) {
      expect(DIFFICULTY_PROFILES[tier].num_run_groups).toBeGreaterThanOrEqual(1);
      expect(DIFFICULTY_PROFILES[tier].num_run_groups).toBeLessThanOrEqual(6);
    }
  });

  it("opening_cluster_size is a non-negative integer per tier", () => {
    for (const tier of DIFFICULTIES) {
      const n = DIFFICULTY_PROFILES[tier].opening_cluster_size;
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(0);
    }
  });

  it("shuffle_max: Easy unlimited, Medium finite and > 0, Hard 0", () => {
    expect(DIFFICULTY_PROFILES.easy.shuffle_max).toBe(Infinity);
    expect(Number.isFinite(DIFFICULTY_PROFILES.medium.shuffle_max)).toBe(true);
    expect(DIFFICULTY_PROFILES.medium.shuffle_max).toBeGreaterThan(0);
    expect(DIFFICULTY_PROFILES.hard.shuffle_max).toBe(0);
  });

  it("the curve is monotonic: pressure rises, assists fall, from easy to hard", () => {
    const { easy, medium, hard } = DIFFICULTY_PROFILES;
    // Pressure knobs rise (or hold) with difficulty.
    expect(easy.spawn_per_turn).toBeLessThanOrEqual(medium.spawn_per_turn);
    expect(medium.spawn_per_turn).toBeLessThanOrEqual(hard.spawn_per_turn);
    expect(easy.num_run_groups).toBeLessThanOrEqual(medium.num_run_groups);
    expect(medium.num_run_groups).toBeLessThanOrEqual(hard.num_run_groups);
    // Assist knobs fall (or hold) with difficulty.
    expect(easy.opening_cluster_size).toBeGreaterThanOrEqual(medium.opening_cluster_size);
    expect(medium.opening_cluster_size).toBeGreaterThanOrEqual(hard.opening_cluster_size);
    expect(easy.shuffle_max).toBeGreaterThanOrEqual(medium.shuffle_max);
    expect(medium.shuffle_max).toBeGreaterThanOrEqual(hard.shuffle_max);
  });

  it("DEFAULT_DIFFICULTY is medium (user call: friendlier than the shipped 3-per-turn)", () => {
    expect(DEFAULT_DIFFICULTY).toBe("medium");
  });

  it("asDifficulty narrows the three valid tiers and rejects anything else", () => {
    expect(asDifficulty("easy")).toBe("easy");
    expect(asDifficulty("medium")).toBe("medium");
    expect(asDifficulty("hard")).toBe("hard");
    expect(asDifficulty("insane")).toBeNull();
    expect(asDifficulty(undefined)).toBeNull();
    expect(asDifficulty(3)).toBeNull();
    expect(asDifficulty(null)).toBeNull();
  });

  it("applyDifficulty overlays ONLY the tier knobs and leaves the rest untouched (pure)", () => {
    const base = {
      board_size: 9,
      min_line_length: 5,
      num_run_groups: 6,
      spawn_per_turn: 3,
      preview_count: 3,
      opening_cluster_size: 3,
      initial_seed_count: 5,
      intersection_bonus: 1.5,
    };
    const easy = applyDifficulty(base, "easy");
    // Difficulty-scoped knobs are overridden to the Easy profile.
    expect(easy.spawn_per_turn).toBe(1);
    expect(easy.preview_count).toBe(1);
    expect(easy.num_run_groups).toBe(4);
    expect(easy.opening_cluster_size).toBe(4);
    // Everything else carries through untouched.
    expect(easy.min_line_length).toBe(5);
    expect(easy.initial_seed_count).toBe(5);
    expect(easy.intersection_bonus).toBe(1.5);
    // Pure: the base object is not mutated.
    expect(base.spawn_per_turn).toBe(3);
    expect(base.num_run_groups).toBe(6);
  });
});
