const DB_NAME = "lifegrid";
const DB_VERSION = 1;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("entries")) db.createObjectStore("entries", { keyPath: "entryDate" });
      if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "key" });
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

export async function getSettings() {
  const value = await requestResult((await store("settings")).get("profile"));
  return value?.value ?? {};
}

export async function saveSettings(value) {
  return requestResult((await store("settings", "readwrite")).put({ key: "profile", value }));
}

export async function getEntry(entryDate) {
  return requestResult((await store("entries")).get(entryDate));
}

export async function saveEntry(entry) {
  return requestResult((await store("entries", "readwrite")).put(entry));
}
