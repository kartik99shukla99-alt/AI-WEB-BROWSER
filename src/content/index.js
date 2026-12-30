import { Readability } from "@mozilla/readability";
import { isMessage, MessageType } from "../shared/messages.js";
import { cleanText, hasSensitiveFormFields, isSensitivePageUrl } from "../shared/page-guards.js";

const MAX_TEXT_LENGTH = 60_000;
const MAX_SELECTION_LENGTH = 12_000;
let latestActionSnapshot = null;
let actionBadgeHost = null;
let actionBadgeRoot = null;
let actionBadgeObserver = null;
let actionBadgeHandlers = null;

const BLOCKED_ACTION_LABEL = /purchase|checkout|delete|remove|erase|publish|post|confirm|accept|agree|consent|terms|privacy|password|sign.?out|log.?out|account|security|unsubscribe/i;
const EXTRA_CONFIRMATION_LABEL = /submit|pay|send/i;

function isSensitiveContext() {
  return isSensitivePageUrl(location.href);
}

function isSensitiveControl(element) {
  return hasSensitiveFormFields([{
    type: element.type,
    name: element.name,
    id: element.id,
    autocomplete: element.autocomplete,
    ariaLabel: element.getAttribute("aria-label"),
    placeholder: element.placeholder
  }]);
}

function extractPage() {
  if (isSensitiveContext()) throw new Error("Sahayak is paused on pages that may contain banking, health, identity, sign-in, or protected information.");
  const clone = document.cloneNode(true);
  let readable = null;
  try {
    readable = new Readability(clone, { charThreshold: 200 }).parse();
  } catch {
    // Some unusual documents cannot be parsed by Readability; use the bounded DOM fallback.
  }
  let text = cleanText(readable?.textContent, MAX_TEXT_LENGTH);

  if (!text) {
    const root = document.querySelector("main, article, [role='main']") || document.body;
    text = cleanText(root?.innerText || root?.textContent, MAX_TEXT_LENGTH);
  }

  const selection = cleanText(window.getSelection()?.toString(), MAX_SELECTION_LENGTH);
  return {
    title: cleanText(readable?.title || document.title, 500),
    url: location.href,
    text,
    selection,
    extraction: readable?.textContent ? "readability" : text ? "page-text-fallback" : "empty",
    truncated: text.length >= MAX_TEXT_LENGTH
  };
}

function elementLabel(element) {
  const isSelect = element.tagName.toLowerCase() === "select";
  const labelledBy = element.getAttribute("aria-labelledby");
  const referencedLabel = labelledBy
    ? labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.innerText || "").join(" ")
    : "";
  const associatedLabel = element.labels ? Array.from(element.labels).map((label) => label.innerText || label.textContent || "").join(" ") : "";
  const labels = [
    element.getAttribute("aria-label"), referencedLabel, associatedLabel,
    isSelect ? "" : element.innerText, isSelect ? "" : element.textContent, element.title,
    element.placeholder, element.name
  ].map((value) => cleanText(value, 180)).filter(Boolean);
  return cleanText([...new Set(labels)].join(" "), 180);
}

function isVisible(element) {
  if (!element.isConnected || element.hidden || element.getAttribute("aria-hidden") === "true") return false;
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  const intersectsViewport = rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth;
  return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) !== 0 &&
    rect.width > 0 && rect.height > 0 && intersectsViewport;
}

function isUnobscured(element) {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const x = Math.min(innerWidth - 1, Math.max(0, rect.left + rect.width / 2));
  const y = Math.min(innerHeight - 1, Math.max(0, rect.top + rect.height / 2));
  const topmost = document.elementsFromPoint(x, y)[0];
  return Boolean(topmost && (topmost === element || element.contains(topmost)));
}

function getControlActions(element, label) {
  const tag = element.tagName.toLowerCase();
  const type = String(element.type || "").toLowerCase();
  if (element.disabled || element.readOnly || element.getAttribute("aria-disabled") === "true" || !label ||
      isSensitiveControl(element) || BLOCKED_ACTION_LABEL.test(label)) return [];
  if (tag === "a") {
    try {
      const targetUrl = new URL(element.href, location.href);
      return targetUrl.origin === location.origin && ["http:", "https:"].includes(targetUrl.protocol) &&
        (!element.target || element.target === "_self") && !isSensitivePageUrl(targetUrl.href) && isUnobscured(element) ? ["click"] : [];
    } catch { return []; }
  }
  if ((tag === "button" && ["button", "submit"].includes(type)) || (tag === "input" && ["button", "submit"].includes(type))) {
    if (!isUnobscured(element)) return [];
    return ["click"];
  }
  if (tag === "select") return Array.from(element.options).some((option) => !option.disabled && option.textContent.trim()) ? ["select"] : [];
  if (type === "checkbox") return element.checked ? ["uncheck"] : ["check"];
  if (tag === "textarea" || (tag === "input" && ["text", "email", "tel", "url", "search"].includes(type))) return ["fill"];
  return [];
}

function createActionMap() {
  if (isSensitiveContext()) throw new Error("Browser actions are unavailable on pages that may contain sensitive information.");
  const candidates = Array.from(document.querySelectorAll("button, a, input, textarea, select, [role='button'], [role='checkbox']"));
  const elements = new Map();
  const items = [];
  for (const element of candidates) {
    if (!isVisible(element)) continue;
    const label = elementLabel(element);
    if (!label) continue;
    const tag = element.tagName.toLowerCase();
    const type = String(element.type || "").toLowerCase();
    const protectedField = isSensitiveControl(element);
    const confirmationKind = type === "submit" ? "submit" : EXTRA_CONFIRMATION_LABEL.exec(label)?.[0]?.toLowerCase() || "";
    const targetId = `e${items.length + 1}`;
    const allowedActions = getControlActions(element, label);
    const item = {
      id: targetId,
      role: tag === "a" ? "link" : element.getAttribute("role") || (tag === "button" || ["button", "submit"].includes(type) ? "button" : tag),
      label,
      type,
      number: items.length,
      state: type === "checkbox" ? (element.checked ? "checked" : "unchecked")
        : element.disabled || element.getAttribute("aria-disabled") === "true" ? "disabled"
          : element.readOnly ? "read-only" : "enabled",
      safeToInteract: allowedActions.length > 0,
      safetyNote: protectedField ? "Protected field; never available to the agent"
        : allowedActions.length && confirmationKind ? "Requires approval and a second confirmation"
          : allowedActions.length ? "Allowed after approval" : "Informational only or blocked by safety rules",
      requiresConfirmation: Boolean(allowedActions.length && confirmationKind),
      confirmationKind,
      protectedField,
      allowedActions
    };
    if (tag === "input" && type === "checkbox") item.checked = Boolean(element.checked);
    if (tag === "select") item.options = Array.from(element.options).filter((option) => !option.disabled).slice(0, 30).map((option) => cleanText(option.textContent, 100));
    elements.set(targetId, { element, label, allowedActions });
    items.push(item);
    if (items.length >= 60) break;
  }
  const snapshotId = crypto.randomUUID();
  latestActionSnapshot = { snapshotId, url: location.href, elements };
  renderActionBadges();
  return { snapshotId, url: location.href, elements: items };
}

function clearActionBadges() {
  actionBadgeObserver?.disconnect();
  actionBadgeObserver = null;
  if (actionBadgeHandlers) {
    window.removeEventListener("scroll", actionBadgeHandlers.update, true);
    window.removeEventListener("resize", actionBadgeHandlers.update, true);
  }
  actionBadgeHandlers = null;
  actionBadgeHost?.remove();
  actionBadgeHost = null;
  actionBadgeRoot = null;
}

function renderActionBadges() {
  clearActionBadges();
  if (!latestActionSnapshot || latestActionSnapshot.url !== location.href) return;
  actionBadgeHost = document.createElement("div");
  actionBadgeHost.dataset.sahayakOverlay = "action-badges";
  actionBadgeHost.setAttribute("aria-hidden", "true");
  actionBadgeHost.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483646;pointer-events:none;";
  const shadow = actionBadgeHost.attachShadow({ mode: "closed" });
  actionBadgeRoot = shadow;
  const badgeById = new Map();
  for (const [id, { element }] of latestActionSnapshot.elements) {
    const badge = document.createElement("span");
    badge.textContent = String(Number(id.slice(1)) - 1);
    badge.style.cssText = "all:initial;position:absolute;display:grid;place-items:center;min-width:22px;height:22px;padding:0 5px;border:2px solid white;border-radius:999px;background:#1769d2;color:white;font:700 12px/1 system-ui,sans-serif;box-shadow:0 2px 7px #0006;box-sizing:border-box;";
    shadow.append(badge);
    badgeById.set(id, badge);
  }
  document.documentElement.append(actionBadgeHost);
  const update = () => {
    if (!actionBadgeHost?.isConnected) { clearActionBadges(); return; }
    for (const [id, badge] of badgeById) {
      const target = latestActionSnapshot?.elements.get(id)?.element;
      const rect = target?.isConnected ? target.getBoundingClientRect() : null;
      badge.hidden = !rect || rect.width <= 0 || rect.height <= 0 || rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth;
      if (rect && !badge.hidden) {
        badge.style.left = `${Math.max(0, rect.left - 8)}px`;
        badge.style.top = `${Math.max(0, rect.top - 9)}px`;
      }
    }
  };
  actionBadgeHandlers = { update };
  window.addEventListener("scroll", update, true);
  window.addEventListener("resize", update, true);
  actionBadgeObserver = new MutationObserver(() => requestAnimationFrame(update));
  actionBadgeObserver.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "hidden", "disabled"] });
  update();
}

function focusActionTarget(targetId, snapshotId) {
  const snapshot = latestActionSnapshot;
  if (!snapshot || snapshot.snapshotId !== snapshotId || snapshot.url !== location.href) throw new Error("The page scan is out of date. Scan the page again.");
  const target = snapshot.elements.get(targetId)?.element;
  if (!target?.isConnected || !isVisible(target)) throw new Error("That control is no longer visible. Scan the page again.");
  target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  const badge = actionBadgeRoot?.querySelectorAll("span")[Number(targetId.slice(1)) - 1];
  if (badge) {
    badge.style.background = "#d84f93";
    setTimeout(() => { if (badge.isConnected) badge.style.background = "#1769d2"; }, 1200);
  }
  return { ok: true };
}

function dispatchFormEvents(element) {
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

function executeApprovedAction(payload) {
  if (isSensitiveContext()) throw new Error("sensitive_page: Browser actions are blocked on this sensitive page.");
  const snapshot = latestActionSnapshot;
  if (!snapshot || snapshot.snapshotId !== payload.snapshotId || snapshot.url !== location.href) {
    throw new Error("The page or element map changed. Request a new action proposal.");
  }
  const target = snapshot.elements.get(payload.targetId);
  const element = target?.element;
  if (!element || !isVisible(element) || element.disabled || element.readOnly) throw new Error("The proposed control is no longer available.");
  if (isSensitiveControl(element)) throw new Error("This protected field cannot be used by the agent.");
  const label = elementLabel(element);
  const actions = getControlActions(element, label);
  if (label !== target.label || !target.allowedActions.includes(payload.type)) throw new Error("The control changed after it was mapped. Request a new proposal.");
  if (BLOCKED_ACTION_LABEL.test(label) || !actions.includes(payload.type)) throw new Error("This control is blocked by Sahayak's safety rules.");

  if (payload.type === "click") {
    if (element.tagName.toLowerCase() === "a") {
      const targetUrl = new URL(element.href, location.href);
      if (targetUrl.origin !== location.origin || !["http:", "https:"].includes(targetUrl.protocol) ||
          (element.target && element.target !== "_self") || isSensitivePageUrl(targetUrl.href)) throw new Error("Only safe same-site links can be opened by an approved action.");
      element.click();
    } else if ((element.tagName.toLowerCase() === "button" || element.tagName.toLowerCase() === "input") && element.type === "button") element.click();
    else throw new Error("Only safe buttons and same-site links can be clicked.");
  } else if (payload.type === "fill") {
    if (typeof payload.value !== "string" || !payload.value.trim() || payload.value.length > 1_000) throw new Error("The proposed field value is empty or too long.");
    const prototype = element.tagName.toLowerCase() === "textarea" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value").set.call(element, payload.value);
    dispatchFormEvents(element);
  } else if (payload.type === "select") {
    const matching = Array.from(element.options).filter((option) => !option.disabled && option.textContent.trim() === payload.value);
    if (matching.length !== 1) throw new Error("The proposed dropdown option is missing or ambiguous.");
    element.value = matching[0].value;
    dispatchFormEvents(element);
  } else if (payload.type === "check") {
    if (element.type !== "checkbox" || element.checked) throw new Error("The checkbox is already checked or unsupported.");
    element.checked = true;
    dispatchFormEvents(element);
  } else if (payload.type === "uncheck") {
    if (element.type !== "checkbox" || !element.checked) throw new Error("The checkbox is already unchecked or unsupported.");
    element.checked = false;
    dispatchFormEvents(element);
  } else {
    throw new Error("Unsupported browser action.");
  }
  return { ok: true, label, actionType: payload.type };
}

function selectScreenshotRegion() {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    host.setAttribute("aria-label", "Select screenshot area");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;";
    const shadow = host.attachShadow({ mode: "closed" });
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:absolute;inset:0;background:rgba(10,18,28,.28);cursor:crosshair;touch-action:none;font:14px system-ui;color:#fff;";
    const help = document.createElement("div");
    help.textContent = "Drag to select an area · Esc to cancel";
    help.style.cssText = "position:absolute;left:50%;top:16px;transform:translateX(-50%);padding:10px 14px;border-radius:10px;background:#172033;box-shadow:0 2px 12px #0005;pointer-events:none;white-space:nowrap;";
    const box = document.createElement("div");
    box.style.cssText = "position:absolute;display:none;border:2px solid #39a5ff;background:#39a5ff22;box-sizing:border-box;pointer-events:none;";
    const cancel = document.createElement("button");
    cancel.type = "button"; cancel.textContent = "Cancel";
    cancel.style.cssText = "position:absolute;right:16px;top:16px;padding:9px 13px;border:0;border-radius:8px;background:#fff;color:#18202d;cursor:pointer;";
    overlay.append(help, box, cancel); shadow.append(overlay); document.documentElement.append(host);
    let start = null;
    let finished = false;
    const cleanup = (result) => {
      if (finished) return;
      finished = true;
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("keydown", keydown, true);
      host.remove(); resolve(result);
    };
    const move = (event) => {
      if (!start) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const x = Math.max(0, Math.min(start.x, event.clientX));
      const y = Math.max(0, Math.min(start.y, event.clientY));
      box.style.display = "block"; box.style.left = `${x}px`; box.style.top = `${y}px`;
      box.style.width = `${Math.abs(event.clientX - start.x)}px`; box.style.height = `${Math.abs(event.clientY - start.y)}px`;
    };
    const up = (event) => {
      if (!start) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const x = Math.max(0, Math.min(start.x, event.clientX));
      const y = Math.max(0, Math.min(start.y, event.clientY));
      const width = Math.abs(event.clientX - start.x);
      const height = Math.abs(event.clientY - start.y);
      if (width < 12 || height < 12) { cleanup({ ok: false, cancelled: true, error: "Select a larger screenshot area." }); return; }
      cleanup({ ok: true, region: { x, y, width, height, viewportWidth: document.documentElement.clientWidth, viewportHeight: document.documentElement.clientHeight, url: location.href } });
    };
    const keydown = (event) => { if (event.key === "Escape") cleanup({ ok: false, cancelled: true, error: "Screenshot area selection was cancelled." }); };
    overlay.addEventListener("pointerdown", (event) => {
      if (event.target === cancel) return;
      event.preventDefault(); event.stopImmediatePropagation();
      start = { x: event.clientX, y: event.clientY };
    }, true);
    cancel.addEventListener("click", () => cleanup({ ok: false, cancelled: true, error: "Screenshot area selection was cancelled." }));
    window.addEventListener("pointermove", move, true); window.addEventListener("pointerup", up, true); window.addEventListener("keydown", keydown, true);
  });
}

if (!globalThis.__sahayakContentScriptInstalled) {
  globalThis.__sahayakContentScriptInstalled = true;
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (isMessage(message, MessageType.ACTION_MAP)) {
      try {
        sendResponse({ ok: true, map: createActionMap() });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "Interactive controls could not be mapped." });
      }
      return false;
    }
    if (isMessage(message, MessageType.ACTION_CLEAR_BADGES)) {
      clearActionBadges();
      sendResponse({ ok: true });
      return false;
    }
    if (isMessage(message, MessageType.ACTION_FOCUS)) {
      try { sendResponse({ ok: true, result: focusActionTarget(message.payload.targetId, message.payload.snapshotId) }); }
      catch (error) { sendResponse({ ok: false, error: error?.message || "Could not locate that control." }); }
      return false;
    }
    if (isMessage(message, MessageType.ACTION_EXECUTE)) {
      try {
        sendResponse({ ok: true, result: executeApprovedAction(message.payload) });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "The approved action could not be performed." });
      }
      return false;
    }
    if (isMessage(message, MessageType.SCREENSHOT_SELECT_REGION)) {
      selectScreenshotRegion().then(sendResponse).catch(() => sendResponse({ ok: false, error: "Screenshot area selection failed." }));
      return true;
    }
    if (isMessage(message, MessageType.SCREENSHOT_VIEWPORT)) {
      sendResponse({ ok: true, url: location.href, viewportWidth: document.documentElement.clientWidth, viewportHeight: document.documentElement.clientHeight });
      return false;
    }
    if (!isMessage(message, MessageType.PAGE_EXTRACT)) return false;
    try {
      sendResponse({ ok: true, context: extractPage() });
    } catch (error) {
      sendResponse({ ok: false, error: error?.message || "Page content could not be read." });
    }
    return false;
  });
}
