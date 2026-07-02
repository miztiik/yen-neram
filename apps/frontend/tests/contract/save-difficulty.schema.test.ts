import { describe, expect, it } from "vitest";

import { InProgressSchema } from "@/shared/schemas/5-in-a-row.save.schema.js";

// Contract for the in-progress save's difficulty field (2026-07-02). The tier a
// run STARTED at is baked into the run (not just the global app-pref) so a
// mid-game reload resumes the exact spawn count -- changing the global pref never
// mutates a live run. Additive + optional like rng_cursor: an older save parses
// fine and the host falls back to the app-pref default. No schema_version bump.

function emptyBoard(): unknown[][] {
  const row: unknown[] = [null, null, null, null, null, null, null, null, null];
  return [[...row], [...row], [...row], [...row], [...row], [...row], [...row], [...row], [...row]];
}

function baseInProgress(): Record<string, unknown> {
  return {
    board: emptyBoard(),
    selected_cell: null,
    next_preview: [],
    score: 0,
    turn_seed: 42,
    undo: { available: true, snapshot: null },
    mode_state: { kind: "infinite" },
  };
}

describe("InProgress difficulty contract (2026-07-02)", () => {
  it("round-trips each difficulty tier", () => {
    for (const d of ["easy", "medium", "hard"] as const) {
      const r = InProgressSchema.safeParse({ ...baseInProgress(), difficulty: d });
      expect(r.success).toBe(true);
      if (r.success) expect(r.data.difficulty).toBe(d);
    }
  });

  it("back-compat: an in_progress without difficulty parses; field undefined (resume falls back to the pref)", () => {
    const r = InProgressSchema.safeParse(baseInProgress());
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.difficulty).toBeUndefined();
  });

  it("rejects an unknown difficulty value", () => {
    expect(InProgressSchema.safeParse({ ...baseInProgress(), difficulty: "insane" }).success).toBe(
      false,
    );
  });

  it("stays strict: an unknown in_progress key is still rejected", () => {
    expect(InProgressSchema.safeParse({ ...baseInProgress(), bogus: 1 }).success).toBe(false);
  });
});
