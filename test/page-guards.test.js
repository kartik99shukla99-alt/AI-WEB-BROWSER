import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanText,
  hasSensitiveFormFields,
  isSensitivePageUrl,
  isSupportedPageUrl
} from "../src/shared/page-guards.js";

test("cleanText collapses whitespace, trims, and applies its limit", () => {
  assert.equal(cleanText("  line  one\n\tline two ", 30), "line one line two");
  assert.equal(cleanText("abcdef", 3), "abc");
  assert.equal(cleanText("text", -1), "");
});

test("only regular HTTP and HTTPS pages are supported", () => {
  assert.equal(isSupportedPageUrl("https://example.com/article"), true);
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

test("protected form fields are detected from type and metadata", () => {
  assert.equal(hasSensitiveFormFields([{ type: "password" }]), true);
  assert.equal(hasSensitiveFormFields([{ type: "text", autocomplete: "cc-number" }]), true);
  assert.equal(hasSensitiveFormFields([{ type: "text", ariaLabel: "One-time code" }]), true);
  assert.equal(hasSensitiveFormFields([{ type: "text", name: "city", placeholder: "City" }]), false);
  assert.equal(hasSensitiveFormFields(null), false);
});
