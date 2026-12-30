var VERSION = 1;
const $ = (id) => document.getElementById(id);

// These ordered classic scripts share this side-panel state; app/init.js runs after all bindings.
var DEFAULT_SETTINGS = {
  provider: "gemini",
  geminiApiKey: "",
  geminiModel: "gemini-3.5-flash-lite",
  geminiVisionModel: "gemini-3.8-flash",
  groqApiKey: "",
  groqModel: "llama-3.3-70b-versatile",
  fallbackToGroq: false
};

var ui = {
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
  approveAction: $("approve-action"), confirmAction: $("confirm-action"), approvalNote: $("approval-note"), skipAction: $("skip-action"), actionLogList: $("action-log-list"),
  profileName: $("profile-name"), profileEmail: $("profile-email"), profilePhone: $("profile-phone"),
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

var savedLanguage = "en";
var selectedText = "";
var busy = false;
var conversationHistory = [];
var actionTaskId = "";
var actionTaskRunning = false;
var pendingProposal = null;
var savedSkills = [];
var currentActionTaskText = "";
var currentSkillId = "";
var currentTabId = null;
var currentPageOrigin = "";
var selectedScreenshotRegion = null;
var attachedText = "";
var attachedFileName = "";
var activeView = "chat";
var currentScannedMap = null;
var actionPlanSteps = [];
var selectedActionTargetIds = new Set();
var currentActionTargetRefs = [];
var currentActionTargetRestricted = false;
var agentAllowlist = [];
var agentSensitiveOrigins = new Set();
var agentRestrictToAllowlist = false;
var pendingAccountMerge = null;
var cloudSyncTimer = null;
var speechRecognition = null;
var voiceTranscript = "";

var profileInputMap = {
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
