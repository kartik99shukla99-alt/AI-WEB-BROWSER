import { isMessage, makeMessage, MessageType } from "../shared/messages.js";
import { classifyAgentUrl, classifyPageUrl, isSensitivePageUrl, isSupportedPageUrl, normalizeAgentAllowlist, normalizeAgentOrigin } from "../shared/page-guards.js";
import { callGeminiImage, DEFAULT_PROVIDER_SETTINGS, normalizeProviderSettings, runActionProposal, runAssistantTask } from "./providers.js";
import { normalizeProfile, normalizeSkills } from "../shared/personalization.js";

const PENDING_SELECTION_KEY = "pendingSelectionByTab";
const DEFAULTS = { language: "en", schemaVersion: 1 };
const SUPPORTED_LANGUAGES = new Set(["en", "hinglish"]);
const ASSISTANT_TASKS = new Set(["summarize", "ask", "explain", "translate", "draft", "youtube"]);
const ACTION_PROPOSALS_KEY = "pendingActionProposals";
const CANCELLED_ACTION_TASKS_KEY = "cancelledActionTasks";
const ACTION_LOG_KEY = "actionLog";
const PROFILE_KEY = "userProfile";
const SKILLS_KEY = "savedSkills";
const AGENT_ALLOWLIST_KEY = "agentAllowlist";
const AGENT_RESTRICT_KEY = "agentRestrictToAllowlist";

function safetyError(classification) {
  const error = new Error(classification.reason || "This page is blocked by Sahayak's safety policy.");
  error.code = classification.code || "safety_blocked";
  return error;
}

async function requireAgentOrigin(tab) {
  const { [AGENT_ALLOWLIST_KEY]: stored = [], [AGENT_RESTRICT_KEY]: restrictToAllowlist = false } =
    await chrome.storage.local.get([AGENT_ALLOWLIST_KEY, AGENT_RESTRICT_KEY]);
  const classification = classifyAgentUrl(tab?.url, normalizeAgentAllowlist(stored), Boolean(restrictToAllowlist));
  if (!classification.allowed) throw safetyError(classification);
  return classification;
}

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(["preferences", "schemaVersion"]);
  if (!stored.preferences) await chrome.storage.local.set({ preferences: DEFAULTS });
  if (stored.schemaVersion !== 1) await chrome.storage.local.set({ schemaVersion: 1 });

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "sahayak-selection",
      title: "Ask Sahayak about selection",
      contexts: ["selection"]
    });
  });
});

chrome.action.onClicked.addListener(async (tab) => {
  if (tab?.windowId == null) return;
  try {
    await chrome.sidePanel.open({ windowId: tab.windowId });
  } catch {
    // Chrome can reject opening if the user gesture or window is no longer valid.
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "sahayak-selection" || tab?.id == null || tab.windowId == null) return;
  if (!classifyPageUrl(tab.url).allowed) return;
  const panelOpen = chrome.sidePanel.open({ windowId: tab.windowId });
  try {
    const all = await chrome.storage.session.get(PENDING_SELECTION_KEY);
    const byTab = all[PENDING_SELECTION_KEY] || {};
    byTab[String(tab.id)] = {
      text: String(info.selectionText || "").slice(0, 12_000),
      url: tab.url || "",
      createdAt: Date.now()
    };
    await chrome.storage.session.set({ [PENDING_SELECTION_KEY]: byTab });
    await panelOpen;
  } catch {
    // The user can still open Sahayak manually if session storage or panel opening fails.
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  try {
    const stored = await chrome.storage.session.get(PENDING_SELECTION_KEY);
    const byTab = stored[PENDING_SELECTION_KEY] || {};
    if (Object.hasOwn(byTab, String(tabId))) {
      delete byTab[String(tabId)];
      await chrome.storage.session.set({ [PENDING_SELECTION_KEY]: byTab });
    }
  } catch {
    // Stale session entries expire when read and are cleared with the browser session.
  }
});

async function getActiveTab(expectedTabId = null) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id) throw new Error("No active browser tab is available.");
  if (Number.isInteger(expectedTabId) && tab.id !== expectedTabId) throw new Error("The active tab changed. Refresh the page context and try again.");
  return tab;
}

async function cropVisibleScreenshot(imageDataUrl, region) {
  if (!region || ![region.x, region.y, region.width, region.height, region.viewportWidth, region.viewportHeight].every(Number.isFinite) ||
      region.width < 12 || region.height < 12 || region.viewportWidth <= 0 || region.viewportHeight <= 0) {
    throw new Error("The selected screenshot area is invalid. Select it again.");
  }
  if (typeof OffscreenCanvas !== "function" || typeof createImageBitmap !== "function") {
    throw new Error("Area screenshots are unavailable in this Chrome version. Use a full-screen question instead.");
  }
  const source = await createImageBitmap(await (await fetch(imageDataUrl)).blob());
  try {
    const scaleX = source.width / region.viewportWidth;
    const scaleY = source.height / region.viewportHeight;
    const sx = Math.max(0, Math.floor(region.x * scaleX));
    const sy = Math.max(0, Math.floor(region.y * scaleY));
    const sw = Math.min(source.width - sx, Math.ceil(region.width * scaleX));
    const sh = Math.min(source.height - sy, Math.ceil(region.height * scaleY));
    if (sw <= 0 || sh <= 0) throw new Error("The selected screenshot area is outside the visible page.");
    const canvas = new OffscreenCanvas(sw, sh);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The selected screenshot area could not be prepared.");
    context.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.86 });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
    }
    return `data:image/jpeg;base64,${btoa(binary)}`;
  } finally {
    source.close();
  }
}

async function readPage(tab) {
  const classification = classifyPageUrl(tab?.url);
  if (!classification.allowed) throw safetyError(classification);
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["dist/content.js"] });
  } catch {
    const error = new Error("Sahayak needs permission to read this site. Choose Allow site access to let Chrome ask you.");
    error.code = "site_access_required";
    throw error;
  }
  const currentTab = await chrome.tabs.get(tab.id);
  if (!isSupportedPageUrl(currentTab.url) || currentTab.url !== tab.url) {
    throw new Error("The page changed while Sahayak was reading it. Refresh and try again.");
  }
  const response = await chrome.tabs.sendMessage(tab.id, makeMessage(MessageType.PAGE_EXTRACT));
  if (!response?.ok || !response.context) throw new Error(response?.error || "Page extraction failed.");
  if (response.context.url !== currentTab.url) {
    throw new Error("The page changed while Sahayak was reading it. Refresh and try again.");
  }
  return response.context;
}

async function getInteractiveMap(tab) {
  await readPage(tab);
  const response = await chrome.tabs.sendMessage(tab.id, makeMessage(MessageType.ACTION_MAP));
  if (!response?.ok || !response.map) throw new Error(response?.error || "Interactive controls could not be mapped.");
  if (response.map.url !== tab.url) throw new Error("The page changed while controls were mapped. Try again.");
  return response.map;
}

async function sendActionOverlayMessage(tabId, type, payload = {}) {
  const tab = await getActiveTab(tabId);
  await readPage(tab);
  const response = await chrome.tabs.sendMessage(tab.id, makeMessage(type, payload));
  if (!response?.ok) throw new Error(response?.error || "The page controls changed. Scan the page again.");
  return { tabId: tab.id, url: tab.url, ...response };
}

async function recordAction(status, type = "", target = "", createdAt = Date.now()) {
  try {
    const { [ACTION_LOG_KEY]: current = [] } = await chrome.storage.local.get(ACTION_LOG_KEY);
    const entries = Array.isArray(current) ? current : [];
    entries.push({ status, type, target: String(target).slice(0, 120), createdAt });
    await chrome.storage.local.set({ [ACTION_LOG_KEY]: entries.slice(-100) });
  } catch {
    // Logging failure never changes whether an action is allowed to run.
  }
}

async function getSessionMap(key) {
  const data = await chrome.storage.session.get(key);
  const value = data[key];
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

async function discardTaskProposals(taskId) {
  const pending = await getSessionMap(ACTION_PROPOSALS_KEY);
  for (const [id, proposal] of Object.entries(pending)) {
    if (proposal?.taskId === taskId) delete pending[id];
  }
  await chrome.storage.session.set({ [ACTION_PROPOSALS_KEY]: pending });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender?.id !== chrome.runtime.id || !message || !Object.values(MessageType).includes(message.type) ||
      !isMessage(message, message.type)) return false;

  if (message.type === MessageType.GET_PAGE_CONTEXT) {
    (async () => {
      try {
        const requestedTabId = Number.isInteger(message.payload?.tabId) ? message.payload.tabId : null;
        const tab = await getActiveTab(requestedTabId);
        const context = await readPage(tab);
        sendResponse({ ok: true, tabId: tab.id, context });
      } catch (error) {
        sendResponse({ ok: false, code: error?.code || "request_failed", error: error?.message || "Could not read the current page." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.GET_PENDING_SELECTION) {
    (async () => {
      try {
        const tab = await getActiveTab();
        const stored = await chrome.storage.session.get(PENDING_SELECTION_KEY);
        const byTab = stored[PENDING_SELECTION_KEY] || {};
        const item = byTab[String(tab.id)];
        if (item && (Date.now() - item.createdAt > 10 * 60_000 || item.url !== (tab.url || ""))) {
          delete byTab[String(tab.id)];
          await chrome.storage.session.set({ [PENDING_SELECTION_KEY]: byTab });
          sendResponse({ ok: true, selection: "" });
          return;
        }
        if (item) {
          delete byTab[String(tab.id)];
          await chrome.storage.session.set({ [PENDING_SELECTION_KEY]: byTab });
        }
        sendResponse({ ok: true, selection: item?.text || "" });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Could not load selected text." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.SAVE_PREFERENCE) {
    (async () => {
      try {
        const language = message.payload?.language;
        if (!SUPPORTED_LANGUAGES.has(language)) throw new Error("Unsupported response language.");
        const { preferences = DEFAULTS } = await chrome.storage.local.get("preferences");
        await chrome.storage.local.set({ preferences: { ...preferences, language }, schemaVersion: 1 });
        sendResponse({ ok: true, preferences: { ...preferences, language } });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Preference could not be saved." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.GET_PROVIDER_SETTINGS) {
    (async () => {
      try {
        const { providerSettings } = await chrome.storage.local.get("providerSettings");
        sendResponse({ ok: true, settings: normalizeProviderSettings(providerSettings || DEFAULT_PROVIDER_SETTINGS) });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Provider settings could not be loaded." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.SAVE_PROVIDER_SETTINGS) {
    (async () => {
      try {
        const settings = normalizeProviderSettings(message.payload?.settings);
        await chrome.storage.local.set({ providerSettings: settings, schemaVersion: 1 });
        sendResponse({ ok: true, settings });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Provider settings could not be saved." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.GET_AGENT_ALLOWLIST) {
    (async () => {
      try {
        const { [AGENT_ALLOWLIST_KEY]: stored = [], [AGENT_RESTRICT_KEY]: restrictToAllowlist = false } =
          await chrome.storage.local.get([AGENT_ALLOWLIST_KEY, AGENT_RESTRICT_KEY]);
        const origins = normalizeAgentAllowlist(stored);
        sendResponse({ ok: true, origins, restrictToAllowlist: Boolean(restrictToAllowlist), sensitiveOrigins: origins.filter((origin) => isSensitivePageUrl(origin)) });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Agent allowlist could not be loaded." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.SAVE_AGENT_ALLOWLIST) {
    (async () => {
      try {
        const origins = message.payload?.origins;
        if (!Array.isArray(origins) || origins.length > 40) throw new Error("The agent allowlist must contain at most 40 origins.");
        const normalized = [...new Set(origins.map((origin) => normalizeAgentOrigin(origin)))];
        const restrictToAllowlist = typeof message.payload?.restrictToAllowlist === "boolean" ? message.payload.restrictToAllowlist : false;
        await chrome.storage.local.set({ [AGENT_ALLOWLIST_KEY]: normalized, [AGENT_RESTRICT_KEY]: restrictToAllowlist, schemaVersion: 1 });
        sendResponse({ ok: true, origins: normalized, restrictToAllowlist, sensitiveOrigins: normalized.filter((origin) => isSensitivePageUrl(origin)) });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Agent allowlist could not be saved." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.GET_PROFILE) {
    (async () => {
      try {
        const { [PROFILE_KEY]: profile } = await chrome.storage.local.get(PROFILE_KEY);
        sendResponse({ ok: true, profile: normalizeProfile(profile) });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Profile could not be loaded." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.SAVE_PROFILE) {
    (async () => {
      try {
        const profile = normalizeProfile(message.payload?.profile);
        await chrome.storage.local.set({ [PROFILE_KEY]: profile });
        sendResponse({ ok: true, profile });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Profile could not be saved." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.GET_SKILLS) {
    (async () => {
      try {
        const { [SKILLS_KEY]: stored } = await chrome.storage.local.get(SKILLS_KEY);
        sendResponse({ ok: true, skills: normalizeSkills(stored || []) });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Saved skills could not be loaded." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.SAVE_SKILLS) {
    (async () => {
      try {
        const skills = normalizeSkills(message.payload?.skills);
        await chrome.storage.local.set({ [SKILLS_KEY]: skills });
        sendResponse({ ok: true, skills });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Saved skills could not be saved." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.ASSISTANT_REQUEST) {
    (async () => {
      try {
        const request = message.payload?.request;
        if (!request || !ASSISTANT_TASKS.has(request.task)) throw new Error("Choose a supported assistant action.");
        const userText = typeof request.userText === "string" ? request.userText.trim().slice(0, 4_000) : "";
        if (request.task === "ask" && !userText) throw new Error("Enter a question about this page.");
        const history = Array.isArray(request.history)
          ? request.history.slice(-6).filter((turn) => turn && ["user", "assistant"].includes(turn.role) && typeof turn.text === "string")
            .map((turn) => ({ role: turn.role, text: turn.text.slice(0, 2_000) }))
          : [];
        const { preferences = DEFAULTS, providerSettings = DEFAULT_PROVIDER_SETTINGS } =
          await chrome.storage.local.get(["preferences", "providerSettings"]);
        let pageContext = null;
        let selectedText = typeof request.selectedText === "string" ? request.selectedText.slice(0, 12_000) : "";
        if (request.task !== "youtube") {
          const tab = await getActiveTab();
          pageContext = await readPage(tab);
          if (!selectedText) selectedText = pageContext.selection || "";
        }
        if (["explain", "translate", "draft"].includes(request.task) && !selectedText) {
          throw new Error("Select some page text first, then try that quick action.");
        }
        const providerPageContext = ["explain", "translate", "draft"].includes(request.task) && pageContext
          ? { title: pageContext.title, url: pageContext.url, text: "" }
          : pageContext;
        const result = await runAssistantTask(normalizeProviderSettings(providerSettings), {
          task: request.task,
          userText,
          pageContext: providerPageContext,
          selectedText,
          history,
          youtubeUrl: typeof request.youtubeUrl === "string" ? request.youtubeUrl.slice(0, 2_048) : "",
          language: preferences.language === "hinglish" ? "hinglish" : "en"
        });
        sendResponse({ ok: true, answer: result.answer, provider: result.provider, fallbackUsed: result.fallbackUsed });
      } catch (error) {
        sendResponse({ ok: false, code: error?.code || "request_failed", error: error?.message || "Sahayak could not complete this request." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.SCREENSHOT_QUESTION) {
    (async () => {
      try {
        const question = typeof message.payload?.question === "string" ? message.payload.question.trim().slice(0, 2_000) : "";
        if (!question) throw new Error("Ask a question about the visible screen.");
        const requestedTabId = Number.isInteger(message.payload?.tabId) ? message.payload.tabId : null;
        const tab = await getActiveTab(requestedTabId);
        if (tab.windowId == null || !isSupportedPageUrl(tab.url)) {
          throw new Error("Screenshot questions are unavailable on this page.");
        }
        // This also applies page-level sensitive-content checks before capture.
        await readPage(tab);
        const beforeCapture = await getActiveTab();
        if (beforeCapture.id !== tab.id || beforeCapture.url !== tab.url) throw new Error("The active page changed before capture. Try again.");
        const region = message.payload?.region || null;
        if (region) {
          if (region.url !== tab.url) throw new Error("The page changed after you selected the screenshot area. Select an area again.");
          const viewport = await chrome.tabs.sendMessage(tab.id, makeMessage(MessageType.SCREENSHOT_VIEWPORT));
          if (!viewport?.ok || viewport.url !== tab.url || viewport.viewportWidth !== region.viewportWidth || viewport.viewportHeight !== region.viewportHeight) {
            throw new Error("The page size changed after selection. Select the screenshot area again.");
          }
        }
        let screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 78 });
        const afterCapture = await getActiveTab();
        if (afterCapture.id !== tab.id || afterCapture.url !== tab.url) throw new Error("The active page changed during capture. The screenshot was discarded.");
        if (region) screenshot = await cropVisibleScreenshot(screenshot, region);
        const { preferences = DEFAULTS, providerSettings = DEFAULT_PROVIDER_SETTINGS } =
          await chrome.storage.local.get(["preferences", "providerSettings"]);
        const settings = normalizeProviderSettings(providerSettings);
        const answer = await callGeminiImage({
          apiKey: settings.geminiApiKey,
          model: settings.geminiVisionModel,
          question,
          imageDataUrl: screenshot,
          language: preferences.language === "hinglish" ? "hinglish" : "en"
        });
        sendResponse({ ok: true, answer, provider: "gemini-vision" });
      } catch (error) {
        sendResponse({ ok: false, code: error?.code || "request_failed", error: error?.message || "The screenshot could not be analyzed." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.SCREENSHOT_SELECT_REGION) {
    (async () => {
      try {
        const requestedTabId = Number.isInteger(message.payload?.tabId) ? message.payload.tabId : null;
        const tab = await getActiveTab(requestedTabId);
        if (!isSupportedPageUrl(tab.url)) throw new Error("Area selection is unavailable on this page.");
        await readPage(tab);
        const response = await chrome.tabs.sendMessage(tab.id, makeMessage(MessageType.SCREENSHOT_SELECT_REGION));
        const currentTab = await getActiveTab();
        if (currentTab.id !== tab.id || currentTab.url !== tab.url) throw new Error("The page changed during area selection. Try again.");
        if (!response?.ok || response.region?.url !== tab.url) throw new Error(response?.error || "No screenshot area was selected.");
        sendResponse({ ok: true, tabId: tab.id, url: tab.url, region: response.region });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Screenshot area selection failed." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.CHECK_AGENT_ACCESS) {
    (async () => {
      try {
        const requestedTabId = Number.isInteger(message.payload?.tabId) ? message.payload.tabId : null;
        const tab = await getActiveTab(requestedTabId);
        const classification = await requireAgentOrigin(tab);
        sendResponse({ ok: true, origin: classification.origin });
      } catch (error) {
        sendResponse({ ok: false, code: error?.code || "request_failed", error: error?.message || "Browser actions are unavailable on this page." });
      }
    })();
    return true;
  }

  if ([MessageType.ACTION_SCAN, MessageType.ACTION_CLEAR_BADGES, MessageType.ACTION_FOCUS].includes(message.type)) {
    (async () => {
      try {
        const tabId = Number.isInteger(message.payload?.tabId) ? message.payload.tabId : null;
        const tab = await getActiveTab(tabId);
        if (message.type !== MessageType.ACTION_CLEAR_BADGES) await requireAgentOrigin(tab);
        if (message.type === MessageType.ACTION_SCAN) {
          const map = await getInteractiveMap(tab);
          const currentTab = await getActiveTab(tab.id);
          if (currentTab.url !== tab.url || map.url !== tab.url) throw new Error("The page changed during the scan. Scan it again.");
          sendResponse({ ok: true, tabId: tab.id, url: tab.url, map });
          return;
        }
        const payload = message.type === MessageType.ACTION_FOCUS
          ? { targetId: String(message.payload?.targetId || ""), snapshotId: String(message.payload?.snapshotId || "") }
          : {};
        const response = message.type === MessageType.ACTION_CLEAR_BADGES
          ? await chrome.tabs.sendMessage(tab.id, makeMessage(message.type))
          : await sendActionOverlayMessage(tab.id, message.type, payload);
        if (!response?.ok) throw new Error(response?.error || "The page controls changed. Scan the page again.");
        const currentTab = await getActiveTab(tab.id);
        if (currentTab.url !== tab.url) throw new Error("The page changed during this request. Scan it again.");
        sendResponse({ ok: true, tabId: tab.id, url: tab.url, result: response.result });
      } catch (error) {
        sendResponse({ ok: false, code: error?.code || "request_failed", error: error?.message || "Could not update the page scan." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.ACTION_PROPOSE) {
    (async () => {
      try {
        const taskId = typeof message.payload?.taskId === "string" ? message.payload.taskId.slice(0, 100) : "";
        const taskText = typeof message.payload?.taskText === "string" ? message.payload.taskText.trim().slice(0, 2_000) : "";
        const skillId = typeof message.payload?.skillId === "string" ? message.payload.skillId.slice(0, 64) : "";
        if (message.payload?.targetRefs !== undefined && !Array.isArray(message.payload.targetRefs)) throw new Error("Selected controls are invalid. Scan the page and select them again.");
        const requestedTargetRefs = Array.isArray(message.payload?.targetRefs)
          ? message.payload.targetRefs.slice(0, 60).filter((item) => item && typeof item.id === "string" && typeof item.label === "string")
            .map((item) => ({ id: item.id.slice(0, 16), label: item.label.slice(0, 180), role: String(item.role || "").slice(0, 40), type: String(item.type || "").slice(0, 30) }))
          : [];
        if (!taskId || !taskText) throw new Error("Describe what you want to do on this page.");
        const cancelled = await getSessionMap(CANCELLED_ACTION_TASKS_KEY);
        if (cancelled[taskId] && Date.now() - cancelled[taskId] < 10 * 60_000) {
          sendResponse({ ok: false, cancelled: true, error: "This action task was stopped." });
          return;
        }
        const tab = await getActiveTab();
        await requireAgentOrigin(tab);
        const pageContext = await readPage(tab);
        const actionMap = await getInteractiveMap(tab);
        const { preferences = DEFAULTS, providerSettings = DEFAULT_PROVIDER_SETTINGS } =
          await chrome.storage.local.get(["preferences", "providerSettings"]);
        let skill = null;
        if (skillId) {
          const [storedSkills, storedProfile] = await Promise.all([
            chrome.storage.local.get(SKILLS_KEY), chrome.storage.local.get(PROFILE_KEY)
          ]);
          skill = normalizeSkills(storedSkills[SKILLS_KEY] || []).find((item) => item.id === skillId && item.enabled);
          if (!skill) throw new Error("That saved skill is unavailable or disabled.");
          skill = { ...skill, mappedValues: skill.fieldMappings.flatMap((mapping) => {
            const field = normalizeProfile(storedProfile[PROFILE_KEY]).fields[mapping.profileField];
            return field.enabled && field.value ? [{ targetLabel: mapping.targetLabel, value: field.value, profileField: mapping.profileField }] : [];
          }) };
        }
        const selectedTargets = requestedTargetRefs.map((reference) => actionMap.elements.find((item) => item.id === reference.id && item.label === reference.label && item.role === reference.role && item.type === reference.type));
        if (selectedTargets.some((item) => !item || !item.safeToInteract)) throw new Error("A selected control changed or is no longer safe. Scan again and choose controls.");
        if (Array.isArray(message.payload?.targetRefs) && requestedTargetRefs.length === 0) {
          await recordAction("task-done");
          sendResponse({ ok: true, done: true, reason: "All selected controls have been handled.", map: actionMap });
          return;
        }
        const proposalMap = selectedTargets.length ? { ...actionMap, elements: selectedTargets } : actionMap;
        const result = await runActionProposal(normalizeProviderSettings(providerSettings), {
          taskText,
          language: preferences.language === "hinglish" ? "hinglish" : "en",
          pageContext,
          actionMap: proposalMap,
          skill
        });
        const latestCancelled = await getSessionMap(CANCELLED_ACTION_TASKS_KEY);
        if (latestCancelled[taskId] && Date.now() - latestCancelled[taskId] < 10 * 60_000) {
          sendResponse({ ok: false, cancelled: true, error: "This action task was stopped." });
          return;
        }
        if (result.proposal.type === "done") {
          await recordAction("task-done");
          sendResponse({ ok: true, done: true, reason: result.proposal.reason, map: actionMap, provider: result.provider });
          return;
        }
        const proposalId = crypto.randomUUID();
        const pending = await getSessionMap(ACTION_PROPOSALS_KEY);
        for (const [id, proposal] of Object.entries(pending)) {
          if (!proposal || Date.now() - proposal.createdAt > 2 * 60_000) delete pending[id];
        }
        const proposedTarget = actionMap.elements.find((item) => item.id === result.proposal.targetId);
        pending[proposalId] = {
          taskId, tabId: tab.id, url: tab.url, snapshotId: actionMap.snapshotId,
          action: result.proposal,
          target: proposedTarget?.label || "",
          requiresConfirmation: Boolean(proposedTarget?.requiresConfirmation),
          confirmationKind: proposedTarget?.confirmationKind || "",
          createdAt: Date.now()
        };
        await chrome.storage.session.set({ [ACTION_PROPOSALS_KEY]: pending });
        await recordAction("proposed", result.proposal.type, pending[proposalId].target);
        sendResponse({ ok: true, done: false, proposalId, proposal: result.proposal, map: actionMap, provider: result.provider, fallbackUsed: result.fallbackUsed });
      } catch (error) {
        await recordAction("proposal-rejected");
        sendResponse({ ok: false, code: error?.code || "request_failed", error: error?.message || "A safe action could not be proposed." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.ACTION_APPROVE) {
    (async () => {
      try {
        const proposalId = typeof message.payload?.proposalId === "string" ? message.payload.proposalId : "";
        const pending = await getSessionMap(ACTION_PROPOSALS_KEY);
        const proposal = pending[proposalId];
        if (!proposal || Date.now() - proposal.createdAt > 2 * 60_000) throw new Error("This approval expired. Ask Sahayak to propose the action again.");
        const tab = await getActiveTab();
        if (tab.id !== proposal.tabId || tab.url !== proposal.url) throw new Error("The page changed. This approval was cancelled.");
        await requireAgentOrigin(tab);
        if (proposal.requiresConfirmation && message.payload?.confirmed !== true) {
          proposal.confirmationRequestedAt = Date.now();
          await chrome.storage.session.set({ [ACTION_PROPOSALS_KEY]: pending });
          await recordAction("confirmation-requested", proposal.action.type, proposal.target);
          sendResponse({ ok: true, requiresConfirmation: true, target: proposal.target });
          return;
        }
        if (proposal.requiresConfirmation && (!Number.isFinite(proposal.confirmationRequestedAt) || Date.now() - proposal.confirmationRequestedAt > 60_000)) {
          throw new Error("The extra confirmation expired. Review the action and approve it again.");
        }
        delete pending[proposalId];
        await chrome.storage.session.set({ [ACTION_PROPOSALS_KEY]: pending });
        await recordAction("approved", proposal.action.type, proposal.target);
        const response = await chrome.tabs.sendMessage(tab.id, makeMessage(MessageType.ACTION_EXECUTE, {
          snapshotId: proposal.snapshotId,
          targetId: proposal.action.targetId,
          type: proposal.action.type,
          value: proposal.action.value
        }));
        if (!response?.ok) {
          await recordAction("rejected", proposal.action.type, proposal.target);
          throw new Error(response?.error || "The approved action could not be performed.");
        }
        await recordAction("performed", proposal.action.type, proposal.target);
        let pageChanged = false;
        try {
          const updatedTab = await chrome.tabs.get(tab.id);
          pageChanged = updatedTab.url !== proposal.url;
        } catch {
          pageChanged = true;
        }
        sendResponse({ ok: true, result: response.result, pageChanged });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "The approved action could not be performed." });
      }
    })();
    return true;
  }

  if (message.type === MessageType.ACTION_SKIP) {
    (async () => {
      const proposalId = typeof message.payload?.proposalId === "string" ? message.payload.proposalId : "";
      const pending = await getSessionMap(ACTION_PROPOSALS_KEY);
      const proposal = pending[proposalId];
      if (proposal) delete pending[proposalId];
      await chrome.storage.session.set({ [ACTION_PROPOSALS_KEY]: pending });
      await recordAction("skipped", proposal?.action?.type || "", proposal?.target || "");
      sendResponse({ ok: true });
    })().catch(() => sendResponse({ ok: false, error: "The skipped action could not be recorded." }));
    return true;
  }

  if (message.type === MessageType.ACTION_STOP) {
    (async () => {
      const taskId = typeof message.payload?.taskId === "string" ? message.payload.taskId.slice(0, 100) : "";
      if (taskId) {
        const cancelled = await getSessionMap(CANCELLED_ACTION_TASKS_KEY);
        cancelled[taskId] = Date.now();
        await chrome.storage.session.set({ [CANCELLED_ACTION_TASKS_KEY]: cancelled });
        await discardTaskProposals(taskId);
      }
      await recordAction("stopped");
      sendResponse({ ok: true });
    })().catch(() => sendResponse({ ok: false, error: "The action task could not be stopped cleanly." }));
    return true;
  }

  if (message.type === MessageType.GET_ACTION_LOG) {
    (async () => {
      const { [ACTION_LOG_KEY]: entries = [] } = await chrome.storage.local.get(ACTION_LOG_KEY);
      sendResponse({ ok: true, entries: Array.isArray(entries) ? entries.slice(-100) : [] });
    })().catch(() => sendResponse({ ok: false, error: "Action history could not be loaded." }));
    return true;
  }
  return false;
});
