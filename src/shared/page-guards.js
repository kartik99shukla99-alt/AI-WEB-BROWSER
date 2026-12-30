export function cleanText(value, maxLength) {
  if (!Number.isSafeInteger(maxLength) || maxLength < 0) return "";
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export function isSupportedPageUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return !(host === "chromewebstore.google.com" ||
      (host === "chrome.google.com" && url.pathname.toLowerCase().startsWith("/webstore")));
  } catch {
    return false;
  }
}

export function classifyPageUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return { allowed: false, code: "unsupported_page", reason: "unsupported_page: This page URL is invalid." };
  }
  if (!isSupportedPageUrl(url.href)) {
    return { allowed: false, code: "unsupported_page", reason: "unsupported_page: Chrome does not allow Sahayak to read this page. Try a regular website." };
  }
  if (isSensitivePageUrl(url.href)) {
    return { allowed: false, code: "sensitive_page", reason: "sensitive_page: Sahayak is paused on this page because its URL may contain sensitive banking, payment, health, identity, or sign-in information." };
  }
  return { allowed: true, code: "supported_page", origin: url.origin };
}

export function normalizeAgentOrigin(value) {
  let url;
  try {
    url = new URL(String(value || "").trim());
  } catch {
    throw new Error("Enter a valid HTTP or HTTPS origin, such as https://example.com.");
  }
  if (!(["http:", "https:"].includes(url.protocol)) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Add only an origin with no path, query, or credentials, such as https://example.com.");
  }
  return url.origin;
}

export function normalizeAgentAllowlist(value) {
  if (!Array.isArray(value)) return [];
  const result = [];
  for (const item of value.slice(0, 100)) {
    try {
      const origin = normalizeAgentOrigin(item);
      if (!result.includes(origin)) result.push(origin);
    } catch {
      // Invalid stored entries fail closed and are omitted from the normalized list.
    }
  }
  return result.slice(0, 40);
}

export function classifyAgentUrl(value, allowlist = [], restrictToAllowlist = false) {
  const page = classifyPageUrl(value);
  if (!page.allowed) return page;
  let url;
  try { url = new URL(value); } catch { return { allowed: false, code: "unsupported_page", reason: "unsupported_page: This page URL is invalid." }; }
  const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
  if (url.protocol === "http:" && localHosts.has(url.hostname.toLowerCase())) {
    return { allowed: true, code: "allowed_origin", origin: url.origin };
  }
  if (!restrictToAllowlist) return { allowed: true, code: "allowed_origin", origin: url.origin };
  const normalized = normalizeAgentAllowlist(allowlist);
  if (normalized.includes(url.origin)) return { allowed: true, code: "allowed_origin", origin: url.origin };
  return { allowed: false, code: "not_allowlisted", origin: url.origin, reason: `not_allowlisted: Browser actions are blocked on ${url.origin}. Add this exact origin in Settings > Agent allowlist to enable them.` };
}

export function isSensitivePageUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return true;
  }
  const tokens = `${url.hostname}/${url.pathname}`.toLowerCase().split(/[./_-]+/).filter(Boolean);
  const sensitiveTokens = new Set([
    "bank", "banking", "paypal", "payment", "payments", "pay", "stripe", "square", "venmo", "cashapp", "wallet", "checkout",
    "health", "medical", "patient", "hospital", "pharmacy", "insurance", "identity", "passport", "tax", "signin", "sign", "login", "oauth", "authorize", "account", "accounts", "auth", "authentication", "secure"
  ]);
  return tokens.some((token) => sensitiveTokens.has(token));
}

export function hasSensitiveFormFields(fields) {
  return Array.from(fields || []).some((field) => {
    const metadata = [field?.type, field?.name, field?.id, field?.autocomplete, field?.ariaLabel, field?.placeholder]
      .map((value) => String(value ?? "").toLowerCase())
      .join(" ");
    return String(field?.type || "").toLowerCase() === "password" ||
      /(cc-|card|cvc|cvv|security.?code|one.?time.?code|otp|token|password|passcode|social.?security)/i.test(metadata);
  });
}
