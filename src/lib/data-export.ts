import { getSettings } from "@/lib/settings-store";
import { readProfile } from "@/lib/profile-store";
import { getEntries } from "@/lib/journal-store";

const DATA_KEYS = [
  "bloom.mood.byDay.v1",
  "bloom.symptoms.byDay.v1",
  "bloom.notes.byDay.v1",
  "bloom.onPeriod.byDay.v1",
  "bloom.water.byDay.v1",
] as const;

function readStoredValue(key: string): unknown {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function downloadBloomArchive(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;

  const data = {
    exportedAt: new Date().toISOString(),
    profile: readProfile(),
    settings: getSettings(),
    journalEntries: getEntries(),
    dailyLogs: Object.fromEntries(DATA_KEYS.map((key) => [key, readStoredValue(key)])),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `bloom-within-archive-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  return true;
}
