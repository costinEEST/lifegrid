import { decryptJson, encryptJson } from "./crypto.js";
import {
  getAllEntryRecords,
  getEntryRecord,
  getSettingsRecord,
  saveEntryRecord,
  saveSettingsRecord
} from "./db.js";

const PROFILE_CONTEXT = "profile";
const entryContext = entryDate => `entry:${entryDate}`;

export async function loadSettings(key) {
  const record = await getSettingsRecord();
  if (!record) return {};
  if (record.encrypted) return decryptJson(key, record.encrypted, PROFILE_CONTEXT);
  return record.value ?? {};
}

export async function storeSettings(key, settings, metadata = {}) {
  const existing = await getSettingsRecord();
  const encrypted = await encryptJson(key, settings, PROFILE_CONTEXT);
  await saveSettingsRecord({
    key: "profile",
    encrypted,
    revision: metadata.revision ?? existing?.revision ?? 0,
    updatedAt: metadata.updatedAt ?? new Date().toISOString(),
    syncStatus: metadata.syncStatus ?? "pending",
    serverUpdatedAt: metadata.serverUpdatedAt ?? existing?.serverUpdatedAt ?? null
  });
}

export async function loadEntry(key, entryDate) {
  const record = await getEntryRecord(entryDate);
  if (!record || record.deletedAt) return null;
  if (record.encrypted) {
    const value = await decryptJson(key, record.encrypted, entryContext(entryDate));
    return { ...record, ...value };
  }
  return record;
}

export async function storeEntry(key, entry) {
  const existing = await getEntryRecord(entry.entryDate);
  const encrypted = await encryptJson(key, { text: entry.text }, entryContext(entry.entryDate));
  await saveEntryRecord({
    entryDate: entry.entryDate,
    timezone: entry.timezone,
    encrypted,
    revision: entry.revision ?? existing?.revision ?? 0,
    updatedAt: entry.updatedAt,
    syncStatus: entry.syncStatus ?? "pending",
    serverUpdatedAt: entry.serverUpdatedAt ?? existing?.serverUpdatedAt ?? null,
    deletedAt: null
  });
}

export async function migrateLegacyPlaintext(key) {
  let settingsMigrated = false;
  let entriesMigrated = 0;
  const settingsRecord = await getSettingsRecord();
  if (settingsRecord?.value && !settingsRecord.encrypted) {
    await storeSettings(key, settingsRecord.value);
    settingsMigrated = true;
  }

  for (const record of await getAllEntryRecords()) {
    if (typeof record.text !== "string" || record.encrypted) continue;
    await storeEntry(key, record);
    entriesMigrated += 1;
  }
  return { settingsMigrated, entriesMigrated };
}
