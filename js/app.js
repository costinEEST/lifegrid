import { drawLifeGrid, isValidBirthDate } from "./calendar.js";
import { getEntry, getSettings, saveEntry, saveSettings } from "./db.js";
import { displayDate, isoDateInTimeZone, millisecondsUntilDateChanges } from "./dates.js";
import { cityTimeZones, deviceTimeZone } from "./timezones.js";

const elements = Object.fromEntries([...document.querySelectorAll("[id]")].map(element => [element.id, element]));
let settings = { birthDate: "", lifespan: 90, timezoneMode: "automatic", timezone: "Europe/Bucharest" };
let activeTimeZone = deviceTimeZone();
let today = "";
let midnightTimer;

function route() {
  const name = location.hash.slice(1) || "today";
  const valid = ["today", "life", "poster", "settings"].includes(name) ? name : "today";
  document.querySelectorAll("[data-view]").forEach(view => { view.hidden = view.dataset.view !== valid; });
  document.querySelectorAll("[data-route]").forEach(link => {
    if (link.dataset.route === valid) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (valid === "life") requestAnimationFrame(renderLifeGrid);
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
  const entry = await getEntry(today);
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
  await saveEntry({
    entryDate: today,
    timezone: activeTimeZone,
    text: elements.journal.value.trim(),
    updatedAt: new Date().toISOString(),
    syncStatus: "pending"
  });
  elements["save-state"].textContent = "Saved locally";
  elements["sync-label"].textContent = navigator.onLine ? "Ready to sync" : "Saved offline";
}

function renderLifeGrid() {
  const valid = isValidBirthDate(settings.birthDate, today);
  elements["life-empty"].hidden = valid;
  elements["life-canvas"].hidden = !valid;
  elements["poster-warning"].hidden = valid;
  elements["print-poster"].disabled = !valid;
  if (!valid || !elements["life-canvas"].clientWidth) return;
  const { lived } = drawLifeGrid(elements["life-canvas"], settings.birthDate, settings.lifespan, today);
  elements["days-lived"].textContent = lived.toLocaleString("en");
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
  await saveSettings(settings);
  elements["settings-state"].textContent = "Settings saved";
  await refreshDay();
  setTimeout(() => { elements["settings-state"].textContent = ""; }, 2500);
}

function updateNetworkState() {
  elements["network-label"].textContent = navigator.onLine ? "Online" : "Offline";
  if (!navigator.onLine) elements["sync-label"].textContent = "Saved offline";
}

async function init() {
  settings = { ...settings, ...(await getSettings()) };
  populateSettings();
  await refreshDay();
  route();
  updateNetworkState();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(console.error);
}

window.addEventListener("hashchange", route);
window.addEventListener("resize", () => requestAnimationFrame(renderLifeGrid));
window.addEventListener("online", updateNetworkState);
window.addEventListener("offline", updateNetworkState);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshDay(); });
elements.journal.addEventListener("input", updateCharacterCount);
elements["journal-form"].addEventListener("submit", handleJournalSave);
elements["settings-form"].addEventListener("submit", handleSettingsSave);
document.querySelectorAll('[name="timezoneMode"]').forEach(radio => radio.addEventListener("change", toggleTimezoneField));
elements["print-poster"].addEventListener("click", () => window.print());

init().catch(error => {
  console.error(error);
  elements["sync-label"].textContent = "Local storage unavailable";
});
