const DB_NAME = "lifegrid";
const DB_VERSION = 3;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("entries")) db.createObjectStore("entries", { keyPath: "entryDate" });
      if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "key" });
      if (!db.objectStoreNames.contains("crypto")) db.createObjectStore("crypto", { keyPath: "key" });
      if (!db.objectStoreNames.contains("sync")) db.createObjectStore("sync", { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function store(name, mode = "readonly") {
  const db = await openDatabase();
  return db.transaction(name, mode).objectStore(name);
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getCryptoConfig() {
  const record = await requestResult((await store("crypto")).get("key-config"));
  return record?.value ?? null;
}

export async function saveCryptoConfig(value) {
  return requestResult((await store("crypto", "readwrite")).put({ key: "key-config", value }));
}

export async function getSettingsRecord() {
  return requestResult((await store("settings")).get("profile"));
}

export async function saveSettingsRecord(record) {
  return requestResult((await store("settings", "readwrite")).put(record));
}

export async function getEntryRecord(entryDate) {
  return requestResult((await store("entries")).get(entryDate));
}

export async function saveEntryRecord(entry) {
  return requestResult((await store("entries", "readwrite")).put(entry));
}

export async function getAllEntryRecords() {
  return requestResult((await store("entries")).getAll());
}

export async function getSyncRecord(key) {
  return requestResult((await store("sync")).get(key));
}

export async function saveSyncRecord(record) {
  return requestResult((await store("sync", "readwrite")).put(record));
}

export async function deleteSyncRecord(key) {
  return requestResult((await store("sync", "readwrite")).delete(key));
}

export async function getAllSyncRecords() {
  return requestResult((await store("sync")).getAll());
}
