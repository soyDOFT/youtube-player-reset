"use strict";

const api = globalThis.browser ?? globalThis.chrome;

const DEFAULTS = {
  autoReload: true,
  maxRetries: 3,
  retryBaseDelayMs: 1500,
  resumeMode: "resume"
};

const $ = (id) => document.getElementById(id);
const resumeInputs = () => document.querySelectorAll('input[name="resumeMode"]');

let statusTimer = 0;
function flash(message) {
  const el = $("status");
  el.textContent = message;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { el.textContent = ""; }, 1200);
}

async function load() {
  let stored = DEFAULTS;
  try {
    stored = { ...DEFAULTS, ...await api.storage.local.get(DEFAULTS) };
  } catch (err) {
    console.warn("Could not read settings:", err);
  }
  $("autoReload").checked = stored.autoReload;
  $("maxRetries").value = stored.maxRetries;
  for (const input of resumeInputs()) input.checked = input.value === stored.resumeMode;
}

async function save() {
  const maxRetries = Math.min(10, Math.max(0, Number.parseInt($("maxRetries").value, 10) || 0));
  const resumeMode = document.querySelector('input[name="resumeMode"]:checked')?.value ?? "resume";
  try {
    await api.storage.local.set({ autoReload: $("autoReload").checked, maxRetries, resumeMode });
    flash("Saved");
  } catch (err) {
    console.warn("Could not save settings:", err);
    flash("Save failed");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  load();
  $("autoReload").addEventListener("change", save);
  $("maxRetries").addEventListener("change", save);
  for (const input of resumeInputs()) input.addEventListener("change", save);
});
