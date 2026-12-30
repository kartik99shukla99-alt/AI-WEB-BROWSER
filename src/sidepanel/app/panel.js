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
