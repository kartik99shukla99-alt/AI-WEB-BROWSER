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
  dot: $("page-status-dot"), meta: $("context-meta"), language: $("language-select"),
  selectionCard: $("selection-card"), selection: $("selection-text"), clearSelection: $("clear-selection"), attachPageSelection: $("attach-page-selection"),
  aiReadiness: $("ai-readiness"), modeTabs: document.querySelector(".mode-tabs"),
  nav: $("sahayak-nav"), navToggle: $("navigation-toggle"), navBackdrop: $("nav-backdrop"),
  attachedSelection: $("attached-selection"), attachmentLabel: $("attachment-label"), attachSelection: $("attach-selection"),
  fileUpload: $("file-upload"), removeAttachment: $("remove-attachment"),
  details: $("context-details"), preview: $("page-text-preview"), conversation: $("conversation"),
  prompt: $("prompt-input"), send: $("send-button"), summarize: $("quick-summarize"),
  screenshotQuestion: $("screenshot-question"), screenshotAsk: $("screenshot-ask"), screenshotSelectArea: $("screenshot-select-area"),
  screenshotRegionStatus: $("screenshot-region-status"),
  youtubeUrl: $("youtube-url"), youtube: $("youtube-button"), assistantStatus: $("assistant-status"),
  provider: $("provider-select"), geminiKey: $("gemini-key"), geminiModel: $("gemini-model"), geminiVisionModel: $("gemini-vision-model"),
  groqKey: $("groq-key"), groqModel: $("groq-model"), fallback: $("groq-fallback"),
  saveSettings: $("save-settings"), settingsStatus: $("settings-status"),
  chatTab: $("chat-tab"), actionTab: $("action-tab"), chatPanel: $("chat-panel"), actionPanel: $("action-panel"),
  actionTask: $("action-task"), actionStart: $("action-start"), actionStop: $("action-stop"), actionStatus: $("action-status"),
  actionMapDetails: $("action-map-details"), actionMapList: $("action-map-list"), pendingAction: $("pending-action"),
  pendingTitle: $("pending-title"), pendingReason: $("pending-reason"), pendingValue: $("pending-value"),
  approveAction: $("approve-action"), skipAction: $("skip-action"), actionLogList: $("action-log-list")
  , profileName: $("profile-name"), profileEmail: $("profile-email"), profilePhone: $("profile-phone"),
  profileNameEnabled: $("profile-name-enabled"), profileEmailEnabled: $("profile-email-enabled"), profilePhoneEnabled: $("profile-phone-enabled"),
  saveProfile: $("save-profile"), clearProfile: $("clear-profile"), profileStatus: $("profile-status"),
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
let selectedScreenshotRegion = null;
let attachedText = "";
let attachedFileName = "";
let activeView = "chat";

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

async function requestCurrentSiteAccess(tab) {
  let sitePattern;
  try {
    const url = new URL(tab?.url || "");
    if (!["http:", "https:"].includes(url.protocol)) return false;
    sitePattern = `${url.origin}/*`;
  } catch {
    return false;
  }
  const permission = { origins: [sitePattern] };
  if (await chrome.permissions.contains(permission)) return true;
  return chrome.permissions.request(permission);
}

async function loadPage({ requestAccess = false } = {}) {
  ui.refresh.disabled = true;
  ui.meta.hidden = true;
  ui.details.hidden = true;
  ui.title.textContent = "Loading current page...";
  ui.url.textContent = "";
  ui.preview.textContent = "";
  showSelection("");
  showAttachment("");
  ui.dot.className = "status-dot";
  currentTabId = null;
  selectedScreenshotRegion = null;
  ui.screenshotRegionStatus.textContent = "";
  setStatus("Reading the active page...");
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id) throw new Error("No active browser tab is available.");
    currentTabId = tab.id;
    if (requestAccess && !(await requestCurrentSiteAccess(tab))) {
      throw new Error("Sahayak needs permission for this site. Allow access in Chrome, then refresh page context.");
    }
    const result = await callWorker("GET_PAGE_CONTEXT", { tabId: tab.id });
    if (!result?.ok) throw new Error(result?.error || "Could not read the page.");
    if (result.tabId !== tab.id) throw new Error("The active tab changed. Refresh page context again.");
    showContext(result.context);
  } catch (error) {
    ui.title.textContent = "Page unavailable";
    ui.url.textContent = "";
    ui.preview.textContent = "";
    setStatus(error?.message || "Could not read the active page.", "error");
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

async function startActionTask(taskText, skillId = "") {
  const text = String(taskText || "").trim();
  if (!text) {
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = "Describe the browser task first.";
    return;
  }
  actionTaskId = crypto.randomUUID();
  currentActionTaskText = text;
  currentSkillId = skillId;
  actionTaskRunning = true;
  pendingProposal = null;
  ui.pendingAction.hidden = true;
  ui.actionStart.disabled = true;
  ui.actionStop.disabled = false;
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
  ui.actionMapList.replaceChildren();
  for (const element of map?.elements || []) {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.className = "action-map-label";
    label.textContent = `${element.id}: ${element.label}`;
    const details = document.createElement("span");
    details.className = "action-map-actions";
    details.textContent = ` (${element.role}; ${element.allowedActions.length ? element.allowedActions.join(", ") : "not available for automation"})`;
    item.append(label, details);
    ui.actionMapList.append(item);
  }
  ui.actionMapDetails.hidden = false;
}

function renderProposal(result) {
  pendingProposal = { id: result.proposalId, proposal: result.proposal, map: result.map };
  renderActionMap(result.map);
  const target = result.map.elements.find((item) => item.id === result.proposal.targetId);
  const verb = { click: "Click", fill: "Fill", select: "Choose", check: "Check" }[result.proposal.type] || result.proposal.type;
  ui.pendingTitle.textContent = `${verb}: ${target?.label || "Unknown control"}`;
  ui.pendingReason.textContent = result.proposal.reason;
  const hasValue = typeof result.proposal.value === "string";
  ui.pendingValue.hidden = !hasValue;
  ui.pendingValue.textContent = hasValue ? `Proposed value: ${result.proposal.value}` : "";
  ui.pendingAction.hidden = false;
  ui.approveAction.disabled = false;
  ui.skipAction.disabled = false;
  ui.actionStatus.textContent = "Review the proposal. Nothing will happen until you approve it.";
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
    const response = await callWorker("ACTION_PROPOSE", { taskId: actionTaskId, taskText: currentActionTaskText, skillId: currentSkillId });
    if (!actionTaskRunning) return;
    if (!response?.ok) throw new Error(response?.error || "No safe action could be proposed.");
    renderActionMap(response.map);
    if (response.done) {
      pendingProposal = null;
      ui.pendingAction.hidden = true;
      actionTaskRunning = false;
      ui.actionStop.disabled = true;
      ui.actionStart.disabled = false;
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
    ui.actionStart.disabled = false;
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = error?.message || "No safe action could be proposed.";
    await loadActionLog();
  }
}

async function stopActionTask() {
  if (!actionTaskRunning) return;
  const taskId = actionTaskId;
  actionTaskRunning = false;
  pendingProposal = null;
  ui.pendingAction.hidden = true;
  ui.actionStop.disabled = true;
  ui.actionStart.disabled = false;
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

ui.refresh.addEventListener("click", () => loadPage({ requestAccess: true }));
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
$("quick-explain").addEventListener("click", () => runTask("explain", { selectedText, label: "Explain selected text" }));
$("quick-translate").addEventListener("click", () => runTask("translate", { selectedText, label: "Translate selected text" }));
$("quick-screenshot").addEventListener("click", () => {
  setView("chat");
  ui.screenshotSelectArea.click();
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
  } catch (error) {
    ui.settingsStatus.className = "inline-status error";
    ui.settingsStatus.textContent = error?.message || "Provider settings could not be saved.";
  } finally {
    ui.saveSettings.disabled = false;
  }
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
  startActionTask(ui.actionTask.value);
});
ui.actionStop.addEventListener("click", stopActionTask);
ui.refreshActionLog.addEventListener("click", loadActionLog);
ui.approveAction.addEventListener("click", async () => {
  if (!pendingProposal || !actionTaskRunning) return;
  const current = pendingProposal;
  pendingProposal = null;
  ui.approveAction.disabled = true;
  ui.skipAction.disabled = true;
  ui.actionStatus.textContent = "Performing the approved action...";
  try {
    const response = await callWorker("ACTION_APPROVE", { proposalId: current.id });
    if (!response?.ok) throw new Error(response?.error || "The action was not performed.");
    ui.pendingAction.hidden = true;
    await loadActionLog();
    if (response.pageChanged) {
      actionTaskRunning = false;
      ui.actionStop.disabled = true;
      ui.actionStart.disabled = false;
      ui.actionStatus.textContent = "The page changed after the approved action. The task stopped; review the new page before continuing.";
      return;
    }
    ui.actionStatus.textContent = "Approved action performed. Refreshing controls for the next step...";
    await proposeNextAction();
  } catch (error) {
    actionTaskRunning = false;
    ui.actionStop.disabled = true;
    ui.actionStart.disabled = false;
    ui.pendingAction.hidden = true;
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = error?.message || "The action was not performed.";
    await loadActionLog();
  }
});
ui.skipAction.addEventListener("click", async () => {
  if (!pendingProposal || !actionTaskRunning) return;
  const current = pendingProposal;
  pendingProposal = null;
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
  ui.existingSkill.value = skill.id;
});
ui.clearSkills.addEventListener("click", async () => {
  savedSkills = [];
  ui.existingSkill.value = "";
  populateSkillEditor(null);
  await persistSkills("All saved skills cleared from this Chrome profile.");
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
    await loadPersonalization();
  } catch (error) {
    ui.skillStatus.className = "inline-status error";
    ui.skillStatus.textContent = error?.message || "Personalization could not be loaded.";
  }
  await loadPage();
})();
