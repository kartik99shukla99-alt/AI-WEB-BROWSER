const VERSION = 1;
const $ = (id) => document.getElementById(id);
const DEFAULT_SETTINGS = {
  provider: "gemini",
  geminiApiKey: "",
  geminiModel: "gemini-3.5-flash-lite",
  geminiVisionModel: "gemini-3.8-flash",
  groqApiKey: "",
  groqModel: "llama-3.3-70b-versatile",
  fallbackToGroq: false
};

const ui = {
  refresh: $("refresh-button"), title: $("page-title"), url: $("page-url"), status: $("status-message"),
  siteAccessPrompt: $("site-access-prompt"), siteAccessButton: $("site-access-button"), siteAccessLater: $("site-access-later"), siteAccessCopy: $("site-access-copy"),
  dot: $("page-status-dot"), meta: $("context-meta"), language: $("language-select"),
  selectionCard: $("selection-card"), selection: $("selection-text"), clearSelection: $("clear-selection"), attachPageSelection: $("attach-page-selection"),
  aiReadiness: $("ai-readiness"), modeTabs: document.querySelector(".mode-tabs"),
  nav: $("sahayak-nav"), navToggle: $("navigation-toggle"), navBackdrop: $("nav-backdrop"),
  attachedSelection: $("attached-selection"), attachmentLabel: $("attachment-label"), attachSelection: $("attach-selection"),
  fileUpload: $("file-upload"), removeAttachment: $("remove-attachment"),
  details: $("context-details"), preview: $("page-text-preview"), conversation: $("conversation"),
  prompt: $("prompt-input"), send: $("send-button"), voice: $("voice-input"), voiceStatus: $("voice-status"), voiceToAction: $("voice-to-action"), summarize: $("quick-summarize"),
  screenshotQuestion: $("prompt-input"), screenshotAsk: $("screenshot-ask"), screenshotSelectArea: $("screenshot-select-area"),
  screenshotRegionStatus: $("screenshot-region-status"),
  youtubeUrl: $("youtube-url"), youtube: $("youtube-button"), assistantStatus: $("assistant-status"),
  provider: $("provider-select"), geminiKey: $("gemini-key"), geminiModel: $("gemini-model"), geminiVisionModel: $("gemini-vision-model"),
  groqKey: $("groq-key"), groqModel: $("groq-model"), fallback: $("groq-fallback"),
  saveSettings: $("save-settings"), settingsStatus: $("settings-status"), sessionStop: $("session-stop"),
  agentOriginInput: $("agent-origin-input"), addAgentOrigin: $("add-agent-origin"), agentOriginList: $("agent-origin-list"), allowlistStatus: $("allowlist-status"), restrictAgentAllowlist: $("restrict-agent-allowlist"),
  chatTab: $("chat-tab"), actionTab: $("action-tab"), chatPanel: $("chat-panel"), actionPanel: $("action-panel"),
  actionTask: $("action-task"), actionStart: $("action-start"), actionStop: $("action-stop"), actionStatus: $("action-status"),
  scanPage: $("scan-page"), clearBadges: $("clear-badges"), scanDomain: $("scan-domain"), scanStatus: $("scan-status"),
  scanCount: $("scan-count"), scanFeedback: $("scan-feedback"), detectedControls: $("detected-controls"), detectedCount: $("detected-count"),
  actionMapList: $("action-map-list"), actionPlanList: $("action-plan-list"), currentStep: $("current-step"), pendingAction: $("pending-action"), selectedTargetStatus: $("selected-target-status"), selectedPlanStart: $("action-selected-start"),
  pendingTitle: $("pending-title"), pendingReason: $("pending-reason"), pendingValue: $("pending-value"),
  approveAction: $("approve-action"), confirmAction: $("confirm-action"), approvalNote: $("approval-note"), skipAction: $("skip-action"), actionLogList: $("action-log-list")
  , profileName: $("profile-name"), profileEmail: $("profile-email"), profilePhone: $("profile-phone"),
  profileNameEnabled: $("profile-name-enabled"), profileEmailEnabled: $("profile-email-enabled"), profilePhoneEnabled: $("profile-phone-enabled"),
  saveProfile: $("save-profile"), clearProfile: $("clear-profile"), profileStatus: $("profile-status"),
  accountView: $("account-view"), accountSignedOut: $("account-signed-out"), accountSignedIn: $("account-signed-in"),
  accountSignIn: $("account-sign-in"), accountSignOut: $("account-sign-out"), accountName: $("account-name"), accountEmail: $("account-email"), accountAvatar: $("account-avatar"), accountDeleteCloud: $("account-delete-cloud"),
  accountSyncState: $("account-sync-state"), accountSyncEnable: $("account-sync-enable"), accountSyncNow: $("account-sync-now"), accountSyncDisable: $("account-sync-disable"), accountStatus: $("account-status"),
  accountMerge: $("account-merge"), accountMergeTitle: $("account-merge-title"), accountMergeCopy: $("account-merge-copy"), accountUploadLocal: $("account-upload-local"), accountDownloadCloud: $("account-download-cloud"),
  existingSkill: $("skill-existing"), skillName: $("skill-name"), skillTemplate: $("skill-template"),
  skillMapLabel: $("skill-map-label"), skillMapField: $("skill-map-field"), saveSkill: $("save-skill"), clearSkills: $("clear-skills"),
  skillStatus: $("skill-status"), skillList: $("saved-skill-list"), refreshActionLog: $("refresh-action-log")
};

let savedLanguage = "en";
let selectedText = "";
let busy = false;
let conversationHistory = [];
let actionTaskId = "";
let actionTaskRunning = false;
let pendingProposal = null;
let savedSkills = [];
let currentActionTaskText = "";
let currentSkillId = "";
let currentTabId = null;
let currentPageOrigin = "";
let selectedScreenshotRegion = null;
let attachedText = "";
let attachedFileName = "";
let activeView = "chat";
let currentScannedMap = null;
let actionPlanSteps = [];
let selectedActionTargetIds = new Set();
let currentActionTargetRefs = [];
let currentActionTargetRestricted = false;
let agentAllowlist = [];
let agentSensitiveOrigins = new Set();
let agentRestrictToAllowlist = false;
let pendingAccountMerge = null;
let cloudSyncTimer = null;
let speechRecognition = null;
let voiceTranscript = "";

const profileInputMap = {
  name: ["profileName", "profileNameEnabled"],
  email: ["profileEmail", "profileEmailEnabled"],
  phone: ["profilePhone", "profilePhoneEnabled"]
};

function callWorker(type, payload = {}) {
  return chrome.runtime.sendMessage({ version: VERSION, type, payload });
}

function setStatus(message, kind = "") {
  ui.status.textContent = message;
  ui.status.className = `status-message ${kind}`.trim();
  ui.dot.className = `status-dot ${kind === "error" ? "error" : ""}`.trim();
}

function showSiteAccessPrompt(origin) {
  if (!origin) return;
  currentPageOrigin = origin;
  const host = new URL(origin).hostname;
  ui.siteAccessButton.textContent = `Allow Sahayak to read ${host}`;
  ui.siteAccessPrompt.hidden = false;
}

function showContext(context) {
  ui.title.textContent = context.title || "Untitled page";
  ui.url.textContent = context.url || "";
  ui.dot.className = "status-dot ready";
  const length = (context.text || "").length;
  ui.meta.hidden = false;
  ui.meta.textContent = context.truncated
    ? `Read ${length.toLocaleString()} characters - preview is limited`
    : `${length.toLocaleString()} characters extracted - ${context.extraction || "page text"}`;
  ui.preview.textContent = context.text || "No readable text was found on this page.";
  ui.details.hidden = false;
  if (context.selection) showSelection(context.selection);
  setStatus(context.text ? "Page context is ready." : "The page opened, but no readable text was found.", context.text ? "" : "error");
}

function showSelection(text) {
  selectedText = String(text || "").slice(0, 12_000);
  ui.selection.textContent = selectedText;
  ui.selectionCard.hidden = !selectedText;
}

function showAttachment(text, label = "Attached selected text") {
  attachedText = String(text || "").slice(0, 12_000);
  attachedFileName = attachedText && label !== "Attached selected text" ? label : "";
  ui.attachmentLabel.textContent = attachedText ? label : "";
  ui.attachedSelection.hidden = !attachedText;
}

async function loadPage() {
  ui.refresh.disabled = true;
  ui.siteAccessPrompt.hidden = true;
  ui.siteAccessCopy.textContent = "Works for news, education, and other regular websites. Chrome asks separately for each site, and Sahayak reads it only after you allow access.";
  ui.meta.hidden = true;
  ui.details.hidden = true;
  ui.title.textContent = "Loading current page...";
  ui.url.textContent = "";
  ui.preview.textContent = "";
  showSelection("");
  showAttachment("");
  ui.dot.className = "status-dot";
  currentTabId = null;
  currentPageOrigin = "";
  selectedScreenshotRegion = null;
  ui.screenshotRegionStatus.textContent = "";
  setStatus("Reading the active page...");
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id) throw new Error("No active browser tab is available.");
    currentTabId = tab.id;
    try {
      const pageUrl = new URL(tab.url || "");
      if (["http:", "https:"].includes(pageUrl.protocol)) currentPageOrigin = pageUrl.origin;
    } catch { /* Unsupported pages cannot request host access. */ }
    const result = await callWorker("GET_PAGE_CONTEXT", { tabId: tab.id });
    if (!result?.ok) {
      const error = new Error(result?.error || "Could not read the page.");
      error.code = result?.code || "request_failed";
      throw error;
    }
    if (result.tabId !== tab.id) throw new Error("The active tab changed. Refresh page context again.");
    showContext(result.context);
  } catch (error) {
    ui.title.textContent = "Page unavailable";
    ui.url.textContent = "";
    ui.preview.textContent = "";
    setStatus(error?.message || "Could not read the active page.", "error");
    if (error?.code === "site_access_required") showSiteAccessPrompt(currentPageOrigin);
  } finally {
    ui.refresh.disabled = false;
  }
}

function addMessage(role, text, provider = "", error = false) {
  const bubble = document.createElement("div");
  bubble.className = `message ${role}${error ? " error" : ""}`;
  bubble.textContent = text;
  if (provider) {
    const source = document.createElement("span");
    source.className = "message-source";
    source.textContent = provider;
    bubble.append(source);
  }
  ui.conversation.append(bubble);
  ui.conversation.scrollTop = ui.conversation.scrollHeight;
}

function setBusy(value) {
  busy = value;
  ui.send.disabled = value;
  ui.summarize.disabled = value;
  ui.screenshotAsk.disabled = value;
  ui.screenshotSelectArea.disabled = value;
  ui.youtube.disabled = value;
  document.querySelectorAll(".quick-actions button").forEach((button) => { button.disabled = value; });
}

function updateReadiness(settings) {
  const textReady = settings.provider === "groq" ? Boolean(settings.groqApiKey) : Boolean(settings.geminiApiKey);
  ui.aiReadiness.classList.toggle("ready", textReady);
  const indicator = ui.aiReadiness.querySelector("i");
  ui.aiReadiness.textContent = textReady ? "AI ready" : "Add provider key";
  ui.aiReadiness.prepend(indicator);
}

async function runTask(task, options = {}) {
  if (busy) return;
  const userText = String(options.userText || "").trim().slice(0, 4_000);
  if (task === "ask" && !userText) return;
  const inputLabel = options.label || (task === "ask" ? userText : task === "youtube" ? "Summarize this YouTube video" : task);
  const priorHistory = conversationHistory.slice(-6);
  addMessage("user", inputLabel);
  conversationHistory.push({ role: "user", text: inputLabel });
  setBusy(true);
  ui.assistantStatus.className = "phase-note";
  ui.assistantStatus.textContent = "Sending the requested context to your configured provider...";
  try {
    const response = await callWorker("ASSISTANT_REQUEST", {
      request: {
        task,
        userText,
        selectedText: options.selectedText || "",
        youtubeUrl: options.youtubeUrl || "",
        history: priorHistory
      }
    });
    if (!response?.ok) throw new Error(response?.error || "The AI request failed.");
    const source = response.fallbackUsed ? "Answered by Groq fallback" : `Answered by ${response.provider === "groq" ? "Groq" : "Gemini"}`;
    addMessage("assistant", response.answer, source);
    conversationHistory.push({ role: "assistant", text: response.answer.slice(0, 2_000) });
    conversationHistory = conversationHistory.slice(-10);
    ui.assistantStatus.textContent = "";
  } catch (error) {
    const message = error?.message || "The AI request failed.";
    addMessage("assistant", message, "Request not completed", true);
    ui.assistantStatus.textContent = message;
    ui.assistantStatus.className = "phase-note error";
  } finally {
    setBusy(false);
  }
}

async function loadPreferences() {
  const { preferences = { language: "en" } } = await chrome.storage.local.get("preferences");
  savedLanguage = preferences.language === "hinglish" ? "hinglish" : "en";
  ui.language.value = savedLanguage;
}

async function loadProviderSettings() {
  const response = await callWorker("GET_PROVIDER_SETTINGS");
  if (!response?.ok) throw new Error(response?.error || "Provider settings could not be loaded.");
  const settings = { ...DEFAULT_SETTINGS, ...response.settings };
  ui.provider.value = settings.provider;
  ui.geminiKey.value = settings.geminiApiKey;
  ui.geminiModel.value = settings.geminiModel;
  ui.geminiVisionModel.value = settings.geminiVisionModel;
  ui.groqKey.value = settings.groqApiKey;
  ui.groqModel.value = settings.groqModel;
  ui.fallback.checked = settings.fallbackToGroq;
  updateReadiness(settings);
}

function renderAgentAllowlist() {
  ui.agentOriginList.replaceChildren();
  for (const origin of agentAllowlist) {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = origin;
    const state = document.createElement("small");
    state.className = agentSensitiveOrigins.has(origin) ? "origin-blocked" : "origin-allowed";
    state.textContent = agentSensitiveOrigins.has(origin) ? "Sensitive origin · always blocked" : agentRestrictToAllowlist ? "Allowed while restriction is on" : "Saved origin · restriction is off";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "text-button origin-remove";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove ${origin} from the agent allowlist`);
    remove.addEventListener("click", () => saveAgentAllowlist(agentAllowlist.filter((entry) => entry !== origin), `Removed ${origin}.`));
    const details = document.createElement("div");
    details.className = "origin-details";
    details.append(label, state);
    item.append(details, remove);
    ui.agentOriginList.append(item);
  }
  if (!agentAllowlist.length) {
    const empty = document.createElement("li");
    empty.className = "origin-empty";
    empty.textContent = agentRestrictToAllowlist ? "No custom origins added. Only localhost and 127.0.0.1 are enabled for browser actions." : "No custom origins saved. Browser actions are open on regular supported websites.";
    ui.agentOriginList.append(empty);
  }
}

async function loadAgentAllowlist() {
  const response = await callWorker("GET_AGENT_ALLOWLIST");
  if (!response?.ok) throw new Error(response?.error || "Agent allowlist could not be loaded.");
  agentAllowlist = response.origins || [];
  agentSensitiveOrigins = new Set(response.sensitiveOrigins || []);
  agentRestrictToAllowlist = Boolean(response.restrictToAllowlist);
  ui.restrictAgentAllowlist.checked = agentRestrictToAllowlist;
  renderAgentAllowlist();
}

async function saveAgentAllowlist(origins, successMessage = "Agent allowlist saved locally.") {
  ui.allowlistStatus.className = "inline-status";
  try {
    const response = await callWorker("SAVE_AGENT_ALLOWLIST", { origins, restrictToAllowlist: ui.restrictAgentAllowlist.checked });
    if (!response?.ok) throw new Error(response?.error || "Agent allowlist could not be saved.");
    agentAllowlist = response.origins || [];
    agentSensitiveOrigins = new Set(response.sensitiveOrigins || []);
    agentRestrictToAllowlist = Boolean(response.restrictToAllowlist);
    ui.restrictAgentAllowlist.checked = agentRestrictToAllowlist;
    renderAgentAllowlist();
    ui.allowlistStatus.textContent = successMessage;
    return true;
  } catch (error) {
    ui.allowlistStatus.className = "inline-status error";
    ui.allowlistStatus.textContent = error?.message || "Agent allowlist could not be saved.";
    return false;
  }
}

async function loadPersonalization() {
  const [profileResponse, skillsResponse] = await Promise.all([callWorker("GET_PROFILE"), callWorker("GET_SKILLS")]);
  if (!profileResponse?.ok || !skillsResponse?.ok) throw new Error(profileResponse?.error || skillsResponse?.error || "Personalization could not be loaded.");
  for (const [id, [valueKey, enabledKey]] of Object.entries(profileInputMap)) {
    const field = profileResponse.profile.fields[id];
    ui[valueKey].value = field.value;
    ui[enabledKey].checked = field.enabled;
  }
  savedSkills = skillsResponse.skills;
  renderSkills();
}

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

function readProfile() {
  const fields = {};
  for (const [id, [valueKey, enabledKey]] of Object.entries(profileInputMap)) {
    fields[id] = { value: ui[valueKey].value.trim(), enabled: ui[enabledKey].checked };
  }
  return { version: 1, fields };
}

function renderSkills() {
  ui.existingSkill.replaceChildren(new Option("New skill", ""));
  ui.skillList.replaceChildren();
  for (const skill of savedSkills) {
    ui.existingSkill.add(new Option(skill.name, skill.id));
    const row = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = skill.name;
    const status = document.createElement("span");
    status.textContent = skill.enabled ? `Enabled · ${skill.allowedActionTypes.join(", ")}` : "Disabled";
    const edit = document.createElement("button");
    edit.type = "button"; edit.className = "text-button"; edit.textContent = "Edit";
    edit.addEventListener("click", () => { ui.existingSkill.value = skill.id; populateSkillEditor(skill); });
    const toggle = document.createElement("button");
    toggle.type = "button"; toggle.className = "text-button"; toggle.textContent = skill.enabled ? "Disable" : "Enable";
    toggle.addEventListener("click", async () => {
      skill.enabled = !skill.enabled;
      await persistSkills(`${skill.enabled ? "Enabled" : "Disabled"} ${skill.name}.`);
    });
    const run = document.createElement("button");
    run.type = "button"; run.className = "secondary-button"; run.textContent = "Use skill";
    run.disabled = !skill.enabled;
    run.addEventListener("click", () => startActionTask(skill.taskTemplate, skill.id));
    row.append(title, status, edit, toggle, run);
    ui.skillList.append(row);
  }
}

function populateSkillEditor(skill) {
  ui.skillName.value = skill?.name || "";
  ui.skillTemplate.value = skill?.taskTemplate || "";
  const actions = new Set(skill?.allowedActionTypes || ["fill"]);
  document.querySelectorAll(".skill-action-types input").forEach((input) => { input.checked = actions.has(input.value); });
  const mapping = skill?.fieldMappings?.[0];
  ui.skillMapLabel.value = mapping?.targetLabel || "";
  ui.skillMapField.value = mapping?.profileField || "";
}

async function persistSkills(message) {
  try {
    const response = await callWorker("SAVE_SKILLS", { skills: savedSkills });
    if (!response?.ok) throw new Error(response?.error || "Saved skills could not be updated.");
    savedSkills = response.skills;
    renderSkills();
    ui.skillStatus.textContent = message;
    ui.skillStatus.className = "inline-status";
  } catch (error) {
    ui.skillStatus.textContent = error?.message || "Saved skills could not be updated.";
    ui.skillStatus.className = "inline-status error";
  }
}

async function startActionTask(taskText, skillId = "", targetRefs = null) {
  const text = String(taskText || "").trim();
  if (!text) {
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = "Describe the browser task first.";
    return;
  }
  actionTaskId = crypto.randomUUID();
  currentActionTaskText = text;
  currentSkillId = skillId;
  currentActionTargetRestricted = Array.isArray(targetRefs);
  currentActionTargetRefs = currentActionTargetRestricted ? targetRefs.map((item) => ({ ...item })) : [];
  actionTaskRunning = true;
  pendingProposal = null;
  ui.pendingAction.hidden = true;
  ui.actionStart.disabled = true;
  ui.selectedPlanStart.disabled = true;
  ui.actionStop.disabled = false;
  ui.sessionStop.disabled = false;
  proposeNextAction(text, skillId);
}

function readProviderSettings() {
  return {
    provider: ui.provider.value,
    geminiApiKey: ui.geminiKey.value.trim(),
    geminiModel: ui.geminiModel.value.trim(),
    geminiVisionModel: ui.geminiVisionModel.value.trim(),
    groqApiKey: ui.groqKey.value.trim(),
    groqModel: ui.groqModel.value.trim(),
    fallbackToGroq: ui.fallback.checked
  };
}

function setView(view) {
  closeNavigation();
  activeView = view;
  const assistantView = view === "chat" || view === "action";
  ui.modeTabs.hidden = !assistantView;
  ui.chatPanel.hidden = view !== "chat";
  ui.actionPanel.hidden = view !== "action";
  ui.chatTab.classList.toggle("active", view === "chat");
  ui.actionTab.classList.toggle("active", view === "action");
  ui.chatTab.setAttribute("aria-selected", String(view === "chat"));
  ui.actionTab.setAttribute("aria-selected", String(view === "action"));
  $("profile-view").hidden = view !== "profile";
  $("skills-view").hidden = view !== "skills";
  ui.accountView.hidden = view !== "account";
  $("settings-view").hidden = view !== "settings";
  document.querySelectorAll(".nav-item").forEach((item) => {
    const active = item.dataset.nav === view || (view === "action" && item.dataset.nav === "action");
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "page"); else item.removeAttribute("aria-current");
  });
  if (view === "action") loadActionLog();
}

function closeNavigation() {
  document.body.classList.remove("nav-open");
  ui.navToggle.setAttribute("aria-expanded", "false");
  ui.navToggle.setAttribute("aria-label", "Open navigation");
  ui.nav.setAttribute("aria-hidden", "true");
  ui.navBackdrop.hidden = true;
}

function toggleNavigation() {
  const open = !document.body.classList.contains("nav-open");
  document.body.classList.toggle("nav-open", open);
  ui.navToggle.setAttribute("aria-expanded", String(open));
  ui.navToggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  ui.nav.setAttribute("aria-hidden", String(!open));
  ui.navBackdrop.hidden = !open;
}

function setMode(mode) {
  setView(mode === "action" ? "action" : "chat");
}

function renderActionMap(map) {
  currentScannedMap = map || null;
  ui.actionMapList.replaceChildren();
  const elements = map?.elements || [];
  for (const element of elements) {
    const item = document.createElement("li");
    item.className = "detected-row";
    const focus = document.createElement("button");
    focus.type = "button";
    focus.className = "detected-focus";
    focus.setAttribute("aria-label", `Highlight ${element.role}: ${element.label}`);
    const number = document.createElement("span");
    number.className = "detected-number";
    number.textContent = String(element.number ?? elements.indexOf(element));
    const main = document.createElement("span");
    main.className = "detected-main";
    const label = document.createElement("strong");
    label.textContent = `${String(element.role || element.type || "control").toUpperCase()} — ${element.label || "Unlabeled control"}`;
    const detail = document.createElement("small");
    detail.textContent = `${element.state || "state unknown"} · ${element.safetyNote || (element.safeToInteract ? "Allowed after approval" : "Informational only or blocked")}`;
    main.append(label, detail);
    const affordance = document.createElement("span");
    affordance.className = `safe-pill${element.safeToInteract ? element.requiresConfirmation ? " confirmation" : " safe" : " blocked"}`;
    affordance.textContent = element.protectedField ? "Protected" : element.requiresConfirmation ? "Confirm ×2" : element.safeToInteract ? "Safe" : "View";
    focus.append(number, main, affordance);
    focus.addEventListener("click", async () => {
      if (!currentScannedMap) return;
      focus.disabled = true;
      try {
        const response = await callWorker("ACTION_FOCUS", { tabId: currentTabId, targetId: element.id, snapshotId: currentScannedMap.snapshotId });
        if (!response?.ok) throw new Error(response?.error || "Could not highlight this control.");
        ui.scanFeedback.className = "scan-feedback";
        ui.scanFeedback.textContent = `Highlighted ${element.label}.`;
      } catch (error) {
        ui.scanFeedback.className = "scan-feedback error";
        ui.scanFeedback.textContent = error.message || "Could not highlight this control.";
      } finally { focus.disabled = false; }
    });
    const targetButton = document.createElement("button");
    targetButton.type = "button";
    targetButton.className = "choose-target";
    const targetSelected = selectedActionTargetIds.has(element.id);
    targetButton.textContent = targetSelected ? "Selected" : "Use";
    targetButton.setAttribute("aria-pressed", String(targetSelected));
    targetButton.disabled = !element.safeToInteract;
    targetButton.setAttribute("aria-label", targetSelected ? `Remove ${element.label} from selected controls` : `Add ${element.label} to selected controls`);
    targetButton.title = element.safeToInteract ? "Toggle this control in the selected-controls plan" : "This control is blocked or informational only";
    targetButton.addEventListener("click", () => {
      if (selectedActionTargetIds.has(element.id)) selectedActionTargetIds.delete(element.id);
      else selectedActionTargetIds.add(element.id);
      renderActionMap(currentScannedMap);
    });
    item.append(focus, targetButton);
    ui.actionMapList.append(item);
  }
  ui.detectedControls.hidden = false;
  ui.detectedCount.textContent = String(elements.length);
  ui.scanCount.textContent = `${elements.length} ${elements.length === 1 ? "control" : "controls"}`;
  ui.scanDomain.textContent = map?.url ? new URL(map.url).host : "No page selected";
  ui.scanStatus.textContent = "Page scanned";
  ui.scanStatus.className = "scan-status ready";
  ui.clearBadges.disabled = !elements.length;
  const validSelectedTargets = elements.filter((item) => selectedActionTargetIds.has(item.id) && item.safeToInteract);
  ui.selectedTargetStatus.textContent = validSelectedTargets.length
    ? `${validSelectedTargets.length} control${validSelectedTargets.length === 1 ? "" : "s"} selected for the plan`
    : "Plan target: any safe detected control";
  ui.selectedPlanStart.disabled = actionTaskRunning || validSelectedTargets.length === 0;
  ui.selectedPlanStart.textContent = `Plan selected controls (${validSelectedTargets.length})`;
}

function renderActionPlan() {
  ui.actionPlanList.replaceChildren();
  if (!actionPlanSteps.length) {
    const empty = document.createElement("li");
    empty.className = "plan-empty";
    empty.textContent = "Approved and proposed steps will appear here.";
    ui.actionPlanList.append(empty);
    ui.currentStep.textContent = "No active step";
    return;
  }
  for (const [index, step] of actionPlanSteps.entries()) {
    const item = document.createElement("li");
    item.className = `plan-step ${step.status}`;
    const title = document.createElement("strong");
    const verb = { click: "Click", fill: "Enter text in", select: "Select in", check: "Check", uncheck: "Uncheck" }[step.type] || step.type;
    title.textContent = `${index + 1}. ${verb} ${step.label}`;
    const state = document.createElement("span");
    state.textContent = step.statusLabel || step.status;
    item.append(title, state);
    if (step.value) {
      const value = document.createElement("small");
      value.textContent = `Proposed value: ${step.value}`;
      item.append(value);
    }
    ui.actionPlanList.append(item);
  }
  const active = actionPlanSteps.findLastIndex((step) => ["awaiting", "running"].includes(step.status));
  ui.currentStep.textContent = active < 0 ? `${actionPlanSteps.length} step${actionPlanSteps.length === 1 ? "" : "s"} recorded` : `Step ${active + 1} of plan`;
}

function renderProposal(result) {
  pendingProposal = { id: result.proposalId, proposal: result.proposal, map: result.map };
  renderActionMap(result.map);
  const target = result.map.elements.find((item) => item.id === result.proposal.targetId);
  const verb = { click: "Click", fill: "Fill", select: "Choose", check: "Check", uncheck: "Uncheck" }[result.proposal.type] || result.proposal.type;
  ui.pendingTitle.textContent = `${verb}: ${target?.label || "Unknown control"}`;
  ui.pendingReason.textContent = result.proposal.reason;
  const hasValue = typeof result.proposal.value === "string";
  ui.pendingValue.hidden = !hasValue;
  ui.pendingValue.textContent = hasValue ? `Proposed value: ${result.proposal.value}` : "";
  ui.pendingAction.hidden = false;
  ui.approveAction.hidden = false;
  ui.confirmAction.hidden = true;
  ui.approvalNote.textContent = target?.requiresConfirmation
    ? `Consequential ${target.confirmationKind || "action"}: this step requires a second confirmation after approval.`
    : "Review the exact target and value. This approval expires if the page changes.";
  ui.approveAction.disabled = false;
  ui.skipAction.disabled = false;
  ui.actionStatus.textContent = "Review the proposal. Nothing will happen until you approve it.";
  actionPlanSteps.push({ id: result.proposalId, targetId: target?.id, label: target?.label || "Unknown control", type: result.proposal.type, value: result.proposal.value || "", status: "awaiting", statusLabel: "Awaiting your approval" });
  renderActionPlan();
}

async function scanCurrentPage() {
  ui.scanPage.disabled = true;
  selectedActionTargetIds.clear();
  ui.scanStatus.textContent = "Scanning…";
  ui.scanStatus.className = "scan-status scanning";
  ui.scanFeedback.textContent = "Finding visible interactive controls…";
  ui.scanFeedback.className = "scan-feedback";
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id) throw new Error("No active browser tab is available.");
    currentTabId = tab.id;
    try {
      const pageUrl = new URL(tab.url || "");
      currentPageOrigin = ["http:", "https:"].includes(pageUrl.protocol) ? pageUrl.origin : "";
    } catch { currentPageOrigin = ""; }
    const access = await callWorker("CHECK_AGENT_ACCESS", { tabId: tab.id });
    if (!access?.ok) {
      const error = new Error(access?.error || "Browser actions are unavailable on this page.");
      error.code = access?.code;
      throw error;
    }
    const response = await callWorker("ACTION_SCAN", { tabId: tab.id });
    if (!response?.ok) {
      const error = new Error(response?.error || "Could not scan this page.");
      error.code = response?.code;
      throw error;
    }
    renderActionMap(response.map);
    ui.scanFeedback.textContent = response.map.elements.length
      ? "Numbered badges match the list. Click Use on each safe control you want, describe the task, then choose Plan selected controls."
      : "No visible interactive controls were found on this page.";
  } catch (error) {
    if (error?.code === "site_access_required") showSiteAccessPrompt(currentPageOrigin);
    currentScannedMap = null;
    ui.detectedControls.hidden = true;
    ui.scanCount.textContent = "0 controls";
    ui.selectedPlanStart.disabled = true;
    ui.selectedPlanStart.textContent = "Plan selected controls (0)";
    ui.selectedTargetStatus.textContent = "Plan target: any safe detected control";
    ui.scanDomain.textContent = "Current page unavailable";
    ui.scanStatus.textContent = error?.code || "Scan failed";
    ui.scanStatus.className = "scan-status failed";
    ui.scanFeedback.className = "scan-feedback error";
    ui.scanFeedback.textContent = error?.message || "Could not scan this page.";
  } finally { ui.scanPage.disabled = false; }
}

async function clearPageBadges() {
  ui.clearBadges.disabled = true;
  try {
    const response = await callWorker("ACTION_CLEAR_BADGES", { tabId: currentTabId });
    if (!response?.ok) throw new Error(response?.error || "Could not clear page badges.");
    currentScannedMap = null;
    selectedActionTargetIds.clear();
    ui.detectedControls.hidden = true;
    ui.scanCount.textContent = "0 controls";
    ui.detectedCount.textContent = "0";
    ui.selectedPlanStart.disabled = true;
    ui.selectedPlanStart.textContent = "Plan selected controls (0)";
    ui.scanStatus.textContent = "Badges cleared";
    ui.scanStatus.className = "scan-status";
    ui.scanFeedback.textContent = "Sahayak's page badges were removed.";
    ui.selectedTargetStatus.textContent = "Plan target: any safe detected control";
  } catch (error) {
    ui.scanFeedback.className = "scan-feedback error";
    ui.scanFeedback.textContent = error?.message || "Could not clear page badges.";
    ui.clearBadges.disabled = false;
  }
}

async function loadActionLog() {
  try {
    const response = await callWorker("GET_ACTION_LOG");
    const entries = response?.ok ? response.entries : [];
    ui.actionLogList.replaceChildren();
    for (const entry of entries.slice().reverse()) {
      const item = document.createElement("li");
      const time = new Date(entry.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const action = entry.type ? `${entry.type}${entry.target ? `: ${entry.target}` : ""}` : "task";
      item.textContent = `${time} - ${entry.status}${action ? ` (${action})` : ""}`;
      ui.actionLogList.append(item);
    }
  } catch {
    // Action history is optional and never controls action authorization.
  }
}

async function proposeNextAction() {
  if (!actionTaskRunning) return;
  ui.actionStatus.className = "phase-note";
  ui.actionStatus.textContent = "Checking visible controls and asking the model for one safe next step...";
  ui.approveAction.disabled = true;
  ui.skipAction.disabled = true;
  try {
    const response = await callWorker("ACTION_PROPOSE", {
      taskId: actionTaskId, taskText: currentActionTaskText, skillId: currentSkillId,
      ...(currentActionTargetRestricted ? { targetRefs: currentActionTargetRefs } : {})
    });
    if (!actionTaskRunning) return;
    if (!response?.ok) throw new Error(response?.error || "No safe action could be proposed.");
    renderActionMap(response.map);
    if (response.done) {
      pendingProposal = null;
      ui.pendingAction.hidden = true;
      actionTaskRunning = false;
      ui.actionStop.disabled = true;
      ui.sessionStop.disabled = true;
      ui.actionStart.disabled = false;
      renderActionMap(currentScannedMap);
      ui.actionStatus.textContent = response.reason || "Sahayak has no more safe actions to propose.";
      await loadActionLog();
      return;
    }
    renderProposal(response);
  } catch (error) {
    if (!actionTaskRunning) return;
    ui.pendingAction.hidden = true;
    actionTaskRunning = false;
    ui.actionStop.disabled = true;
    ui.sessionStop.disabled = true;
    ui.actionStart.disabled = false;
    renderActionMap(currentScannedMap);
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = error?.message || "No safe action could be proposed.";
    await loadActionLog();
  }
}

async function stopActionTask() {
  if (!actionTaskRunning) return;
  const taskId = actionTaskId;
  actionTaskRunning = false;
  for (const step of actionPlanSteps) if (step.status === "awaiting") { step.status = "stopped"; step.statusLabel = "Stopped"; }
  renderActionPlan();
  pendingProposal = null;
  ui.pendingAction.hidden = true;
  ui.actionStop.disabled = true;
  ui.sessionStop.disabled = true;
  ui.actionStart.disabled = false;
  renderActionMap(currentScannedMap);
  ui.actionStatus.textContent = "Stopping this task...";
  try {
    await callWorker("ACTION_STOP", { taskId });
  } catch {
    // The panel has locally stopped, so a late model result will not be approved.
  } finally {
    ui.actionStatus.textContent = "Task stopped. No next action will be proposed.";
    await loadActionLog();
  }
}

ui.refresh.addEventListener("click", () => loadPage());
ui.siteAccessLater.addEventListener("click", () => {
  ui.siteAccessPrompt.hidden = true;
  setStatus("Site access was not granted. The page remains unread.", "error");
});
ui.siteAccessButton.addEventListener("click", async () => {
  if (!currentPageOrigin || ui.siteAccessButton.disabled) return;
  ui.siteAccessButton.disabled = true;
  try {
    const originUrl = new URL(currentPageOrigin);
    const granted = await chrome.permissions.request({ origins: [`${originUrl.protocol}//${originUrl.hostname}/*`] });
    if (!granted) {
      ui.siteAccessCopy.textContent = "Access was not granted. The page stays unread. You can choose Allow site access again if you change your mind.";
      return;
    }
    await loadPage();
  } catch (error) {
    setStatus(error?.message || "Chrome could not grant access to this site.", "error");
  } finally {
    ui.siteAccessButton.disabled = false;
  }
});
ui.navToggle.addEventListener("click", toggleNavigation);
ui.navBackdrop.addEventListener("click", closeNavigation);
document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeNavigation(); });
ui.chatTab.addEventListener("click", () => setMode("chat"));
ui.actionTab.addEventListener("click", () => setMode("action"));
document.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", () => {
    if (item.dataset.task === "summarize") {
      setView("chat");
      runTask("summarize", { label: "Summarize this page" });
      return;
    }
    setView(item.dataset.nav || "chat");
  });
});
ui.clearSelection.addEventListener("click", () => showSelection(""));
ui.attachSelection.addEventListener("click", () => {
  ui.fileUpload.click();
});
ui.attachPageSelection.addEventListener("click", () => {
  if (!selectedText) return;
  showAttachment(selectedText);
  ui.assistantStatus.className = "phase-note";
  ui.assistantStatus.textContent = "Selected page text attached to your next question.";
});
ui.fileUpload.addEventListener("change", async () => {
  const file = ui.fileUpload.files?.[0];
  ui.fileUpload.value = "";
  if (!file) return;
  const supported = /\.(txt|md|csv|json|html?|xml|log)$/i.test(file.name);
  if (!supported) {
    ui.assistantStatus.className = "phase-note error";
    ui.assistantStatus.textContent = "Choose a TXT, MD, CSV, JSON, HTML, XML, or LOG file.";
    return;
  }
  if (file.size > 1_000_000) {
    ui.assistantStatus.className = "phase-note error";
    ui.assistantStatus.textContent = "This file is over 1 MB. Choose a smaller text file.";
    return;
  }
  try {
    const text = await file.text();
    if (!text.trim()) throw new Error("The selected file is empty or has no readable text.");
    showAttachment(text, `Attached file: ${file.name}`);
    ui.assistantStatus.className = "phase-note";
    ui.assistantStatus.textContent = `Attached ${file.name}. Up to 12,000 characters will be included with your next question.`;
  } catch (error) {
    ui.assistantStatus.className = "phase-note error";
    ui.assistantStatus.textContent = error.message || "Could not read this file.";
  }
});
ui.removeAttachment.addEventListener("click", () => showAttachment(""));
$("quick-explain").addEventListener("click", () => runTask("ask", {
  userText: "Explain this page in simple language. Describe its main purpose and the most important points.",
  label: "Explain this page"
}));
$("quick-translate").addEventListener("click", () => runTask("translate", { selectedText, label: "Translate selected text" }));
$("quick-screenshot").addEventListener("click", () => {
  setView("chat");
  ui.screenshotQuestion.value = ui.screenshotQuestion.value.trim() || "Explain what is visible on the screen.";
  ui.screenshotQuestion.scrollIntoView({ block: "center", behavior: "smooth" });
  ui.screenshotQuestion.focus();
  ui.assistantStatus.className = "phase-note";
  ui.assistantStatus.textContent = "Edit the question if you like, then choose Capture and ask Gemini. Use + to select a screen area first.";
});
$("quick-youtube").addEventListener("click", () => {
  setView("chat");
  ui.youtubeUrl.scrollIntoView({ block: "center", behavior: "smooth" });
  ui.youtubeUrl.focus();
  ui.assistantStatus.className = "phase-note";
  ui.assistantStatus.textContent = "Paste a public YouTube video link below to summarize it.";
});
ui.language.addEventListener("change", async () => {
  ui.language.disabled = true;
  try {
    const result = await callWorker("SAVE_PREFERENCE", { language: ui.language.value });
    if (!result?.ok) throw new Error(result?.error || "Could not save language preference.");
    savedLanguage = ui.language.value;
  } catch (error) {
    ui.language.value = savedLanguage;
    setStatus(error?.message || "Could not save language preference.", "error");
  } finally {
    ui.language.disabled = false;
  }
  queueCloudSync();
});

ui.saveSettings.addEventListener("click", async () => {
  ui.saveSettings.disabled = true;
  ui.settingsStatus.className = "inline-status";
  try {
    const settings = readProviderSettings();
    const origins = [];
    if (settings.geminiApiKey) {
      origins.push("https://generativelanguage.googleapis.com/*");
    }
    if (settings.groqApiKey && (settings.provider === "groq" || settings.fallbackToGroq)) {
      origins.push("https://api.groq.com/*");
    }
    if (origins.length && !await chrome.permissions.request({ origins })) {
      throw new Error("Provider access was not granted. Settings were not saved.");
    }
    const response = await callWorker("SAVE_PROVIDER_SETTINGS", { settings });
    if (!response?.ok) throw new Error(response?.error || "Provider settings could not be saved.");
    ui.settingsStatus.textContent = "Settings saved on this device.";
    updateReadiness(response.settings);
    queueCloudSync();
  } catch (error) {
    ui.settingsStatus.className = "inline-status error";
    ui.settingsStatus.textContent = error?.message || "Provider settings could not be saved.";
  } finally {
    ui.saveSettings.disabled = false;
  }
});

ui.addAgentOrigin.addEventListener("click", async () => {
  const origin = ui.agentOriginInput.value.trim();
  if (!origin) {
    ui.allowlistStatus.className = "inline-status error";
    ui.allowlistStatus.textContent = "Enter an HTTP or HTTPS origin first.";
    ui.agentOriginInput.focus();
    return;
  }
  if (agentAllowlist.includes(origin)) {
    ui.allowlistStatus.className = "inline-status error";
    ui.allowlistStatus.textContent = "That origin is already listed.";
    return;
  }
  if (await saveAgentAllowlist([...agentAllowlist, origin], `Saved ${origin}. Sensitive-page rules still take priority over the allowlist.`)) ui.agentOriginInput.value = "";
});
ui.restrictAgentAllowlist.addEventListener("change", async () => {
  const previous = agentRestrictToAllowlist;
  const next = ui.restrictAgentAllowlist.checked;
  const message = next ? "Agent actions are now limited to localhost and the saved exact origins." : "Agent actions are now available on regular supported websites.";
  if (!await saveAgentAllowlist(agentAllowlist, message)) {
    ui.restrictAgentAllowlist.checked = previous;
    renderAgentAllowlist();
  }
});
ui.agentOriginInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") { event.preventDefault(); ui.addAgentOrigin.click(); }
});

ui.summarize.addEventListener("click", () => runTask("summarize", { label: "Summarize this page" }));
ui.screenshotSelectArea.addEventListener("click", async () => {
  ui.screenshotSelectArea.disabled = true;
  selectedScreenshotRegion = null;
  ui.screenshotRegionStatus.textContent = "Select an area in the page, or press Esc to cancel...";
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id) throw new Error("No active browser tab is available.");
    const response = await callWorker("SCREENSHOT_SELECT_REGION", { tabId: tab.id });
    if (!response?.ok) throw new Error(response?.error || "No screenshot area was selected.");
    selectedScreenshotRegion = { ...response.region, tabId: response.tabId };
    ui.screenshotRegionStatus.textContent = "Area selected. It will be cleared after this question or if the page changes.";
  } catch (error) {
    ui.screenshotRegionStatus.textContent = error?.message || "Screenshot area selection failed.";
  } finally {
    ui.screenshotSelectArea.disabled = false;
  }
});
ui.screenshotAsk.addEventListener("click", async () => {
  const question = ui.screenshotQuestion.value.trim();
  if (!question || busy) {
    if (!question) {
      ui.assistantStatus.className = "phase-note error";
      ui.assistantStatus.textContent = "Enter a question about the visible screen.";
    }
    return;
  }
  addMessage("user", `Visible screen: ${question}`);
  conversationHistory.push({ role: "user", text: `Visible screen: ${question}` });
  ui.screenshotQuestion.value = "";
  setBusy(true);
  ui.assistantStatus.className = "phase-note";
  ui.assistantStatus.textContent = selectedScreenshotRegion ? "Capturing the selected area and sending it to Gemini..." : "Capturing the current viewport and sending it to Gemini...";
  try {
    const response = await callWorker("SCREENSHOT_QUESTION", {
      question,
      tabId: selectedScreenshotRegion?.tabId ?? currentTabId,
      region: selectedScreenshotRegion
    });
    if (!response?.ok) throw new Error(response?.error || "Screenshot was not analyzed.");
    addMessage("assistant", response.answer, `${selectedScreenshotRegion ? "Selected area" : "Visible viewport"} · Gemini vision; screenshot not saved`);
    selectedScreenshotRegion = null;
    ui.screenshotRegionStatus.textContent = "";
    conversationHistory.push({ role: "assistant", text: response.answer.slice(0, 2_000) });
    conversationHistory = conversationHistory.slice(-10);
    ui.assistantStatus.textContent = "";
  } catch (error) {
    const message = `Screenshot was not analyzed: ${error?.message || "provider request failed."}`;
    addMessage("assistant", message, "Request not completed", true);
    ui.assistantStatus.textContent = message;
    ui.assistantStatus.className = "phase-note error";
  } finally {
    setBusy(false);
  }
});
ui.send.addEventListener("click", () => {
  const text = ui.prompt.value.trim();
  if (!text) return;
  ui.prompt.value = "";
  const attachment = attachedText;
  const attachmentName = attachedFileName;
  showAttachment("");
  runTask("ask", { userText: attachmentName ? `${text}\n\nUse the attached file (${attachmentName}) as reference.` : text, selectedText: attachment });
});
ui.voice.addEventListener("click", async () => {
  if (speechRecognition) {
    speechRecognition.stop();
    return;
  }
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    ui.voiceStatus.textContent = "Voice input is not supported by this Chrome version or profile. You can type your request instead.";
    ui.voiceStatus.classList.add("error");
    return;
  }
  try {
    const micPermission = await navigator.permissions.query({ name: "microphone" });
    if (micPermission.state !== "granted") {
      await chrome.tabs.create({ url: chrome.runtime.getURL("src/sidepanel/mic-permission.html") });
      ui.voiceStatus.textContent = "Allow microphone access in the Sahayak tab Chrome opened, then return here and tap the mic again.";
      return;
    }
  } catch {
    // Some Chrome versions do not expose microphone permission state here. Try recognition;
    // the explicit permission page is opened if Chrome reports that access is blocked.
  }

  const recognition = new Recognition();
  speechRecognition = recognition;
  voiceTranscript = "";
  recognition.lang = savedLanguage === "hinglish" ? "hi-IN" : "en-IN";
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  ui.voice.setAttribute("aria-label", "Stop voice input");
  ui.voice.title = "Stop voice input";
  ui.voice.classList.add("recording");
  ui.voiceStatus.classList.remove("error");
  ui.voiceStatus.textContent = "Listening… Chrome may process speech using its recognition service. Stop or finish speaking, then review the draft.";
  recognition.onresult = (event) => {
    let interim = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const phrase = event.results[index][0]?.transcript || "";
      if (event.results[index].isFinal) voiceTranscript += `${voiceTranscript ? " " : ""}${phrase.trim()}`;
      else interim += phrase;
    }
    const draft = `${voiceTranscript}${interim ? `${voiceTranscript ? " " : ""}${interim}` : ""}`.trim();
    if (draft) {
      ui.prompt.value = draft.slice(0, 2_000);
      ui.voiceToAction.hidden = false;
    }
  };
  recognition.onerror = (event) => {
    ui.voiceStatus.classList.add("error");
    ui.voiceStatus.textContent = event.error === "not-allowed"
      ? "Microphone access was blocked. Allow microphone access for Chrome, then try again."
      : `Voice input stopped: ${event.error || "speech recognition failed"}.`;
    if (event.error === "not-allowed") {
      chrome.tabs.create({ url: chrome.runtime.getURL("src/sidepanel/mic-permission.html") }).catch(() => {});
      ui.voiceStatus.textContent = "Allow microphone access in the Sahayak tab Chrome opened, then return here and tap the mic again.";
    }
  };
  recognition.onend = () => {
    if (speechRecognition !== recognition) return;
    speechRecognition = null;
    ui.voice.classList.remove("recording");
    ui.voice.setAttribute("aria-label", "Start voice input");
    ui.voice.title = "Speak a message";
    if (voiceTranscript.trim()) {
      ui.prompt.value = voiceTranscript.trim().slice(0, 2_000);
      ui.voiceToAction.hidden = false;
      ui.voiceStatus.classList.remove("error");
      ui.voiceStatus.textContent = "Transcript ready. Review or edit it before sending, or hand it to Browser Actions to create a plan.";
    }
  };
  try {
    recognition.start();
  } catch (error) {
    speechRecognition = null;
    ui.voice.classList.remove("recording");
    ui.voiceStatus.classList.add("error");
    ui.voiceStatus.textContent = error?.message || "Could not start voice input.";
  }
});
ui.voiceToAction.addEventListener("click", () => {
  const request = ui.prompt.value.trim();
  if (!request) return;
  ui.actionTask.value = request;
  setView("action");
  ui.actionTask.focus();
  ui.actionStatus.className = "phase-note";
  ui.actionStatus.textContent = "Voice request added. Review it, then create a plan; each browser action still needs your approval.";
});
ui.prompt.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    ui.send.click();
  }
});
ui.youtube.addEventListener("click", () => {
  const url = ui.youtubeUrl.value.trim();
  if (!url) {
    ui.assistantStatus.className = "phase-note error";
    ui.assistantStatus.textContent = "Paste a public YouTube video URL first.";
    return;
  }
  runTask("youtube", { youtubeUrl: url, label: "Summarize YouTube video" });
});
document.querySelectorAll(".quick-actions button").forEach((button) => {
  button.addEventListener("click", () => {
    const task = button.dataset.task;
    const userText = task === "draft" ? ui.prompt.value.trim() : "";
    if (task === "draft") ui.prompt.value = "";
    runTask(task, { selectedText, userText, label: `${button.textContent}: ${selectedText.slice(0, 100)}${selectedText.length > 100 ? "..." : ""}` });
  });
});
ui.actionStart.addEventListener("click", () => {
  actionPlanSteps = [];
  renderActionPlan();
  startActionTask(ui.actionTask.value);
});
ui.selectedPlanStart.addEventListener("click", () => {
  const taskText = ui.actionTask.value.trim();
  if (!taskText) {
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = "Describe what to do with the selected controls first.";
    ui.actionTask.focus();
    return;
  }
  const targets = currentScannedMap?.elements.filter((item) => selectedActionTargetIds.has(item.id) && item.safeToInteract) || [];
  if (!targets.length) return;
  if (actionTaskRunning) return;
  actionPlanSteps = [];
  renderActionPlan();
  startActionTask(taskText, "", targets.map(({ id, label, role, type }) => ({ id, label, role, type })));
});
ui.scanPage.addEventListener("click", scanCurrentPage);
ui.clearBadges.addEventListener("click", clearPageBadges);
ui.actionStop.addEventListener("click", stopActionTask);
ui.sessionStop.addEventListener("click", stopActionTask);
ui.refreshActionLog.addEventListener("click", loadActionLog);
async function approvePendingAction(confirmed = false) {
  if (!pendingProposal || !actionTaskRunning) return;
  const current = pendingProposal;
  const step = actionPlanSteps.find((item) => item.id === current.id);
  ui.approveAction.disabled = true;
  ui.confirmAction.disabled = true;
  ui.skipAction.disabled = true;
  ui.actionStatus.textContent = confirmed ? "Checking your extra confirmation and performing the action..." : "Checking the proposed action...";
  try {
    const response = await callWorker("ACTION_APPROVE", { proposalId: current.id, confirmed });
    if (!response?.ok) throw new Error(response?.error || "The action was not performed.");
    if (response.requiresConfirmation) {
      ui.approveAction.hidden = true;
      ui.confirmAction.hidden = false;
      ui.confirmAction.disabled = false;
      ui.skipAction.disabled = false;
      ui.approvalNote.textContent = `This action may submit or send information: ${response.target || "the selected control"}. Confirm only if you intend to do that.`;
      ui.actionStatus.textContent = "A second confirmation is required for this consequential action.";
      return;
    }
    pendingProposal = null;
    if (step) { step.status = "running"; step.statusLabel = "Executing approved action"; renderActionPlan(); }
    if (step?.targetId) currentActionTargetRefs = currentActionTargetRefs.filter((item) => item.id !== step.targetId);
    if (step) { step.status = "completed"; step.statusLabel = "Completed"; renderActionPlan(); }
    ui.pendingAction.hidden = true;
    await loadActionLog();
    if (response.pageChanged) {
      actionTaskRunning = false;
      ui.actionStop.disabled = true;
      ui.sessionStop.disabled = true;
      ui.actionStart.disabled = false;
      ui.actionStatus.textContent = "The page changed after the approved action. The task stopped; review the new page before continuing.";
      return;
    }
    ui.actionStatus.textContent = "Approved action performed. Refreshing controls for the next step...";
    await proposeNextAction();
  } catch (error) {
    if (step) { step.status = "failed"; step.statusLabel = "Failed"; renderActionPlan(); }
    actionTaskRunning = false;
    ui.actionStop.disabled = true;
    ui.sessionStop.disabled = true;
    ui.actionStart.disabled = false;
    ui.pendingAction.hidden = true;
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = error?.message || "The action was not performed.";
    await loadActionLog();
  }
}
ui.approveAction.addEventListener("click", () => approvePendingAction(false));
ui.confirmAction.addEventListener("click", () => approvePendingAction(true));
ui.skipAction.addEventListener("click", async () => {
  if (!pendingProposal || !actionTaskRunning) return;
  const current = pendingProposal;
  pendingProposal = null;
  ui.approveAction.hidden = false;
  ui.confirmAction.hidden = true;
  const step = actionPlanSteps.find((item) => item.id === current.id);
  if (step) { step.status = "skipped"; step.statusLabel = "Skipped"; renderActionPlan(); }
  if (step?.targetId) currentActionTargetRefs = currentActionTargetRefs.filter((item) => item.id !== step.targetId);
  ui.pendingAction.hidden = true;
  ui.actionStatus.textContent = "Skipped. Finding a different next step...";
  try {
    const response = await callWorker("ACTION_SKIP", { proposalId: current.id });
    if (!response?.ok) throw new Error(response?.error || "Could not skip the proposal.");
    await loadActionLog();
    await proposeNextAction();
  } catch (error) {
    actionTaskRunning = false;
    ui.actionStop.disabled = true;
    ui.sessionStop.disabled = true;
    ui.actionStart.disabled = false;
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = error?.message || "Could not skip the proposal.";
  }
});

ui.saveProfile.addEventListener("click", async () => {
  ui.saveProfile.disabled = true;
  try {
    const response = await callWorker("SAVE_PROFILE", { profile: readProfile() });
    if (!response?.ok) throw new Error(response?.error || "Profile could not be saved.");
    ui.profileStatus.className = "inline-status";
    ui.profileStatus.textContent = "Profile saved locally in this Chrome profile.";
    queueCloudSync();
  } catch (error) {
    ui.profileStatus.className = "inline-status error";
    ui.profileStatus.textContent = error?.message || "Profile could not be saved.";
  } finally { ui.saveProfile.disabled = false; }
});
ui.clearProfile.addEventListener("click", async () => {
  const empty = { version: 1, fields: { name: { value: "", enabled: false }, email: { value: "", enabled: false }, phone: { value: "", enabled: false } } };
  const response = await callWorker("SAVE_PROFILE", { profile: empty });
  if (!response?.ok) { ui.profileStatus.textContent = response?.error || "Profile could not be cleared."; return; }
  for (const [valueKey, enabledKey] of Object.values(profileInputMap)) { ui[valueKey].value = ""; ui[enabledKey].checked = false; }
  ui.profileStatus.textContent = "Profile cleared from this Chrome profile.";
  queueCloudSync();
});
ui.existingSkill.addEventListener("change", () => {
  populateSkillEditor(savedSkills.find((skill) => skill.id === ui.existingSkill.value));
});
ui.saveSkill.addEventListener("click", async () => {
  const selected = savedSkills.find((skill) => skill.id === ui.existingSkill.value);
  const name = ui.skillName.value.trim();
  const taskTemplate = ui.skillTemplate.value.trim();
  const allowedActionTypes = [...document.querySelectorAll(".skill-action-types input:checked")].map((input) => input.value);
  const fieldMappings = ui.skillMapField.value && ui.skillMapLabel.value.trim()
    ? [{ targetLabel: ui.skillMapLabel.value.trim(), profileField: ui.skillMapField.value }] : [];
  const skill = { id: selected?.id || crypto.randomUUID(), name, taskTemplate, allowedActionTypes, fieldMappings, enabled: selected?.enabled !== false };
  const index = savedSkills.findIndex((item) => item.id === skill.id);
  if (index < 0) savedSkills.push(skill); else savedSkills[index] = skill;
  await persistSkills("Saved skill updated locally. Each proposed browser action still needs approval.");
  queueCloudSync();
  ui.existingSkill.value = skill.id;
});
ui.clearSkills.addEventListener("click", async () => {
  savedSkills = [];
  ui.existingSkill.value = "";
  populateSkillEditor(null);
  await persistSkills("All saved skills cleared from this Chrome profile.");
  queueCloudSync();
});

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
