(async function init() {
  try {
    await loadPreferences();
    const pending = await callWorker("GET_PENDING_SELECTION");
    if (pending?.ok && pending.selection) showSelection(pending.selection);
  } catch {
    // The page status shows access failures; English remains the default language.
  }
  try {
    await loadProviderSettings();
  } catch (error) {
    ui.settingsStatus.className = "inline-status error";
    ui.settingsStatus.textContent = error?.message || "Provider settings could not be loaded.";
  }
  try {
    await loadAgentAllowlist();
  } catch (error) {
    ui.allowlistStatus.className = "inline-status error";
    ui.allowlistStatus.textContent = error?.message || "Agent allowlist could not be loaded.";
  }
  try {
    await loadPersonalization();
  } catch (error) {
    ui.skillStatus.className = "inline-status error";
    ui.skillStatus.textContent = error?.message || "Personalization could not be loaded.";
  }
  try {
    await renderAccount();
  } catch (error) {
    setAccountStatus(error?.message || "Account state could not be loaded.", true);
  }
  await loadPage();
})();
