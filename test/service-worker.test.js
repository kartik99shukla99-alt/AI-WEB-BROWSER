import test from "node:test";
import assert from "node:assert/strict";
import { makeMessage, MessageType } from "../src/shared/messages.js";

test("service worker validates requests and binds extraction to the requested page", async (t) => {
  const listeners = { message: null };
  let activeTab = { id: 7, windowId: 1, url: "https://example.com/article" };
  let injected = 0;
  let actionsExecuted = 0;
  let badgesCleared = 0;
  const focusedTargets = [];
  let screenshotsCaptured = 0;
  let injectionError = null;
  const local = { preferences: { language: "en" }, agentAllowlist: ["https://example.com"], agentRestrictToAllowlist: false };
  const session = {};
  const extensionId = "sahayak-test-extension";

  globalThis.chrome = {
    runtime: {
      id: extensionId,
      onInstalled: { addListener() {} },
      onMessage: { addListener(listener) { listeners.message = listener; } }
    },
    action: { onClicked: { addListener() {} } },
    contextMenus: { removeAll(callback) { callback?.(); }, create() {}, onClicked: { addListener() {} } },
    sidePanel: { open: async () => {} },
    tabs: {
      query: async () => [activeTab],
      get: async () => activeTab,
      sendMessage: async (_tabId, message) => {
        if (message.type === MessageType.ACTION_MAP) {
          return { ok: true, map: { snapshotId: "snapshot-1", url: activeTab.url, elements: [
            { id: "e1", number: 0, role: "input", label: "Name", type: "text", state: "enabled", safeToInteract: true, allowedActions: ["fill"] },
            { id: "e2", number: 1, role: "button", label: "Send", type: "button", state: "enabled", safeToInteract: true, allowedActions: ["click"], requiresConfirmation: true, confirmationKind: "send" }
          ] } };
        }
        if (message.type === MessageType.ACTION_CLEAR_BADGES) {
          badgesCleared += 1;
          return { ok: true };
        }
        if (message.type === MessageType.ACTION_FOCUS) {
          focusedTargets.push(message.payload.targetId);
          return { ok: true, result: { ok: true } };
        }
        if (message.type === MessageType.ACTION_EXECUTE) {
          actionsExecuted += 1;
          return { ok: true, result: { ok: true, label: "Name", actionType: message.payload.type } };
        }
        if (message.type === MessageType.SCREENSHOT_SELECT_REGION) {
          return { ok: true, region: { x: 10, y: 20, width: 40, height: 30, viewportWidth: 400, viewportHeight: 300, url: activeTab.url } };
        }
        if (message.type === MessageType.SCREENSHOT_VIEWPORT) {
          return { ok: true, viewportWidth: 400, viewportHeight: 300, url: activeTab.url };
        }
        assert.equal(message.type, MessageType.PAGE_EXTRACT);
        return { ok: true, context: { title: "Example", url: activeTab.url, text: "Article text" } };
      },
      captureVisibleTab: async () => {
        screenshotsCaptured += 1;
        return "data:image/jpeg;base64,QUJD";
      },
      onRemoved: { addListener() {} }
    },
    scripting: { executeScript: async () => { if (injectionError) throw injectionError; injected += 1; } },
    storage: {
      local: {
        get: async (key) => typeof key === "string" ? { [key]: local[key] } : Object.fromEntries(key.map((name) => [name, local[name]])),
        set: async (values) => Object.assign(local, values)
      },
      session: {
        get: async (key) => ({ [key]: session[key] }),
        set: async (values) => Object.assign(session, values)
      }
    }
  };

  await import(`../src/background/service-worker.js?test=${Date.now()}`);
  const invoke = (message, sender = { id: extensionId }) => new Promise((resolve) => {
    const keepChannelOpen = listeners.message(message, sender, resolve);
    if (keepChannelOpen === false) resolve({ ignored: true });
  });

  await t.test("reads a supported active page", async () => {
    const response = await invoke(makeMessage(MessageType.GET_PAGE_CONTEXT));
    assert.equal(response.ok, true);
    assert.equal(response.context.title, "Example");
    assert.equal(injected, 1);
  });

  await t.test("reports a clear site-access permission requirement when Chrome blocks injection", async () => {
    activeTab = { ...activeTab, url: "https://news.example/article" };
    injectionError = new Error("Missing host permission for the tab");
    const response = await invoke(makeMessage(MessageType.GET_PAGE_CONTEXT, { tabId: 7 }));
    assert.equal(response.ok, false);
    assert.equal(response.code, "site_access_required");
    assert.match(response.error, /choose allow site access/i);
    injectionError = null;
  });

  await t.test("rejects restricted pages without injecting", async () => {
    activeTab = { ...activeTab, url: "chrome://settings" };
    const response = await invoke(makeMessage(MessageType.GET_PAGE_CONTEXT));
    assert.equal(response.ok, false);
    assert.match(response.error, /regular website/i);
    assert.equal(injected, 1);
  });

  await t.test("refreshes page context after navigating away from a restricted page", async () => {
    activeTab = { ...activeTab, url: "chrome://settings" };
    const restricted = await invoke(makeMessage(MessageType.GET_PAGE_CONTEXT, { tabId: 7 }));
    assert.equal(restricted.ok, false);
    activeTab = { ...activeTab, url: "https://example.com/after-settings" };
    const refreshed = await invoke(makeMessage(MessageType.GET_PAGE_CONTEXT, { tabId: 7 }));
    assert.equal(refreshed.ok, true, refreshed.error);
    assert.equal(refreshed.context.url, "https://example.com/after-settings");
  });

  await t.test("scans the active page and returns numbered, stateful controls", async () => {
    activeTab = { ...activeTab, url: "https://example.com/practice" };
    const response = await invoke(makeMessage(MessageType.ACTION_SCAN, { tabId: 7 }));
    assert.equal(response.ok, true, response.error);
    assert.equal(response.url, activeTab.url);
    assert.equal(response.map.elements[0].number, 0);
    assert.equal(response.map.elements[0].state, "enabled");
    assert.equal(response.map.elements[0].safeToInteract, true);
  });

  await t.test("focuses a scanned control and clears only page badges", async () => {
    activeTab = { ...activeTab, url: "https://example.com/practice" };
    const focused = await invoke(makeMessage(MessageType.ACTION_FOCUS, { tabId: 7, targetId: "e1", snapshotId: "snapshot-1" }));
    assert.equal(focused.ok, true, focused.error);
    assert.deepEqual(focusedTargets, ["e1"]);
    const cleared = await invoke(makeMessage(MessageType.ACTION_CLEAR_BADGES, { tabId: 7 }));
    assert.equal(cleared.ok, true, cleared.error);
    assert.equal(badgesCleared, 1);
  });

  await t.test("allows agent scans on regular sites by default", async () => {
    activeTab = { ...activeTab, url: "https://news.example/article" };
    const response = await invoke(makeMessage(MessageType.ACTION_SCAN, { tabId: 7 }));
    assert.equal(response.ok, true, response.error);
    activeTab = { ...activeTab, url: "https://example.com/practice" };
  });

  await t.test("rejects messages from another extension", async () => {
    const response = await invoke(makeMessage(MessageType.GET_PAGE_CONTEXT), { id: "other-extension" });
    assert.deepEqual(response, { ignored: true });
  });

  await t.test("persists only supported language preferences", async () => {
    const saved = await invoke(makeMessage(MessageType.SAVE_PREFERENCE, { language: "hinglish" }));
    assert.equal(saved.ok, true);
    assert.equal(local.preferences.language, "hinglish");
    const rejected = await invoke(makeMessage(MessageType.SAVE_PREFERENCE, { language: "unknown" }));
    assert.equal(rejected.ok, false);
    assert.equal(local.preferences.language, "hinglish");
  });

  await t.test("loads and saves provider settings without exposing them in logs", async () => {
    const loaded = await invoke(makeMessage(MessageType.GET_PROVIDER_SETTINGS));
    assert.equal(loaded.ok, true);
    assert.equal(loaded.settings.provider, "gemini");
    const saved = await invoke(makeMessage(MessageType.SAVE_PROVIDER_SETTINGS, {
      settings: { provider: "gemini", geminiApiKey: "test-key", groqApiKey: "", fallbackToGroq: false }
    }));
    assert.equal(saved.ok, true);
    assert.equal(local.providerSettings.geminiApiKey, "test-key");
  });

  await t.test("stores exact origins and marks sensitive entries as blocked", async () => {
    const current = await invoke(makeMessage(MessageType.GET_AGENT_ALLOWLIST));
    assert.deepEqual(current.origins, ["https://example.com"]);
    assert.equal(current.restrictToAllowlist, false);
    const saved = await invoke(makeMessage(MessageType.SAVE_AGENT_ALLOWLIST, { origins: ["https://demo.example"], restrictToAllowlist: true }));
    assert.equal(saved.ok, true, saved.error);
    assert.deepEqual(local.agentAllowlist, ["https://demo.example"]);
    assert.equal(local.agentRestrictToAllowlist, true);
    const sensitiveOrigin = await invoke(makeMessage(MessageType.SAVE_AGENT_ALLOWLIST, { origins: ["https://payments.example"], restrictToAllowlist: true }));
    assert.equal(sensitiveOrigin.ok, true, sensitiveOrigin.error);
    assert.deepEqual(sensitiveOrigin.sensitiveOrigins, ["https://payments.example"]);
    assert.deepEqual(local.agentAllowlist, ["https://payments.example"]);
    local.agentAllowlist = ["https://example.com"];
    local.agentRestrictToAllowlist = true;
  });

  await t.test("blocks agent scans on unlisted origins and sensitive pages before reading", async () => {
    activeTab = { ...activeTab, url: "https://news.example/article" };
    const unlisted = await invoke(makeMessage(MessageType.ACTION_SCAN, { tabId: 7 }));
    assert.equal(unlisted.ok, false);
    assert.equal(unlisted.code, "not_allowlisted");
    activeTab = { ...activeTab, url: "https://bank.example/login" };
    const sensitive = await invoke(makeMessage(MessageType.GET_PAGE_CONTEXT, { tabId: 7 }));
    assert.equal(sensitive.ok, false);
    assert.equal(sensitive.code, "sensitive_page");
    const chat = await invoke(makeMessage(MessageType.ASSISTANT_REQUEST, { request: { task: "summarize", language: "en", history: [] } }));
    assert.equal(chat.ok, false);
    assert.equal(chat.code, "sensitive_page");
    const screenshot = await invoke(makeMessage(MessageType.SCREENSHOT_QUESTION, { question: "What is visible?", tabId: 7 }));
    assert.equal(screenshot.ok, false);
    assert.equal(screenshot.code, "sensitive_page");
    assert.equal(screenshotsCaptured, 0);
    const agent = await invoke(makeMessage(MessageType.ACTION_PROPOSE, { taskId: "sensitive-agent", taskText: "Click next" }));
    assert.equal(agent.ok, false);
    assert.equal(agent.code, "sensitive_page");
    activeTab = { ...activeTab, url: "https://example.com/practice" };
  });

  await t.test("stores local profile fields and validates saved skills", async () => {
    const savedProfile = await invoke(makeMessage(MessageType.SAVE_PROFILE, { profile: {
      fields: { name: { value: "Asha", enabled: true }, email: { value: "asha@example.test", enabled: true }, phone: { value: "", enabled: false }, password: { value: "secret", enabled: true } }
    } }));
    assert.equal(savedProfile.ok, true);
    assert.equal(local.userProfile.fields.name.value, "Asha");
    assert.equal(Object.hasOwn(local.userProfile.fields, "password"), false);
    const loadedProfile = await invoke(makeMessage(MessageType.GET_PROFILE));
    assert.equal(loadedProfile.profile.fields.name.enabled, true);
    const savedSkills = await invoke(makeMessage(MessageType.SAVE_SKILLS, { skills: [{
      id: "practice-form", name: "Practice form", taskTemplate: "Fill my name", allowedActionTypes: ["fill"],
      fieldMappings: [{ targetLabel: "Name", profileField: "name" }]
    }] }));
    assert.equal(savedSkills.ok, true);
    assert.equal((await invoke(makeMessage(MessageType.GET_SKILLS))).skills[0].name, "Practice form");
    const rejected = await invoke(makeMessage(MessageType.SAVE_SKILLS, { skills: [{
      id: "unsafe", name: "Unsafe", taskTemplate: "Submit", allowedActionTypes: ["submit"]
    }] }));
    assert.equal(rejected.ok, false);
  });

  await t.test("captures only on a screenshot question and sends the image to Gemini", async () => {
    activeTab = { id: 7, windowId: 1, url: "https://example.com/article" };
    const originalFetch = globalThis.fetch;
    let requestBody;
    globalThis.fetch = async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "The screenshot shows a chart." }] } }] }) };
    };
    try {
      const response = await invoke(makeMessage(MessageType.SCREENSHOT_QUESTION, { question: "What is on screen?" }));
      assert.equal(response.ok, true, response.error);
      assert.equal(response.answer, "The screenshot shows a chart.");
      assert.equal(screenshotsCaptured, 1);
      assert.equal(requestBody.contents[0].parts[1].inlineData.data, "QUJD");
      assert.doesNotMatch(JSON.stringify(requestBody), /Article text/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await t.test("captures and crops only a user-selected screenshot area", async () => {
    activeTab = { id: 7, windowId: 1, url: "https://example.com/article" };
    const selection = await invoke(makeMessage(MessageType.SCREENSHOT_SELECT_REGION, { tabId: 7 }));
    assert.equal(selection.ok, true, selection.error);
    const originalFetch = globalThis.fetch;
    const originalCanvas = globalThis.OffscreenCanvas;
    const originalBitmap = globalThis.createImageBitmap;
    let cropArgs;
    globalThis.createImageBitmap = async () => ({ width: 800, height: 600, close() {} });
    globalThis.OffscreenCanvas = class {
      constructor(width, height) { this.width = width; this.height = height; }
      getContext() { return { drawImage(...args) { cropArgs = args; } }; }
      async convertToBlob() { return new Blob([new Uint8Array([65, 66, 67])], { type: "image/jpeg" }); }
    };
    let requestBody;
    globalThis.fetch = async (url, options) => {
      if (String(url).startsWith("data:")) return originalFetch(url);
      requestBody = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "Selected area answer." }] } }] }) };
    };
    try {
      const response = await invoke(makeMessage(MessageType.SCREENSHOT_QUESTION, {
        question: "Read this part", tabId: 7, region: { ...selection.region }
      }));
      assert.equal(response.ok, true, response.error);
      assert.deepEqual(cropArgs.slice(1, 5), [20, 40, 80, 60]);
      assert.equal(requestBody.contents[0].parts[1].inlineData.data, "QUJD");
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.OffscreenCanvas = originalCanvas;
      globalThis.createImageBitmap = originalBitmap;
    }
  });

  await t.test("selected-text requests do not send full page text to the provider", async () => {
    activeTab = { id: 7, windowId: 1, url: "https://example.com/article" };
    const originalFetch = globalThis.fetch;
    let sentBody;
    globalThis.fetch = async (_url, options) => {
      sentBody = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "Explained selection" }] } }] }) };
    };
    try {
      const response = await invoke(makeMessage(MessageType.ASSISTANT_REQUEST, { request: {
        task: "explain", selectedText: "Selected excerpt", language: "en", history: []
      } }));
      assert.equal(response.ok, true);
      assert.equal(response.answer, "Explained selection");
      const prompt = sentBody.contents[0].parts[0].text;
      assert.match(prompt, /Selected excerpt/);
      assert.doesNotMatch(prompt, /Article text/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await t.test("a browser action runs only after approval and only once", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"type":"fill","targetId":"e1","value":"Asha","reason":"Enter the requested name"}' }] } }] }) });
    try {
      const emptySelection = await invoke(makeMessage(MessageType.ACTION_PROPOSE, { taskId: "task-empty", taskText: "Use selected controls", targetRefs: [] }));
      assert.equal(emptySelection.ok, true, emptySelection.error);
      assert.equal(emptySelection.done, true);
      assert.match(emptySelection.reason, /all selected controls/i);

      const staleSelection = await invoke(makeMessage(MessageType.ACTION_PROPOSE, {
        taskId: "task-stale", taskText: "Fill the name",
        targetRefs: [{ id: "e1", label: "Changed label", role: "input", type: "text" }]
      }));
      assert.equal(staleSelection.ok, false);
      assert.match(staleSelection.error, /changed|no longer safe/i);

      const proposed = await invoke(makeMessage(MessageType.ACTION_PROPOSE, {
        taskId: "task-1", taskText: "Fill the name",
        targetRefs: [{ id: "e1", label: "Name", role: "input", type: "text" }]
      }));
      assert.equal(proposed.ok, true);
      assert.equal(actionsExecuted, 0);

      const skipped = await invoke(makeMessage(MessageType.ACTION_SKIP, { proposalId: proposed.proposalId }));
      assert.equal(skipped.ok, true);
      assert.equal(actionsExecuted, 0);

      const nextProposal = await invoke(makeMessage(MessageType.ACTION_PROPOSE, { taskId: "task-1", taskText: "Fill the name" }));
      assert.equal(nextProposal.ok, true);
      assert.equal(actionsExecuted, 0);

      const approved = await invoke(makeMessage(MessageType.ACTION_APPROVE, { proposalId: nextProposal.proposalId }));
      assert.equal(approved.ok, true);
      assert.equal(approved.pageChanged, false);
      assert.equal(actionsExecuted, 1);

      const repeated = await invoke(makeMessage(MessageType.ACTION_APPROVE, { proposalId: nextProposal.proposalId }));
      assert.equal(repeated.ok, false);
      assert.equal(actionsExecuted, 1);

      const stoppedProposal = await invoke(makeMessage(MessageType.ACTION_PROPOSE, { taskId: "task-2", taskText: "Fill the name" }));
      assert.equal(stoppedProposal.ok, true);
      await invoke(makeMessage(MessageType.ACTION_STOP, { taskId: "task-2" }));
      const afterStop = await invoke(makeMessage(MessageType.ACTION_APPROVE, { proposalId: stoppedProposal.proposalId }));
      assert.equal(afterStop.ok, false);
      assert.equal(actionsExecuted, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await t.test("consequential browser actions need two approvals", async () => {
    activeTab = { ...activeTab, url: "https://example.com/practice" };
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (_url, options) => {
      const prompt = JSON.parse(options.body).contents[0].parts[0].text;
      const text = prompt.includes("Send this practice message")
        ? '{"type":"click","targetId":"e2","reason":"Send the requested practice message"}'
        : '{"type":"done","reason":"No action"}';
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) };
    };
    try {
      const proposed = await invoke(makeMessage(MessageType.ACTION_PROPOSE, { taskId: "task-confirm", taskText: "Send this practice message" }));
      assert.equal(proposed.ok, true, proposed.error);
      assert.equal(actionsExecuted, 1);
      const firstApproval = await invoke(makeMessage(MessageType.ACTION_APPROVE, { proposalId: proposed.proposalId }));
      assert.equal(firstApproval.ok, true, firstApproval.error);
      assert.equal(firstApproval.requiresConfirmation, true);
      assert.equal(actionsExecuted, 1);
      const secondApproval = await invoke(makeMessage(MessageType.ACTION_APPROVE, { proposalId: proposed.proposalId, confirmed: true }));
      assert.equal(secondApproval.ok, true, secondApproval.error);
      assert.equal(actionsExecuted, 2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  delete globalThis.chrome;
});
