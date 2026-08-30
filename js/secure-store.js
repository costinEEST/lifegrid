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

export async function storeSettings(key, settings) {
  const encrypted = await encryptJson(key, settings, PROFILE_CONTEXT);
  await saveSettingsRecord({ key: "profile", encrypted, updatedAt: new Date().toISOString() });
}

export async function loadEntry(key, entryDate) {
  const record = await getEntryRecord(entryDate);
  if (!record) return null;
  if (record.encrypted) {
    const value = await decryptJson(key, record.encrypted, entryContext(entryDate));
    return { ...record, ...value };
  }
  return record;
}

export async function storeEntry(key, entry) {
  const encrypted = await encryptJson(key, { text: entry.text }, entryContext(entry.entryDate));
  await saveEntryRecord({
    entryDate: entry.entryDate,
    timezone: entry.timezone,
    encrypted,
    revision: entry.revision ?? 1,
    updatedAt: entry.updatedAt,
    syncStatus: entry.syncStatus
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
