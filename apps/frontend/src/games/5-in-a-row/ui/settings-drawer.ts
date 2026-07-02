// Settings drawer for 5-in-a-row. Slides in from the right edge over a
// dimming backdrop. The drawer is purely view + DOM events; all behaviour
// (theme swap, preference persistence, save mutations, reload) is routed
// through the `SettingsActions` callbacks the game mount supplies.
//
// Co-located helpers (kept here to keep `index.ts` lean per the PR brief):
//   - AppPrefsSchema + read/write/update for the `yn:app` blob.
//   - discoverAvailableThemes() that reads the generated theme index.

import { z } from "zod";

import { SAVE_KEY_APP, readJson, writeJson } from "@/shared/save/index.js";
import { ThemeIndexSchema } from "@/shared/schemas/theme-index.schema.js";
import { assetPaths } from "@/shared/asset-paths.js";
import type { TileSize } from "./board-view.js";
import type { Difficulty } from "../difficulty.js";

// ---- Public types ----------------------------------------------------------

export type SettingsState = {
  themeId: string;
  difficulty: Difficulty;
  reduceMotion: boolean;
  pathPreviewEnabled: boolean;
  showNextPreview: boolean;
  previewBounceEnabled: boolean;
  tileSize: TileSize;
};

export type SettingsActions = {
  readonly onThemeChange: (themeId: string) => Promise<void> | void;
  readonly onDifficultyChange: (difficulty: Difficulty) => void;
  readonly onReduceMotionChange: (enabled: boolean) => void;
  readonly onPathPreviewChange: (enabled: boolean) => void;
  readonly onShowNextPreviewChange: (enabled: boolean) => void;
  readonly onPreviewBounceChange: (enabled: boolean) => void;
  readonly onTileSizeChange: (size: TileSize) => void;
  // Navigate-section actions (relocated from the bottom bar 2026-06-08
  // per ADR-0019). All three are "I want to leave this run" intents
  // and now share the Menu drawer's top section.
  readonly onBackToHome: () => void;
  readonly onRestartGame: () => Promise<void> | void;
  readonly onModeSwitch: () => Promise<void> | void;
  // Danger-zone (kept for parity / discoverability).
  readonly onResetGame: () => Promise<void> | void;
  readonly onClearHighScores: () => Promise<void> | void;
  readonly onShowHowToPlay: () => void;
  readonly onShowLeaderboard: () => void;
  // Fired when the drawer closes for any reason (X button, Escape,
  // backdrop click, or programmatic close). Lets the caller resume
  // anything it paused for the duration of the drawer (e.g., the
  // timed-mode countdown). Optional so existing callers don't break.
  readonly onClose?: () => void;
};

export type AvailableTheme = {
  readonly id: string;
  readonly displayName: string;
};

// ---- App preferences (yn:app) ---------------------------------------------
//
// Inline schema co-located with its only readers/writers. Additive bumps:
// missing fields fall back to the default applied at the call site.

// Tile-size preference values (ADR-0026). The literal tuple is
// `satisfies`-guarded against the renderer's TileSize so the persisted enum
// can never silently drift from the geometry tiers in board-view.ts. Written
// inline (not imported) so this module stays free of a runtime board-view
// import (and its CSS side-effect); the type-only import above is erased.
const TILE_SIZE_VALUES = ["small", "medium", "large"] as const satisfies readonly TileSize[];
// Line-clear style values: a FROZEN back-compat enum (ADR-0030 -> ADR-0032).
// The clear-style PICKER was retired in ADR-0032 (the clear is now one
// signature), but a returning player may still have `clear_style` persisted in
// their yn:app blob with any of these three legacy values. The schema must keep
// accepting them so a `.strict()` parse does not reject the blob and wipe every
// OTHER pref (theme, reduce-motion, tile size...). The field is now
// vestigial/ignored; this list is intentionally decoupled from the renderer's
// (now 2-value) ClearStyle and frozen at the three values that ever shipped.
const CLEAR_STYLE_VALUES = ["shockwave", "from-coin", "flash"] as const;

export const AppPrefsSchema = z
  .object({
    schema_version: z.literal(1),
    selected_theme: z.string().min(1).optional(),
    reduce_motion: z.boolean().optional(),
    path_preview_enabled: z.boolean().optional(),
    show_next_preview: z.boolean().optional(),
    // Subtle scale 1.00 -> 1.06 -> 1.00 breathing on preview motifs.
    // Default on at the call site; persists when the player toggles it off.
    preview_bounce_enabled: z.boolean().optional(),
    // How much of each cell the theme motif fills (ADR-0026). Additive +
    // optional: a pref blob written before this field shipped parses fine and
    // falls back to "medium" at the call site, so no schema_version bump /
    // read-side migration is needed (Holy Law #11, additive case).
    tile_size: z.enum(TILE_SIZE_VALUES).optional(),
    // Last-picked difficulty tier (2026-07-02) = the DEFAULT for the next
    // Infinite/Timed run only. The RUNNING tier lives on the save's in_progress
    // (so reload resumes it); this is just the picker default. Additive +
    // optional like tile_size -- an older blob parses and falls back to
    // DEFAULT_DIFFICULTY at the call site. No schema_version bump.
    difficulty: z.enum(["easy", "medium", "hard"]).optional(),
    // Line-clear animation style: VESTIGIAL since ADR-0032 retired the picker
    // (the clear is now one signature). Kept as a tolerated/ignored optional
    // field so a returning player's persisted value still parses under
    // `.strict()` instead of nulling the whole blob. A future schema_version
    // bump + migrator can drop the key.
    clear_style: z.enum(CLEAR_STYLE_VALUES).optional(),
    last_mode: z.enum(["infinite", "max-points", "timed"]).nullable().optional(),
  })
  .strict();

export type AppPrefs = z.infer<typeof AppPrefsSchema>;

export function readAppPrefs(): AppPrefs {
  const v = readJson(SAVE_KEY_APP, AppPrefsSchema);
  return v ?? { schema_version: 1 };
}

export function writeAppPrefs(prefs: AppPrefs): void {
  writeJson(SAVE_KEY_APP, AppPrefsSchema.parse(prefs));
}

export function updateAppPref(patch: Partial<Omit<AppPrefs, "schema_version">>): void {
  const cur = readAppPrefs();
  writeAppPrefs({ ...cur, ...patch, schema_version: 1 });
}

// ---- Theme discovery -------------------------------------------------------
//
// The roster is read from the generated `/assets/themes/index.json` (ADR-0023),
// a build-time projection of the per-theme manifests. One fetch, no per-theme
// probing. If the index is missing or invalid (e.g. a flaky first paint before
// the bundle settled) fall back to the canonical theme so the picker is never
// empty.

const FALLBACK_THEME: AvailableTheme = { id: "tropical-fruits", displayName: "Tropical Fruits" };

export async function discoverAvailableThemes(): Promise<AvailableTheme[]> {
  try {
    const r = await fetch(assetPaths.themesIndex());
    if (!r.ok) return [FALLBACK_THEME];
    const raw: unknown = await r.json();
    const parsed = ThemeIndexSchema.safeParse(raw);
    if (!parsed.success) return [FALLBACK_THEME];
    return parsed.data.themes.map((t) => ({ id: t.id, displayName: t.display_name }));
  } catch {
    return [FALLBACK_THEME];
  }
}

// ---- DOM helpers -----------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Section wrapper. The heading stays a REAL <h3> (a11y landmark + the e2e
// "Navigate" heading selector keys off it), but was restyled 2026-07-02 from
// shouting UPPERCASE + wide tracking to a small normal-case muted label; groups
// are set apart by a 1px hairline rule + top padding instead of a loud header
// (Jony). `divider = false` for the first in-body group so it has no rule above.
function makeSection(title: string, divider = true): HTMLElement {
  const wrap = el(
    "section",
    divider ? "flex flex-col gap-2 border-t border-yn-border pt-4" : "flex flex-col gap-2",
  );
  wrap.appendChild(el("h3", "text-xs font-semibold text-yn-muted", title));
  return wrap;
}

// iOS-style sliding switch (Jony 2026-07-02): a track + knob replaces the old
// "On"/"Off" word-pill so the Preferences group reads like a game menu, not a
// form. role=switch + aria-checked are preserved (a11y + the e2e switch
// selectors), and the label text stays EXACT (tests locate the row by it). The
// knob slide is a compositor-only transform; the media query drops it under
// reduce-motion. The knob POSITION is the state -- no On/Off words.
function makeToggle(
  label: string,
  initial: boolean,
  onChange: (v: boolean) => void,
): HTMLDivElement {
  const row = el("div", "flex items-center justify-between gap-3 py-1");
  row.appendChild(el("span", "text-sm text-yn-ink", label));
  const btn = document.createElement("button");
  btn.type = "button";
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-label", label);
  const knob = el(
    "span",
    "pointer-events-none absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none",
  );
  let on = initial;
  const apply = (): void => {
    btn.setAttribute("aria-checked", on ? "true" : "false");
    btn.className =
      "relative inline-flex shrink-0 w-11 h-6 rounded-full transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yn-accent " +
      (on ? "bg-yn-accent" : "bg-yn-border");
    knob.style.transform = on ? "translateX(20px)" : "translateX(0)";
  };
  btn.appendChild(knob);
  apply();
  btn.addEventListener("click", () => {
    on = !on;
    apply();
    onChange(on);
  });
  row.appendChild(btn);
  return row;
}

// Segmented radio control: a labelled 3-up row of mutually-exclusive options.
// Jony's pick over a dropdown/slider for a small fixed set of named steps
// (ADR-0026). Label on its own line, full-width equal-thirds group below so
// the words fit at the 320px drawer width. Each segment is role=radio with an
// accessible name == its label, so it is keyboard-reachable and the e2e test
// can target it by role+name.
function makeSegmented<T extends string>(
  label: string,
  options: readonly { readonly value: T; readonly label: string }[],
  initial: T,
  onChange: (value: T) => void,
  // Optional one-line helper for the SELECTED value only (2026-07-02). Difficulty
  // uses it ("2 chips a turn - a balanced pace.") so "Hard" alone is never
  // ambiguous; three static description lines would re-introduce the clutter we
  // are removing. Tile size passes nothing, so its behaviour is unchanged.
  describe?: (value: T) => string,
): HTMLElement {
  const wrap = el("div", "flex flex-col gap-1.5");
  wrap.appendChild(el("span", "text-sm text-yn-ink", label));
  const group = el(
    "div",
    "grid grid-cols-3 rounded-lg border border-yn-border divide-x divide-yn-border overflow-hidden",
  );
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", label);
  let current: T = initial;
  const helper =
    describe !== undefined ? el("p", "text-xs text-yn-muted", describe(current)) : null;
  const segments: { value: T; btn: HTMLButtonElement }[] = [];
  const style = (btn: HTMLButtonElement, on: boolean): void => {
    btn.className = on
      ? "px-3 py-1.5 text-xs font-semibold bg-yn-accent text-white"
      : "px-3 py-1.5 text-xs font-semibold bg-yn-tile text-yn-muted hover:bg-orange-200";
    btn.setAttribute("aria-checked", on ? "true" : "false");
  };
  for (const opt of options) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("role", "radio");
    btn.textContent = opt.label;
    style(btn, opt.value === current);
    btn.addEventListener("click", () => {
      if (current === opt.value) return;
      current = opt.value;
      for (const s of segments) style(s.btn, s.value === current);
      if (helper !== null && describe !== undefined) helper.textContent = describe(current);
      onChange(current);
    });
    segments.push({ value: opt.value, btn });
    group.appendChild(btn);
  }
  wrap.appendChild(group);
  if (helper !== null) wrap.appendChild(helper);
  return wrap;
}

// Demoted destructive action (Jony 2026-07-02): a quiet muted underline LINK, not
// a bordered button, so Reset / Clear read as rare exits rather than primary
// actions. The button NAME + the inline "Are you sure?" confirm are preserved.
function makeDestructiveLink(
  label: string,
  confirmLabel: string,
  onConfirm: () => Promise<void> | void,
): HTMLElement {
  const wrap = el("div", "flex flex-col gap-1");
  const button = document.createElement("button");
  button.type = "button";
  button.className =
    "self-start text-xs text-yn-muted underline underline-offset-2 hover:text-yn-ink";
  button.textContent = label;
  let confirmRow: HTMLElement | null = null;
  button.addEventListener("click", () => {
    if (confirmRow !== null) return;
    const row = el("div", "flex items-center gap-2");
    row.appendChild(el("span", "text-xs text-yn-muted", "Are you sure?"));
    const yes = document.createElement("button");
    yes.type = "button";
    yes.className = "px-2 py-0.5 rounded bg-yn-accent text-white text-xs font-semibold";
    yes.textContent = confirmLabel;
    yes.addEventListener("click", () => {
      void onConfirm();
    });
    const no = document.createElement("button");
    no.type = "button";
    no.className = "px-2 py-0.5 rounded text-yn-muted text-xs hover:text-yn-ink";
    no.textContent = "Cancel";
    no.addEventListener("click", () => {
      row.remove();
      confirmRow = null;
    });
    row.append(yes, no);
    wrap.appendChild(row);
    confirmRow = row;
  });
  wrap.appendChild(button);
  return wrap;
}

// Difficulty picker options + the one-line blurb for the SELECTED tier. Kept next
// to the drawer (its only consumer), like the tile-size list. The blurb surfaces
// the most legible levers per tier (spawn count + the mercy/none extreme) so the
// label is never ambiguous without three static description lines.
const DIFFICULTY_OPTIONS: readonly { readonly value: Difficulty; readonly label: string }[] = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];
function difficultyBlurb(d: Difficulty): string {
  if (d === "easy") return "1 chip a turn, fewer colours, unlimited shuffles.";
  if (d === "hard") return "3 chips a turn, more colours, no shuffle.";
  return "2 chips a turn - a balanced pace.";
}

// ---- openSettingsDrawer ----------------------------------------------------

export function openSettingsDrawer(
  parent: HTMLElement,
  state: SettingsState,
  availableThemes: readonly AvailableTheme[],
  actions: SettingsActions,
): () => void {
  const backdrop = el("div", "fixed inset-0 bg-black/50 z-40");
  const drawer = el(
    "aside",
    "fixed top-0 right-0 h-full w-80 max-w-[80vw] bg-yn-tile border-l border-yn-border shadow-xl overflow-y-auto p-6 flex flex-col gap-4 z-50",
  );
  drawer.setAttribute("role", "dialog");
  // Drawer renamed "Settings" -> "Menu" 2026-06-08 (ADR-0019). It now
  // hosts Navigate (Back / Restart / Switch mode) as its first
  // section in addition to the existing Theme / Display / Help /
  // Scores / Danger zone. "Settings" understated what the drawer does.
  drawer.setAttribute("aria-label", "Menu");

  // Header
  const header = el("div", "flex items-center justify-between");
  header.appendChild(el("h2", "text-lg font-semibold text-yn-ink", "Menu"));
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className =
    "px-3 py-1 rounded-lg bg-yn-tile text-yn-ink border border-yn-border hover:bg-orange-200 text-sm";
  closeBtn.textContent = "Close";
  header.appendChild(closeBtn);

  // Theme picker
  const themeSection = makeSection("Theme");
  const themeGrid = el("div", "grid grid-cols-3 gap-2");
  let selectedThemeId = state.themeId;
  const swatchButtons: HTMLButtonElement[] = [];
  const styleSwatch = (btn: HTMLButtonElement, isSelected: boolean): void => {
    btn.className = isSelected
      ? "flex flex-col items-center gap-1 p-2 rounded-lg border-2 border-yn-accent ring-2 ring-yn-accent bg-yn-bg text-yn-ink"
      : "flex flex-col items-center gap-1 p-2 rounded-lg border border-yn-border bg-yn-bg text-yn-muted hover:border-yn-accent";
  };
  for (const t of availableThemes) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset["themeId"] = t.id;
    btn.appendChild(el("span", "w-8 h-8 rounded-full bg-yn-accent"));
    btn.appendChild(el("span", "text-xs", t.displayName));
    styleSwatch(btn, t.id === selectedThemeId);
    btn.addEventListener("click", () => {
      const previous = selectedThemeId;
      selectedThemeId = t.id;
      for (const b of swatchButtons) styleSwatch(b, b.dataset["themeId"] === selectedThemeId);
      void Promise.resolve(actions.onThemeChange(t.id)).catch(() => {
        selectedThemeId = previous;
        for (const b of swatchButtons) styleSwatch(b, b.dataset["themeId"] === selectedThemeId);
      });
    });
    swatchButtons.push(btn);
    themeGrid.appendChild(btn);
  }
  if (availableThemes.length === 0) {
    themeGrid.appendChild(el("span", "text-xs text-yn-muted", "No themes available."));
  }
  themeSection.appendChild(themeGrid);

  // Display toggles
  const displaySection = makeSection("Display");
  displaySection.append(
    makeToggle("Reduce motion", state.reduceMotion, (v) => actions.onReduceMotionChange(v)),
    makeToggle("Path preview", state.pathPreviewEnabled, (v) => actions.onPathPreviewChange(v)),
    makeToggle("Show next 2 preview", state.showNextPreview, (v) =>
      actions.onShowNextPreviewChange(v),
    ),
    makeToggle("Preview bounce", state.previewBounceEnabled, (v) =>
      actions.onPreviewBounceChange(v),
    ),
    makeSegmented<TileSize>(
      "Tile size",
      [
        { value: "small", label: "Small" },
        { value: "medium", label: "Medium" },
        { value: "large", label: "Large" },
      ],
      state.tileSize,
      (v) => actions.onTileSizeChange(v),
    ),
  );

  // Navigate section (NEW 2026-06-08, ADR-0019). Top of the drawer so
  // "I want to leave this run" intents -- the three highest-frequency
  // navigation actions from the game screen -- are the first thing
  // the player sees. Previously: Back was a standalone bottom-bar
  // button; Switch mode was buried under a "Mode" section three
  // sections down; Restart did not exist (only Reset under Danger
  // zone, which read as destructive cleanup, not a normal play
  // intent). All three now share this Navigate section. Restart
  // skips the destructive confirm because abandoning a run is a
  // normal play action; Clear high scores stays under Danger zone
  // with the confirm.
  const navigateSection = makeSection("Navigate", false);
  const backToHomeBtn = document.createElement("button");
  backToHomeBtn.type = "button";
  backToHomeBtn.className =
    "flex items-center justify-between gap-2 px-4 py-2 rounded-lg bg-yn-tile text-yn-ink border border-yn-border hover:bg-orange-200 text-sm self-stretch";
  backToHomeBtn.innerHTML =
    '<span class="flex items-center gap-2"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 12l9-9 9 9"/><path d="M5 10v10h14V10"/></svg><span>Back to home</span></span><span aria-hidden="true">&rsaquo;</span>';
  backToHomeBtn.setAttribute("aria-label", "Back to home");
  backToHomeBtn.addEventListener("click", () => {
    close();
    actions.onBackToHome();
  });
  const restartBtn = document.createElement("button");
  restartBtn.type = "button";
  restartBtn.className =
    "flex items-center justify-between gap-2 px-4 py-2 rounded-lg bg-yn-tile text-yn-ink border border-yn-border hover:bg-orange-200 text-sm self-stretch";
  restartBtn.innerHTML =
    '<span class="flex items-center gap-2"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 3v6h6"/></svg><span>Restart this game</span></span><span aria-hidden="true">&rsaquo;</span>';
  restartBtn.setAttribute("aria-label", "Restart this game");
  restartBtn.addEventListener("click", () => {
    close();
    void actions.onRestartGame();
  });
  const switchModeBtn = document.createElement("button");
  switchModeBtn.type = "button";
  switchModeBtn.className =
    "flex items-center justify-between gap-2 px-4 py-2 rounded-lg bg-yn-tile text-yn-ink border border-yn-border hover:bg-orange-200 text-sm self-stretch";
  switchModeBtn.innerHTML =
    '<span class="flex items-center gap-2"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 7h13l-3-3"/><path d="M17 17H4l3 3"/></svg><span>Switch mode</span></span><span aria-hidden="true">&rsaquo;</span>';
  switchModeBtn.setAttribute("aria-label", "Switch mode");
  switchModeBtn.addEventListener("click", () => {
    close();
    void actions.onModeSwitch();
  });
  navigateSection.append(backToHomeBtn, restartBtn, switchModeBtn);

  // Difficulty picker (2026-07-02): segmented Easy / Medium / Hard with a one-line
  // blurb for the selected tier, placed high (right after the Navigate actions)
  // because it changes the RUN, unlike the display prefs. Changing it starts a
  // fresh run at the new tier (see the host onDifficultyChange); the daily mode
  // ignores it. The segmented control's own "Difficulty" label is the group
  // heading -- no separate h3, so there is no redundant "Difficulty / Difficulty".
  const difficultySection = el("section", "flex flex-col gap-2 border-t border-yn-border pt-4");
  difficultySection.appendChild(
    makeSegmented<Difficulty>(
      "Difficulty",
      DIFFICULTY_OPTIONS,
      state.difficulty,
      (d) => actions.onDifficultyChange(d),
      difficultyBlurb,
    ),
  );

  // Footer (Jony 2026-07-02): quiet info links (How to play / High Scores) over
  // demoted danger links (Reset game / Clear high scores), pinned to the bottom
  // via mt-auto. The old "Help", "Scores", and "Danger zone" heading sections are
  // gone -- rare actions do not earn a shouting header -- but every button NAME is
  // preserved for the e2e selectors + a11y, and the destructive confirm is intact.
  const footer = el("section", "mt-auto flex flex-col gap-3 border-t border-yn-border pt-4");
  const infoRow = el("div", "flex items-center gap-5");
  const helpBtn = document.createElement("button");
  helpBtn.type = "button";
  helpBtn.className = "text-sm text-yn-ink hover:text-yn-accent";
  helpBtn.textContent = "How to play";
  helpBtn.addEventListener("click", () => {
    actions.onShowHowToPlay();
  });
  const scoresBtn = document.createElement("button");
  scoresBtn.type = "button";
  scoresBtn.className = "text-sm text-yn-ink hover:text-yn-accent";
  scoresBtn.textContent = "High Scores";
  scoresBtn.addEventListener("click", () => {
    actions.onShowLeaderboard();
  });
  infoRow.append(helpBtn, scoresBtn);
  const dangerRow = el("div", "flex items-center gap-5");
  dangerRow.append(
    makeDestructiveLink("Reset game", "Reset", () => actions.onResetGame()),
    makeDestructiveLink("Clear high scores", "Clear", () => actions.onClearHighScores()),
  );
  footer.append(infoRow, dangerRow);

  drawer.append(header, navigateSection, difficultySection, themeSection, displaySection, footer);

  // Close lifecycle (Escape, backdrop, explicit close button).
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey);
    backdrop.remove();
    drawer.remove();
    if (actions.onClose !== undefined) actions.onClose();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };
  backdrop.addEventListener("click", () => close());
  closeBtn.addEventListener("click", () => close());
  document.addEventListener("keydown", onKey);

  parent.append(backdrop, drawer);
  closeBtn.focus();
  return close;
}
