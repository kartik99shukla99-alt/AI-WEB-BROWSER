import { Readability } from "@mozilla/readability";
import { isMessage, MessageType } from "../shared/messages.js";
import { cleanText, hasSensitiveFormFields, isSensitivePageUrl } from "../shared/page-guards.js";

const MAX_TEXT_LENGTH = 60_000;
const MAX_SELECTION_LENGTH = 12_000;
let latestActionSnapshot = null;

const BLOCKED_ACTION_LABEL = /submit|purchase|pay|checkout|delete|remove|erase|publish|post|send|confirm|accept|agree|consent|terms|privacy|password|sign.?out|log.?out|account|security|unsubscribe/i;

function isSensitiveContext() {
  if (isSensitivePageUrl(location.href)) return true;
  const fields = Array.from(document.querySelectorAll("input, textarea"), (field) => ({
    type: field.type,
    name: field.name,
    id: field.id,
    autocomplete: field.autocomplete,
    ariaLabel: field.getAttribute("aria-label"),
    placeholder: field.placeholder
  }));
  return hasSensitiveFormFields(fields);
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
  return cleanText([
    element.getAttribute("aria-label"), referencedLabel, associatedLabel,
    isSelect ? "" : element.innerText, isSelect ? "" : element.textContent, element.title,
    element.placeholder, element.name
  ].filter(Boolean).join(" "), 180);
}

function isVisible(element) {
  if (!element.isConnected || element.hidden || element.getAttribute("aria-hidden") === "true") return false;
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  const intersectsViewport = rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth;
  return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) !== 0 &&
    rect.width > 0 && rect.height > 0 && intersectsViewport;
}

function getControlActions(element, label) {
  const tag = element.tagName.toLowerCase();
  const type = String(element.type || "").toLowerCase();
  if (element.disabled || element.readOnly || element.getAttribute("aria-disabled") === "true" || !label || BLOCKED_ACTION_LABEL.test(label)) return [];
  if (tag === "a") return [];
  if (tag === "button" || (tag === "input" && type === "button")) {
    if (type !== "button" || element.form) return [];
    return ["click"];
  }
  if (tag === "select") return Array.from(element.options).some((option) => !option.disabled && option.textContent.trim()) ? ["select"] : [];
  if (type === "checkbox") return element.checked ? [] : ["check"];
  if (tag === "textarea" || (tag === "input" && ["text", "email", "tel", "url", "search"].includes(type))) return ["fill"];
  return [];
}

function createActionMap() {
  if (isSensitiveContext()) throw new Error("Browser actions are unavailable on pages that may contain sensitive information.");
  const candidates = Array.from(document.querySelectorAll("button, a, input, textarea, select, [role='button'], [role='checkbox']"));
  const elements = new Map();
  const items = [];
  for (const element of candidates) {
    if (!isVisible(element) || element.disabled || element.readOnly || element.getAttribute("aria-disabled") === "true") continue;
    const label = elementLabel(element);
    if (!label) continue;
    const tag = element.tagName.toLowerCase();
    const type = String(element.type || "").toLowerCase();
    if (tag === "input" && hasSensitiveFormFields([{
      type, name: element.name, id: element.id, autocomplete: element.autocomplete,
      ariaLabel: element.getAttribute("aria-label"), placeholder: element.placeholder
    }])) continue;
    const targetId = `e${items.length + 1}`;
    const allowedActions = getControlActions(element, label);
    const item = {
      id: targetId,
      role: tag === "a" ? "link" : element.getAttribute("role") || (tag === "button" || type === "button" ? "button" : tag),
      label,
      type,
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
  return { snapshotId, url: location.href, elements: items };
}

function dispatchFormEvents(element) {
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

function executeApprovedAction(payload) {
  const snapshot = latestActionSnapshot;
  if (!snapshot || snapshot.snapshotId !== payload.snapshotId || snapshot.url !== location.href) {
    throw new Error("The page or element map changed. Request a new action proposal.");
  }
  const target = snapshot.elements.get(payload.targetId);
  const element = target?.element;
  if (!element || !isVisible(element) || element.disabled || element.readOnly) throw new Error("The proposed control is no longer available.");
  const label = elementLabel(element);
  const actions = getControlActions(element, label);
  if (label !== target.label || !target.allowedActions.includes(payload.type)) throw new Error("The control changed after it was mapped. Request a new proposal.");
  if (BLOCKED_ACTION_LABEL.test(label) || !actions.includes(payload.type)) throw new Error("This control is blocked by Sahayak's safety rules.");

  if (payload.type === "click") {
    if (element.tagName.toLowerCase() !== "button" || element.type !== "button" || element.form) throw new Error("Only safe standalone buttons can be clicked.");
    element.click();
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
  } else {
    throw new Error("Unsupported browser action.");
  }
  return { ok: true, label, actionType: payload.type };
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
    if (isMessage(message, MessageType.ACTION_EXECUTE)) {
      try {
        sendResponse({ ok: true, result: executeApprovedAction(message.payload) });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "The approved action could not be performed." });
      }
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
