import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanText,
  classifyAgentUrl,
  classifyPageUrl,
  hasSensitiveFormFields,
  isSensitivePageUrl,
  normalizeAgentOrigin,
  normalizeAgentAllowlist,
  isSupportedPageUrl
} from "../src/shared/page-guards.js";

test("cleanText collapses whitespace, trims, and applies its limit", () => {
  assert.equal(cleanText("  line  one\n\tline two ", 30), "line one line two");
  assert.equal(cleanText("abcdef", 3), "abc");
  assert.equal(cleanText("text", -1), "");
});

test("only regular HTTP and HTTPS pages are supported", () => {
  assert.equal(isSupportedPageUrl("https://example.com/article"), true);
  assert.equal(classifyPageUrl("https://www.thehindu.com/news/world/story").allowed, true);
  assert.equal(classifyPageUrl("https://www.university.edu/courses/ai").allowed, true);
  assert.equal(classifyPageUrl("https://learn.example.org/lesson/intro").allowed, true);
  assert.equal(isSupportedPageUrl("http://localhost:5173"), true);
  assert.equal(isSupportedPageUrl("chrome://settings"), false);
  assert.equal(isSupportedPageUrl("file:///C:/private.txt"), false);
  assert.equal(isSupportedPageUrl("not a URL"), false);
});

test("Chrome Web Store pages are excluded", () => {
  assert.equal(isSupportedPageUrl("https://chrome.google.com/webstore/detail/example"), false);
  assert.equal(isSupportedPageUrl("https://chromewebstore.google.com/detail/example"), false);
});

test("sensitive page URLs are blocked and malformed URLs fail closed", () => {
  assert.equal(isSensitivePageUrl("https://bank.example/login"), true);
  assert.equal(isSensitivePageUrl("https://example.com/oauth/authorize"), true);
  assert.equal(isSensitivePageUrl("https://example.com/articles/science"), false);
  assert.equal(isSensitivePageUrl("invalid"), true);
});

test("browser actions are open on safe pages by default and can be restricted to exact origins", () => {
  assert.equal(classifyAgentUrl("http://127.0.0.1:4173/safety.html").code, "allowed_origin");
  assert.equal(classifyAgentUrl("http://localhost:5173/apply").allowed, true);
  assert.equal(classifyAgentUrl("https://news.example/article").allowed, true);
  assert.equal(classifyAgentUrl("https://news.example/article", [], true).code, "not_allowlisted");
  assert.equal(classifyAgentUrl("https://news.example/article", ["https://news.example"], true).allowed, true);
  assert.equal(classifyAgentUrl("https://news.example:8443/article", ["https://news.example"], true).code, "not_allowlisted");
  const sensitive = classifyAgentUrl("https://bank.example/login", ["https://bank.example"], true);
  assert.equal(sensitive.code, "sensitive_page");
  assert.equal(classifyPageUrl("https://health.example/article").code, "sensitive_page");
});

test("agent allowlist accepts origins only and rejects sensitive hosts", () => {
  assert.equal(normalizeAgentOrigin(" HTTPS://Example.com "), "https://example.com");
  assert.deepEqual(normalizeAgentAllowlist(["https://example.com", "https://example.com", "bad"]), ["https://example.com"]);
  assert.throws(() => normalizeAgentOrigin("https://example.com/path"), /origin with no path/i);
  assert.throws(() => normalizeAgentOrigin("https://user@example.com"), /origin with no path/i);
  assert.equal(normalizeAgentOrigin("https://payments.example"), "https://payments.example");
});

test("protected form fields are detected from type and metadata", () => {
  assert.equal(hasSensitiveFormFields([{ type: "password" }]), true);
  assert.equal(hasSensitiveFormFields([{ type: "text", autocomplete: "cc-number" }]), true);
  assert.equal(hasSensitiveFormFields([{ type: "text", ariaLabel: "One-time code" }]), true);
  assert.equal(hasSensitiveFormFields([{ type: "text", name: "city", placeholder: "City" }]), false);
  assert.equal(hasSensitiveFormFields(null), false);
});
