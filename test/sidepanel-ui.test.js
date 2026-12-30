import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const html = await readFile(new URL("../src/sidepanel/index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../src/sidepanel/styles.css", import.meta.url), "utf8");
const app = await readFile(new URL("../src/sidepanel/app.js", import.meta.url), "utf8");
const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");

test("account view exposes sign-in, sync choice, pause, and delete controls", () => {
  assert.match(html, /data-nav="account"/);
  assert.match(html, /id="account-view"[^>]*hidden/);
  assert.match(html, /id="account-sign-in"[^>]*disabled/);
  for (const id of ["account-status", "account-sync-enable", "account-sync-now", "account-sync-disable", "account-upload-local", "account-download-cloud", "account-sign-out", "account-delete-cloud"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /Gemini and Groq API keys stay on each device/);
});

test("voice controls use the single chat composer and explain the action handoff", () => {
  assert.match(html, /id="prompt-input"/);
  assert.match(html, /id="voice-input"/);
  assert.match(html, /id="voice-to-action"/);
  assert.match(html, /id="action-task"/);
  assert.match(css, /\.voice-tool\.recording/);
  assert.match(css, /\.account-merge/);
});

test("page access errors expose an explicit Chrome permission request button", () => {
  assert.match(html, /id="site-access-prompt"[^>]*hidden/);
  assert.match(html, /id="site-access-button"/);
  assert.match(html, /id="site-access-later"/);
  assert.match(html, /Works for news, education, and other regular websites/);
  assert.match(css, /\.site-access-prompt/);
  assert.doesNotMatch(app, /requestCurrentSiteAccess/);
  assert.match(app, /error\?\.code === "site_access_required"/);
});

test("side-panel feature modules load before initialization", () => {
  const configIndex = html.indexOf("cloud-config.js");
  const cloudIndex = html.indexOf("cloud-sync.js");
  const appIndex = html.indexOf("app.js");
  const modulePaths = ["app/profile.js", "app/actions.js", "app/panel.js", "app/account.js", "app/init.js"];
  const moduleIndexes = modulePaths.map((path) => html.indexOf(path));
  assert.ok(configIndex >= 0 && configIndex < cloudIndex && cloudIndex < appIndex);
  assert.ok(moduleIndexes.every((index, i) => index > appIndex && (i === 0 || index > moduleIndexes[i - 1])));
  for (const path of modulePaths) assert.match(html, new RegExp(`<script src="${path.replaceAll("/", "\\/")}"></script>`));
});

test("manifest key matches the documented stable Google OAuth extension ID", () => {
  const extensionId = createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest().subarray(0, 16)
    .toString("hex").replace(/[0-9a-f]/g, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)));
  assert.equal(extensionId, "bmanhlhhockbokamcbmcfefckdifnokj");
  assert.match(readme, new RegExp(extensionId));
});
