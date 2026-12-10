import { z } from "zod";
import { db, getMeta, setMeta, SCHEMA_VERSION, seedStarterRecipes } from "./db";

export const EXPORT_FORMAT = "waistline-export";
export const EXPORT_FORMAT_VERSION = 1;

const personal = z.object({ id: z.string(), profileId: z.string() }).passthrough();
const shared = z.object({ id: z.string(), householdId: z.string() }).passthrough();

export const ExportFile = z.object({
  format: z.literal(EXPORT_FORMAT),
  formatVersion: z.number().int().min(1).max(EXPORT_FORMAT_VERSION),
  // A backup from a newer app version may hold fields this version would misread or drop.
  schemaVersion: z.number().int().min(1).max(SCHEMA_VERSION, "made by a newer version of the app; update the app first"),
  exportedAt: z.string(),
  householdId: z.string(),
  activeProfileId: z.string(),
  profiles: z
    .array(z.object({ profileId: z.string(), householdId: z.string(), displayName: z.string() }).passthrough())
    .min(1),
  personal: z.object({
    measurements: z.array(
      personal.extend({ kind: z.enum(["waist", "weight"]), value: z.number().positive(), date: z.string() }),
    ),
    workouts: z.array(personal),
    mealLogs: z.array(personal),
    dayPlans: z.array(personal),
    favourites: z.array(personal),
    preferences: z.array(personal),
    chats: z.array(personal),
    proposals: z.array(personal),
  }),
  shared: z.object({
    pantry: z.array(shared),
    recipes: z.array(shared),
  }),
});
export type ExportFile = z.infer<typeof ExportFile>;

export async function buildExport(): Promise<ExportFile> {
  const [householdId, activeProfileId] = await Promise.all([
    getMeta<string>("householdId"),
    getMeta<string>("activeProfileId"),
  ]);
  const data = {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    householdId: householdId!,
    activeProfileId: activeProfileId!,
    profiles: await db.profiles.toArray(),
    personal: {
      measurements: await db.measurements.toArray(),
      workouts: await db.workouts.toArray(),
      mealLogs: await db.mealLogs.toArray(),
      dayPlans: await db.dayPlans.toArray(),
      favourites: await db.favourites.toArray(),
      preferences: await db.preferences.toArray(),
      chats: await db.chats.toArray(),
      proposals: await db.proposals.toArray(),
    },
    shared: {
      pantry: await db.pantry.toArray(),
      // Starter recipes are re-created on import, so only export your own.
      recipes: (await db.recipes.toArray()).filter((r) => r.source !== "starter"),
    },
  };
  return data as unknown as ExportFile;
}

export async function downloadExport() {
  const data = await buildExport();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `waistline-export-${data.exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  await setMeta("lastExportAt", Date.now());
}

export interface ImportSummary {
  file: ExportFile;
  profiles: number;
  measurements: number;
  workouts: number;
  mealLogs: number;
  pantry: number;
}

export function parseImport(text: string): ImportSummary {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  const parsed = ExportFile.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`That doesn't look like a Waistline export (${issue?.path.join(".") || "format"}: ${issue?.message}).`);
  }
  const f = parsed.data;
  const profileIds = new Set(f.profiles.map((p) => p.profileId));
  const orphan = Object.values(f.personal).flat().find((r) => !profileIds.has(r.profileId));
  if (orphan) throw new Error("The export contains records for a profile that isn't in the file.");
  return {
    file: f,
    profiles: f.profiles.length,
    measurements: f.personal.measurements.length,
    workouts: f.personal.workouts.length,
    mealLogs: f.personal.mealLogs.length,
    pantry: f.shared.pantry.length,
  };
}

/** Replaces everything on this device with the export, preserving profile and household ownership. */
export async function applyImport(f: ExportFile) {
  const tables = [
    db.meta, db.profiles, db.measurements, db.workouts, db.mealLogs, db.dayPlans,
    db.pantry, db.recipes, db.favourites, db.preferences, db.chats, db.proposals,
  ];
  await db.transaction("rw", tables, async () => {
    for (const t of tables) await t.clear();
    await setMeta("householdId", f.householdId);
    await setMeta("schemaVersion", SCHEMA_VERSION);
    await setMeta("activeProfileId", f.activeProfileId);
    await setMeta("importedAt", Date.now());
    // The backup's preferences are the truth: don't let first-run seeding re-add a diet rule
    // (e.g. "no fish") that was deliberately removed before the backup was made.
    for (const p of f.profiles) await setMeta(`dietPrefsSeeded:${p.profileId}`, true);
    /* eslint-disable @typescript-eslint/no-explicit-any */
    await db.profiles.bulkPut(f.profiles as any);
    await db.measurements.bulkPut(f.personal.measurements as any);
    await db.workouts.bulkPut(f.personal.workouts as any);
    await db.mealLogs.bulkPut(f.personal.mealLogs as any);
    await db.dayPlans.bulkPut(f.personal.dayPlans as any);
    await db.favourites.bulkPut(f.personal.favourites as any);
    await db.preferences.bulkPut(f.personal.preferences as any);
    await db.chats.bulkPut(f.personal.chats as any);
    await db.proposals.bulkPut(f.personal.proposals as any);
    await db.pantry.bulkPut(f.shared.pantry as any);
    await db.recipes.bulkPut(f.shared.recipes as any);
    await seedStarterRecipes(f.householdId);
  });
}
