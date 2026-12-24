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

export function isSensitivePageUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return true;
  }
  const locationText = `${url.hostname}${url.pathname}`.toLowerCase();
  return /(bank|banking|paypal|health|medical|patient|hospital|pharmacy|insurance|identity|passport|tax|signin|sign-in|login|oauth|authorize)/i.test(locationText);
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
