export const MESSAGE_VERSION = 1;

export const MessageType = Object.freeze({
  GET_PAGE_CONTEXT: "GET_PAGE_CONTEXT",
  GET_PENDING_SELECTION: "GET_PENDING_SELECTION",
  SAVE_PREFERENCE: "SAVE_PREFERENCE",
  GET_PROVIDER_SETTINGS: "GET_PROVIDER_SETTINGS",
  SAVE_PROVIDER_SETTINGS: "SAVE_PROVIDER_SETTINGS",
  GET_AGENT_ALLOWLIST: "GET_AGENT_ALLOWLIST",
  SAVE_AGENT_ALLOWLIST: "SAVE_AGENT_ALLOWLIST",
  CHECK_AGENT_ACCESS: "CHECK_AGENT_ACCESS",
  ASSISTANT_REQUEST: "ASSISTANT_REQUEST",
  ACTION_MAP: "ACTION_MAP",
  ACTION_SCAN: "ACTION_SCAN",
  ACTION_CLEAR_BADGES: "ACTION_CLEAR_BADGES",
  ACTION_FOCUS: "ACTION_FOCUS",
  ACTION_EXECUTE: "ACTION_EXECUTE",
  ACTION_PROPOSE: "ACTION_PROPOSE",
  ACTION_APPROVE: "ACTION_APPROVE",
  ACTION_SKIP: "ACTION_SKIP",
  ACTION_STOP: "ACTION_STOP",
  GET_ACTION_LOG: "GET_ACTION_LOG",
  SCREENSHOT_QUESTION: "SCREENSHOT_QUESTION",
  SCREENSHOT_SELECT_REGION: "SCREENSHOT_SELECT_REGION",
  SCREENSHOT_VIEWPORT: "SCREENSHOT_VIEWPORT",
  GET_PROFILE: "GET_PROFILE",
  SAVE_PROFILE: "SAVE_PROFILE",
  GET_SKILLS: "GET_SKILLS",
  SAVE_SKILLS: "SAVE_SKILLS",
  PAGE_EXTRACT: "PAGE_EXTRACT"
});

export function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function makeMessage(type, payload = {}) {
  if (typeof type !== "string" || !isRecord(payload)) {
    throw new TypeError("Messages require a string type and an object payload.");
  }
  return { version: MESSAGE_VERSION, type, payload };
}

export function isMessage(message, type) {
  return Boolean(isRecord(message) && message.version === MESSAGE_VERSION &&
    message.type === type && typeof message.type === "string" && isRecord(message.payload));
}
