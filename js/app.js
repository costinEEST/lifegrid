import { drawLifeGrid, isValidBirthDate } from "./calendar.js";
import { createKeyConfig, unlockKey } from "./crypto.js";
import { getCryptoConfig, saveCryptoConfig } from "./db.js";
import { displayDate, isoDateInTimeZone, millisecondsUntilDateChanges } from "./dates.js";
import { loadEntry, loadSettings, migrateLegacyPlaintext, storeEntry, storeSettings } from "./secure-store.js";
import { renderPoster } from "./poster.js";
import { downloadKeyConfig, enqueueEntry, enqueueProfile, synchronize } from "./sync.js";
import { cityTimeZones, deviceTimeZone } from "./timezones.js";

const elements = Object.fromEntries([...document.querySelectorAll("[id]")].map(element => [element.id, element]));
const AUTO_LOCK_MS = 15 * 60 * 1000;
let settings = { birthDate: "", lifespan: 90, timezoneMode: "automatic", timezone: "Europe/Bucharest" };
let activeTimeZone = deviceTimeZone();
let encryptionKey = null;
let today = "";
let midnightTimer;
let autoLockTimer;
let lastActivityAt = 0;

function showSyncState({ status, conflicts = 0 }) {
  const labels = {
    offline: "Saved offline",
    syncing: "Syncing…",
    synced: "Synced",
    conflict: conflicts === 1 ? "1 sync conflict" : `${conflicts || "Sync"} conflicts`,
    error: "Sync unavailable"
  };
  elements["sync-label"].textContent = labels[status] ?? "Saved locally";
  elements["sync-state"].dataset.status = status;
}

async function refreshFromLocal() {
  if (!encryptionKey) return;
  settings = { ...settings, ...(await loadSettings(encryptionKey)) };
  populateSettings();
  await refreshDay();
}

function syncNow() {
  if (!encryptionKey) return Promise.resolve({ status: "locked" });
  return synchronize({
    onState: showSyncState,
    onRemoteChange: refreshFromLocal
  });
}

function route() {
  const name = location.hash.slice(1) || "today";
  const valid = ["today", "life", "poster", "settings"].includes(name) ? name : "today";
  document.querySelectorAll("[data-view]").forEach(view => { view.hidden = view.dataset.view !== valid; });
  document.querySelectorAll("[data-route]").forEach(link => {
    if (link.dataset.route === valid) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (valid === "life" || valid === "poster") requestAnimationFrame(renderLifeGrid);
}

function resolveTimeZone() {
  activeTimeZone = settings.timezoneMode === "manual" ? settings.timezone : deviceTimeZone();
  try { new Intl.DateTimeFormat("en", { timeZone: activeTimeZone }); }
  catch { activeTimeZone = "Europe/Bucharest"; }
  elements["location-label"].textContent = activeTimeZone.replace("_", " ");
}

async function refreshDay() {
  resolveTimeZone();
  today = isoDateInTimeZone(new Date(), activeTimeZone);
  const shown = displayDate(today, activeTimeZone);
  elements["today-weekday"].textContent = `${shown.weekday},`;
  elements["today-date"].textContent = shown.date;
  elements["lock-label"].textContent = `The day follows ${activeTimeZone} and cannot be edited afterwards.`;
  if (!encryptionKey) return;
  const entry = await loadEntry(encryptionKey, today);
  elements.journal.value = entry?.text ?? "";
  updateCharacterCount();
  renderLifeGrid();
  clearTimeout(midnightTimer);
  midnightTimer = setTimeout(refreshDay, millisecondsUntilDateChanges(activeTimeZone) + 500);
}

function updateCharacterCount() {
  elements["character-count"].textContent = elements.journal.value.length.toLocaleString("en");
}

async function handleJournalSave(event) {
  event.preventDefault();
  const actualToday = isoDateInTimeZone(new Date(), activeTimeZone);
  if (actualToday !== today) {
    await refreshDay();
    elements["save-state"].textContent = "The previous day is now locked";
    return;
  }
  elements["save-state"].textContent = "Saving…";
  if (!encryptionKey) return lockApplication();
  await storeEntry(encryptionKey, {
    entryDate: today,
    timezone: activeTimeZone,
    text: elements.journal.value.trim(),
    updatedAt: new Date().toISOString(),
    syncStatus: "pending"
  });
  await enqueueEntry(today);
  elements["save-state"].textContent = "Saved locally";
  showSyncState({ status: navigator.onLine ? "syncing" : "offline" });
  void syncNow();
}

function renderLifeGrid() {
  const valid = isValidBirthDate(settings.birthDate, today);
  elements["life-empty"].hidden = valid;
  elements["life-canvas"].hidden = !valid;
  elements["poster-warning"].hidden = valid;
  elements["print-poster"].disabled = !valid;
  if (!valid) return;
  const poster = renderPoster(elements["poster-grid"], settings.birthDate, settings.lifespan, today);
  elements["poster-format-detail"].textContent = `1414 × 1000 mm · approximately ${poster.cell.toFixed(1)} mm per square`;
  if (elements["life-canvas"].clientWidth) {
    const { lived } = drawLifeGrid(elements["life-canvas"], settings.birthDate, settings.lifespan, today);
    elements["days-lived"].textContent = lived.toLocaleString("en");
  }
}

function populateSettings() {
  elements["birth-date"].value = settings.birthDate || "";
  elements.lifespan.value = settings.lifespan;
  elements["device-timezone"].textContent = deviceTimeZone();
  elements["timezone-select"].replaceChildren(...cityTimeZones.map(([city, zone]) => {
    const option = document.createElement("option");
    option.value = zone;
    option.textContent = `${city} · ${zone}`;
    return option;
  }));
  if (![...elements["timezone-select"].options].some(option => option.value === settings.timezone)) {
    elements["timezone-select"].add(new Option(settings.timezone, settings.timezone));
  }
  elements["timezone-select"].value = settings.timezone;
  const radio = document.querySelector(`[name="timezoneMode"][value="${settings.timezoneMode}"]`);
  if (radio) radio.checked = true;
  toggleTimezoneField();
}

function toggleTimezoneField() {
  const manual = document.querySelector('[name="timezoneMode"]:checked').value === "manual";
  elements["timezone-field"].hidden = !manual;
}

async function handleSettingsSave(event) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  settings = {
    birthDate: data.get("birthDate"),
    lifespan: Number(data.get("lifespan")),
    timezoneMode: data.get("timezoneMode"),
    timezone: data.get("timezone") || deviceTimeZone()
  };
  if (!encryptionKey) return lockApplication();
  await storeSettings(encryptionKey, settings);
  await enqueueProfile();
  elements["settings-state"].textContent = "Settings saved";
  await refreshDay();
  void syncNow();
  setTimeout(() => { elements["settings-state"].textContent = ""; }, 2500);
}

function updateNetworkState() {
  elements["network-label"].textContent = navigator.onLine ? "Online" : "Offline";
  if (!navigator.onLine) showSyncState({ status: "offline" });
  else if (encryptionKey) void syncNow();
}

async function startApplication() {
  settings = { ...settings, ...(await loadSettings(encryptionKey)) };
  populateSettings();
  await refreshDay();
  route();
  updateNetworkState();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(console.error);
  void syncNow();
}

function showSecurityPanel(name) {
  elements["security-setup"].hidden = name !== "setup";
  elements["security-unlock"].hidden = name !== "unlock";
  elements["security-gate"].hidden = false;
  elements["security-gate"].setAttribute("aria-labelledby", name === "setup" ? "security-title" : "unlock-title");
  elements["app-shell"].inert = true;
  requestAnimationFrame(() => elements[name === "setup" ? "setup-password" : "unlock-password"].focus());
}

function revealApplication() {
  elements["security-gate"].hidden = true;
  elements["app-shell"].inert = false;
  scheduleAutoLock();
}

function clearPasswordFields() {
  elements["setup-password"].value = "";
  elements["unlock-password"].value = "";
  document.querySelector('[name="confirmation"]').value = "";
}

function lockApplication() {
  encryptionKey = null;
  settings = { birthDate: "", lifespan: 90, timezoneMode: "automatic", timezone: "Europe/Bucharest" };
  clearTimeout(autoLockTimer);
  clearTimeout(midnightTimer);
  elements.journal.value = "";
  elements["birth-date"].value = "";
  const context = elements["life-canvas"].getContext("2d");
  context.clearRect(0, 0, elements["life-canvas"].width, elements["life-canvas"].height);
  clearPasswordFields();
  showSecurityPanel("unlock");
}

function scheduleAutoLock() {
  if (!encryptionKey) return;
  lastActivityAt = Date.now();
  clearTimeout(autoLockTimer);
  autoLockTimer = setTimeout(lockApplication, AUTO_LOCK_MS);
}

function handleVisibilityChange() {
  if (document.hidden || !encryptionKey) return;
  if (Date.now() - lastActivityAt >= AUTO_LOCK_MS) lockApplication();
  else {
    refreshDay();
    clearTimeout(autoLockTimer);
    autoLockTimer = setTimeout(lockApplication, AUTO_LOCK_MS - (Date.now() - lastActivityAt));
  }
}

async function finishUnlock(key) {
  encryptionKey = key;
  await migrateLegacyPlaintext(encryptionKey);
  await startApplication();
  revealApplication();
}

async function handleSecuritySetup(event) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const password = data.get("password");
  elements["setup-error"].textContent = "";
  if (password.length < 12) {
    elements["setup-error"].textContent = "Use at least 12 characters.";
    return;
  }
  if (password !== data.get("confirmation")) {
    elements["setup-error"].textContent = "The passwords do not match.";
    return;
  }
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  button.textContent = "Creating key…";
  let configSaved = false;
  try {
    const { key, config } = await createKeyConfig(password);
    await saveCryptoConfig(config);
    configSaved = true;
    await finishUnlock(key);
    clearPasswordFields();
  } catch (error) {
    console.error(error);
    encryptionKey = null;
    if (configSaved) {
      showSecurityPanel("unlock");
      elements["unlock-error"].textContent = "The key was created, but local data migration was interrupted. Unlock to continue.";
    } else {
      elements["setup-error"].textContent = "The encryption key could not be created.";
    }
  } finally {
    button.disabled = false;
    button.textContent = "Create encryption key";
  }
}

async function handleSecurityUnlock(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const password = new FormData(form).get("password");
  elements["unlock-error"].textContent = "";
  const button = form.querySelector("button");
  button.disabled = true;
  button.textContent = "Unlocking…";
  try {
    const config = await getCryptoConfig();
    await finishUnlock(await unlockKey(password, config));
    clearPasswordFields();
  } catch (error) {
    console.warn("Unlock failed", error);
    encryptionKey = null;
    elements["unlock-error"].textContent = "Incorrect password or damaged encryption data.";
    elements["unlock-password"].select();
  } finally {
    button.disabled = false;
    button.textContent = "Unlock";
  }
}

async function init() {
  if (!globalThis.crypto?.subtle || !globalThis.indexedDB) throw new Error("Required secure storage APIs are unavailable");
  let config = await getCryptoConfig();
  if (!config) {
    try {
      config = await downloadKeyConfig();
    } catch (error) {
      console.warn("Remote key configuration is unavailable", error);
      showSyncState({ status: navigator.onLine ? "error" : "offline" });
    }
  }
  showSecurityPanel(config ? "unlock" : "setup");
}

window.addEventListener("hashchange", route);
window.addEventListener("resize", () => requestAnimationFrame(renderLifeGrid));
window.addEventListener("online", updateNetworkState);
window.addEventListener("offline", updateNetworkState);
document.addEventListener("visibilitychange", handleVisibilityChange);
for (const eventName of ["pointerdown", "keydown"]) {
  document.addEventListener(eventName, scheduleAutoLock, { passive: true });
}
elements.journal.addEventListener("input", updateCharacterCount);
elements["journal-form"].addEventListener("submit", handleJournalSave);
elements["settings-form"].addEventListener("submit", handleSettingsSave);
elements["security-setup-form"].addEventListener("submit", handleSecuritySetup);
elements["security-unlock-form"].addEventListener("submit", handleSecurityUnlock);
elements["lock-app"].addEventListener("click", lockApplication);
document.querySelectorAll('[name="timezoneMode"]').forEach(radio => radio.addEventListener("change", toggleTimezoneField));
elements["print-poster"].addEventListener("click", () => window.print());

init().catch(error => {
  console.error(error);
  elements["sync-label"].textContent = "Local storage unavailable";
});
