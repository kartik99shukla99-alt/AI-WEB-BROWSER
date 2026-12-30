function setAccountStatus(message, error = false) {
  ui.accountStatus.textContent = message;
  ui.accountStatus.className = `inline-status${error ? " error" : ""}`;
}

async function renderAccount() {
  const account = await window.SahayakCloud.currentAccount();
  const syncEnabled = await window.SahayakCloud.syncEnabled();
  const configured = window.SahayakCloud.configured();
  ui.accountSignedOut.hidden = Boolean(account);
  ui.accountSignedIn.hidden = !account;
  ui.accountSignIn.disabled = !configured;
  ui.accountSyncEnable.hidden = !account || syncEnabled;
  ui.accountSyncNow.hidden = !account || !syncEnabled;
  ui.accountSyncDisable.hidden = !account || !syncEnabled;
  ui.accountMerge.hidden = true;
  pendingAccountMerge = null;
  if (!configured && !account) {
    setAccountStatus("Account sign-in is not configured yet. Add the Firebase project values and Google OAuth client ID in src/sidepanel/cloud-config.js.", true);
  } else if (account) {
    ui.accountName.textContent = account.displayName || "Google account";
    ui.accountEmail.textContent = account.email;
    ui.accountAvatar.textContent = (account.displayName || account.email || "G").trim().slice(0, 1).toUpperCase();
    ui.accountSyncState.textContent = syncEnabled
      ? "Sync is enabled. Local changes sync while you are signed in; use Sync now to review or apply data after signing in on this device."
      : "Signed in. Sync is off until you enable it. No profile, skills, or provider preferences are uploaded yet.";
    setAccountStatus("");
  }
}

async function collectLocalSyncData() {
  const [profileResult, skillsResult, providerResult, local] = await Promise.all([
    callWorker("GET_PROFILE"), callWorker("GET_SKILLS"), callWorker("GET_PROVIDER_SETTINGS"), chrome.storage.local.get("preferences")
  ]);
  if (!profileResult?.ok || !skillsResult?.ok || !providerResult?.ok) {
    throw new Error(profileResult?.error || skillsResult?.error || providerResult?.error || "Local account data could not be read.");
  }
  const provider = providerResult.settings || {};
  return {
    profile: profileResult.profile,
    skills: skillsResult.skills,
    preferences: {
      language: local.preferences?.language === "hinglish" ? "hinglish" : "en",
      providerSettings: {
        provider: provider.provider === "groq" ? "groq" : "gemini",
        geminiModel: String(provider.geminiModel || DEFAULT_SETTINGS.geminiModel).slice(0, 120),
        geminiVisionModel: String(provider.geminiVisionModel || DEFAULT_SETTINGS.geminiVisionModel).slice(0, 120),
        groqModel: String(provider.groqModel || DEFAULT_SETTINGS.groqModel).slice(0, 120),
        fallbackToGroq: Boolean(provider.fallbackToGroq)
      }
    }
  };
}

function normalizeCloudState(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("The cloud account data has an unsupported format.");
  const profile = raw.profile && typeof raw.profile === "object" ? raw.profile : { version: 1, fields: {} };
  if (Array.isArray(raw.skills) && raw.skills.length > 100) throw new Error("Cloud account data contains too many skills. Local data was left unchanged.");
  const skills = Array.isArray(raw.skills) ? raw.skills : [];
  const preferences = raw.preferences && typeof raw.preferences === "object" ? raw.preferences : {};
  const inputSettings = preferences.providerSettings && typeof preferences.providerSettings === "object" ? preferences.providerSettings : {};
  return {
    profile,
    skills,
    preferences: {
      language: preferences.language === "hinglish" ? "hinglish" : "en",
      providerSettings: {
        provider: inputSettings.provider === "groq" ? "groq" : "gemini",
        geminiModel: String(inputSettings.geminiModel || DEFAULT_SETTINGS.geminiModel).slice(0, 120),
        geminiVisionModel: String(inputSettings.geminiVisionModel || DEFAULT_SETTINGS.geminiVisionModel).slice(0, 120),
        groqModel: String(inputSettings.groqModel || DEFAULT_SETTINGS.groqModel).slice(0, 120),
        fallbackToGroq: Boolean(inputSettings.fallbackToGroq)
      }
    }
  };
}

async function applyCloudData(raw) {
  const state = normalizeCloudState(raw);
  const [profileResult, skillsResult, providerResult] = await Promise.all([
    callWorker("SAVE_PROFILE", { profile: state.profile }),
    callWorker("SAVE_SKILLS", { skills: state.skills }),
    callWorker("GET_PROVIDER_SETTINGS")
  ]);
  if (!profileResult?.ok || !skillsResult?.ok || !providerResult?.ok) {
    throw new Error(profileResult?.error || skillsResult?.error || providerResult?.error || "Cloud data could not be applied locally.");
  }
  const currentProvider = providerResult.settings || DEFAULT_SETTINGS;
  const providerSettings = { ...currentProvider, ...state.preferences.providerSettings };
  const [providerSave, languageSave] = await Promise.all([
    callWorker("SAVE_PROVIDER_SETTINGS", { settings: providerSettings }),
    callWorker("SAVE_PREFERENCE", { language: state.preferences.language })
  ]);
  if (!providerSave?.ok || !languageSave?.ok) throw new Error(providerSave?.error || languageSave?.error || "Cloud preferences could not be applied.");
  ui.profileName.value = profileResult.profile.fields.name.value;
  ui.profileNameEnabled.checked = profileResult.profile.fields.name.enabled;
  ui.profileEmail.value = profileResult.profile.fields.email.value;
  ui.profileEmailEnabled.checked = profileResult.profile.fields.email.enabled;
  ui.profilePhone.value = profileResult.profile.fields.phone.value;
  ui.profilePhoneEnabled.checked = profileResult.profile.fields.phone.enabled;
  savedSkills = skillsResult.skills;
  renderSkills();
  savedLanguage = state.preferences.language;
  ui.language.value = savedLanguage;
  ui.provider.value = providerSettings.provider;
  ui.geminiModel.value = providerSettings.geminiModel;
  ui.geminiVisionModel.value = providerSettings.geminiVisionModel;
  ui.groqModel.value = providerSettings.groqModel;
  ui.fallback.checked = providerSettings.fallbackToGroq;
  updateReadiness(providerSettings);
}

async function pushLocalCloudData() {
  const state = await collectLocalSyncData();
  const [remote, revision] = await Promise.all([
    window.SahayakCloud.download(),
    window.SahayakCloud.syncRevision()
  ]);
  if ((remote?.updateTime || null) !== revision) {
    throw new Error("Cloud data changed on another device. Choose Sync now to review which copy to use before syncing again.");
  }
  const result = await window.SahayakCloud.upload(state, revision);
  await window.SahayakCloud.setSyncRevision(result.updateTime);
  await window.SahayakCloud.setSyncEnabled(true);
  setAccountStatus("Synced this device's profile, skills, and non-secret provider settings.");
}

function queueCloudSync() {
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(async () => {
    try {
      const account = await window.SahayakCloud.currentAccount();
      if (!account || !(await window.SahayakCloud.syncEnabled())) return;
      await pushLocalCloudData();
    } catch (error) {
      setAccountStatus(`Local changes are saved, but cloud sync failed: ${error?.message || "unknown error"}`, true);
    }
  }, 700);
}

async function beginAccountSync() {
  ui.accountSyncEnable.disabled = true;
  ui.accountSyncNow.disabled = true;
  setAccountStatus("Checking this Google account's Sahayak data…");
  try {
    const [local, cloud] = await Promise.all([collectLocalSyncData(), window.SahayakCloud.download()]);
    if (!cloud) {
      pendingAccountMerge = { local, cloud: null, cloudUpdateTime: null };
      ui.accountMergeTitle.textContent = "No cloud data yet";
      ui.accountMergeCopy.textContent = "Upload this device's profile, saved skills, and non-secret provider settings to start syncing? API keys stay here.";
      ui.accountDownloadCloud.hidden = true;
      ui.accountUploadLocal.textContent = "Upload this device's data";
    } else {
      pendingAccountMerge = { local, cloud: normalizeCloudState(cloud.state), cloudUpdateTime: cloud.updateTime };
      ui.accountMergeTitle.textContent = "Choose which data to use";
      ui.accountMergeCopy.textContent = "This account already has saved data. Choose the device copy or the cloud copy; the other copy will be replaced for this account or device.";
      ui.accountDownloadCloud.hidden = false;
      ui.accountUploadLocal.textContent = "Use this device's data";
    }
    ui.accountMerge.hidden = false;
    setAccountStatus("");
  } catch (error) {
    setAccountStatus(error?.message || "Could not check cloud account data.", true);
  } finally {
    ui.accountSyncEnable.disabled = false;
    ui.accountSyncNow.disabled = false;
  }
}

ui.accountSignIn.addEventListener("click", async () => {
  ui.accountSignIn.disabled = true;
  setAccountStatus("Opening Google sign-in…");
  try {
    await window.SahayakCloud.signIn();
    await renderAccount();
    setAccountStatus(await window.SahayakCloud.syncEnabled()
      ? "Google account connected. Review the device and cloud copies with Sync now."
      : "Google account connected. Sync remains off until you enable it.");
  } catch (error) {
    setAccountStatus(error?.message || "Google sign-in did not finish.", true);
  } finally {
    ui.accountSignIn.disabled = !window.SahayakCloud.configured();
  }
});
ui.accountSignOut.addEventListener("click", async () => {
  await window.SahayakCloud.signOut();
  pendingAccountMerge = null;
  setAccountStatus("Signed out. This device's local profile and skills remain available.");
  await renderAccount();
  setAccountStatus("Signed out. This device's local profile and skills remain available.");
});
ui.accountSyncEnable.addEventListener("click", beginAccountSync);
ui.accountSyncNow.addEventListener("click", beginAccountSync);
ui.accountSyncDisable.addEventListener("click", async () => {
  await window.SahayakCloud.setSyncEnabled(false);
  await renderAccount();
  setAccountStatus("Sync is off. Cloud data remains available until you delete it.");
});
ui.accountDeleteCloud.addEventListener("click", async () => {
  if (!window.confirm("Delete your Sahayak profile, skills, and provider preferences from the cloud? This does not clear this device's local data.")) return;
  ui.accountDeleteCloud.disabled = true;
  try {
    await window.SahayakCloud.deleteCloudData();
    await window.SahayakCloud.setSyncEnabled(false);
    await renderAccount();
    setAccountStatus("Cloud data deleted. This device's local profile, skills, and settings remain.");
  } catch (error) {
    setAccountStatus(error?.message || "Cloud data could not be deleted.", true);
  } finally {
    ui.accountDeleteCloud.disabled = false;
  }
});
ui.accountUploadLocal.addEventListener("click", async () => {
  if (!pendingAccountMerge) return;
  ui.accountUploadLocal.disabled = true;
  try {
    const result = await window.SahayakCloud.upload(pendingAccountMerge.local, pendingAccountMerge.cloudUpdateTime);
    await window.SahayakCloud.setSyncRevision(result.updateTime);
    await window.SahayakCloud.setSyncEnabled(true);
    pendingAccountMerge = null;
    ui.accountMerge.hidden = true;
    await renderAccount();
    setAccountStatus("This device's profile, skills, and non-secret provider settings are synced.");
  } catch (error) {
    setAccountStatus(error?.message || "Could not upload this device's data.", true);
  } finally {
    ui.accountUploadLocal.disabled = false;
  }
});
ui.accountDownloadCloud.addEventListener("click", async () => {
  if (!pendingAccountMerge?.cloud) return;
  ui.accountDownloadCloud.disabled = true;
  try {
    await applyCloudData(pendingAccountMerge.cloud);
    await window.SahayakCloud.setSyncRevision(pendingAccountMerge.cloudUpdateTime);
    await window.SahayakCloud.setSyncEnabled(true);
    pendingAccountMerge = null;
    ui.accountMerge.hidden = true;
    await renderAccount();
    setAccountStatus("Cloud profile, skills, and non-secret provider settings are now on this device. Local API keys were kept.");
  } catch (error) {
    setAccountStatus(error?.message || "Could not apply cloud data to this device.", true);
  } finally {
    ui.accountDownloadCloud.disabled = false;
  }
});

