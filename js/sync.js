import { ApiError, api as defaultApi } from "./api.js";
import {
  deleteSyncRecord,
  getAllEntryRecords,
  getAllSyncRecords,
  getCryptoConfig,
  getEntryRecord,
  getSettingsRecord,
  getSyncRecord,
  saveCryptoConfig,
  saveEntryRecord,
  saveSettingsRecord,
  saveSyncRecord
} from "./db.js";

const CURSOR_KEY = "state:cursor";
const KEY_CONFIG_STATE = "state:key-config";
const PROFILE_QUEUE_KEY = "queue:profile";
const entryQueueKey = entryDate => `queue:entry:${entryDate}`;
let activeSync = null;

export function sameEncrypted(left, right) {
  return left?.ciphertext === right?.ciphertext
    && left?.iv === right?.iv
    && left?.encryptionVersion === right?.encryptionVersion;
}

function sameKeyConfig(left, right) {
  return left?.version === right?.version
    && left?.kdf === right?.kdf
    && left?.hash === right?.hash
    && left?.iterations === right?.iterations
    && left?.salt === right?.salt
    && left?.createdAt === right?.createdAt
    && sameEncrypted(left?.verifier, right?.verifier);
}

export async function enqueueProfile() {
  await saveSyncRecord({
    key: PROFILE_QUEUE_KEY,
    entityType: "profile",
    entityKey: "1",
    operation: "upsert",
    status: "pending",
    queuedAt: new Date().toISOString()
  });
}

export async function enqueueEntry(entryDate, operation = "upsert") {
  await saveSyncRecord({
    key: entryQueueKey(entryDate),
    entityType: "entry",
    entityKey: entryDate,
    operation,
    status: "pending",
    queuedAt: new Date().toISOString()
  });
}

export async function seedSyncQueue() {
  const profile = await getSettingsRecord();
  if (profile?.encrypted && profile.syncStatus !== "synced") await enqueueProfile();
  for (const entry of await getAllEntryRecords()) {
    if (!entry.encrypted || entry.syncStatus === "synced") continue;
    await enqueueEntry(entry.entryDate, entry.deletedAt ? "delete" : "upsert");
  }
}

export async function downloadKeyConfig(api = defaultApi) {
  const local = await getCryptoConfig();
  if (local || !navigator.onLine) return local;
  try {
    const { keyConfig } = await api.getKeyConfig();
    await saveCryptoConfig(keyConfig);
    await saveSyncRecord({ key: KEY_CONFIG_STATE, status: "synced" });
    return keyConfig;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

async function synchronizeKeyConfig(api) {
  const local = await getCryptoConfig();
  if (!local) return;
  try {
    const { keyConfig: remote } = await api.getKeyConfig();
    if (!sameKeyConfig(local, remote)) {
      await saveSyncRecord({
        key: KEY_CONFIG_STATE,
        status: "conflict",
        message: "The server uses a different encryption key configuration."
      });
      throw new ApiError("Encryption key configuration conflict", {
        status: 409,
        code: "key_config_conflict"
      });
    }
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
    try {
      await api.createKeyConfig(local);
    } catch (createError) {
      if (!(createError instanceof ApiError) || createError.status !== 409) throw createError;
      const { keyConfig: remote } = await api.getKeyConfig();
      if (!sameKeyConfig(local, remote)) throw createError;
    }
  }
  await saveSyncRecord({ key: KEY_CONFIG_STATE, status: "synced" });
}

async function markConflict(queue, currentRevision) {
  await saveSyncRecord({
    ...queue,
    status: "conflict",
    currentRevision,
    conflictedAt: new Date().toISOString()
  });
  if (queue.entityType === "profile") {
    const record = await getSettingsRecord();
    if (record) await saveSettingsRecord({ ...record, syncStatus: "conflict" });
  } else {
    const record = await getEntryRecord(queue.entityKey);
    if (record) await saveEntryRecord({ ...record, syncStatus: "conflict" });
  }
}

async function confirmProfileUpload(record, profile, queue) {
  const current = await getSettingsRecord();
  const unchanged = current?.updatedAt === record.updatedAt
    && sameEncrypted(current?.encrypted, record.encrypted);
  if (current) {
    await saveSettingsRecord({
      ...current,
      revision: profile.revision,
      serverUpdatedAt: profile.updatedAt,
      syncStatus: unchanged ? "synced" : "pending"
    });
  }
  if (unchanged) await deleteSyncRecord(queue.key);
}

async function confirmEntryUpload(record, entry, queue) {
  const current = await getEntryRecord(record.entryDate);
  const unchanged = current?.updatedAt === record.updatedAt
    && current?.deletedAt === record.deletedAt
    && sameEncrypted(current?.encrypted, record.encrypted);
  if (current) {
    await saveEntryRecord({
      ...current,
      revision: entry.revision,
      serverUpdatedAt: entry.updatedAt,
      deletedAt: entry.deletedAt,
      syncStatus: unchanged ? "synced" : "pending"
    });
  }
  if (unchanged) await deleteSyncRecord(queue.key);
}

async function pushProfile(queue, api) {
  const record = await getSettingsRecord();
  if (!record?.encrypted) return deleteSyncRecord(queue.key);
  try {
    const { profile } = await api.putProfile({
      expectedRevision: record.serverUpdatedAt ? record.revision : null,
      encrypted: record.encrypted
    });
    await confirmProfileUpload(record, profile, queue);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      const { profile } = await api.getProfile();
      if (sameEncrypted(profile.encrypted, record.encrypted)) {
        await confirmProfileUpload(record, profile, queue);
        return;
      }
      await markConflict(queue, error.details?.currentRevision ?? null);
      return;
    }
    throw error;
  }
}

async function pushEntry(queue, api) {
  const record = await getEntryRecord(queue.entityKey);
  if (!record?.encrypted) return deleteSyncRecord(queue.key);
  try {
    const expectedRevision = record.serverUpdatedAt ? record.revision : null;
    const { entry } = queue.operation === "delete"
      ? await api.deleteEntry(record.entryDate, expectedRevision)
      : await api.putEntry(record.entryDate, {
        expectedRevision,
        timezone: record.timezone,
        clientUpdatedAt: record.updatedAt,
        encrypted: record.encrypted
      });
    await confirmEntryUpload(record, entry, queue);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      const { entry } = await api.getEntry(record.entryDate);
      const sameOperation = queue.operation === "delete" ? Boolean(entry.deletedAt) : !entry.deletedAt;
      if (sameOperation && sameEncrypted(entry.encrypted, record.encrypted)) {
        await confirmEntryUpload(record, entry, queue);
        return;
      }
      await markConflict(queue, error.details?.currentRevision ?? null);
      return;
    }
    throw error;
  }
}

async function pushPending(api) {
  const queue = (await getAllSyncRecords())
    .filter(record => record.key.startsWith("queue:")
      && (record.status === "pending" || record.status === "conflict"))
    .sort((left, right) => left.queuedAt.localeCompare(right.queuedAt));
  for (const item of queue) {
    if (item.entityType === "profile") await pushProfile(item, api);
    else await pushEntry(item, api);
  }
}

async function pullProfile(change, api) {
  const queue = await getSyncRecord(PROFILE_QUEUE_KEY);
  const local = await getSettingsRecord();
  if (queue && change.revision > (local?.revision ?? 0)) return markConflict(queue, change.revision);
  if ((local?.revision ?? 0) >= change.revision) return;
  const { profile } = await api.getProfile();
  await saveSettingsRecord({
    key: "profile",
    encrypted: profile.encrypted,
    revision: profile.revision,
    updatedAt: profile.updatedAt,
    serverUpdatedAt: profile.updatedAt,
    syncStatus: "synced"
  });
}

async function pullEntry(change, api) {
  const queue = await getSyncRecord(entryQueueKey(change.entityKey));
  const local = await getEntryRecord(change.entityKey);
  if (queue && change.revision > (local?.revision ?? 0)) return markConflict(queue, change.revision);
  if ((local?.revision ?? 0) >= change.revision) return;
  const { entry } = await api.getEntry(change.entityKey);
  await saveEntryRecord({
    entryDate: entry.entryDate,
    timezone: entry.timezone,
    encrypted: entry.encrypted,
    revision: entry.revision,
    updatedAt: entry.clientUpdatedAt,
    serverUpdatedAt: entry.updatedAt,
    deletedAt: entry.deletedAt,
    syncStatus: "synced"
  });
}

async function pullChanges(api) {
  let cursor = (await getSyncRecord(CURSOR_KEY))?.cursor ?? 0;
  let hasMore = true;
  while (hasMore) {
    const page = await api.getChanges(cursor, 50);
    for (const change of page.changes) {
      if (change.entityType === "profile") await pullProfile(change, api);
      else await pullEntry(change, api);
    }
    cursor = page.cursor;
    hasMore = page.hasMore;
    await saveSyncRecord({ key: CURSOR_KEY, cursor });
  }
}

async function countConflicts() {
  return (await getAllSyncRecords()).filter(record => record.status === "conflict").length;
}

export function synchronize({ api = defaultApi, onState = () => {}, onRemoteChange = () => {} } = {}) {
  if (activeSync) return activeSync;
  activeSync = (async () => {
    if (!navigator.onLine) {
      onState({ status: "offline" });
      return { status: "offline" };
    }
    onState({ status: "syncing" });
    try {
      await synchronizeKeyConfig(api);
      await seedSyncQueue();
      await pushPending(api);
      await pullChanges(api);
      const conflicts = await countConflicts();
      const result = conflicts ? { status: "conflict", conflicts } : { status: "synced" };
      onState(result);
      await onRemoteChange();
      return result;
    } catch (error) {
      const status = error instanceof ApiError && error.status === 409 ? "conflict" : "error";
      const result = { status, error };
      onState(result);
      return result;
    } finally {
      activeSync = null;
    }
  })();
  return activeSync;
}
