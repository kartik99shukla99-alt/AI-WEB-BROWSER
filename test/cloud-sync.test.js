import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import crypto from "node:crypto";

const source = await readFile(new URL("../src/sidepanel/cloud-sync.js", import.meta.url), "utf8");

function makeResponse(status, body = {}) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function makeHarness({ configured = true, fetchHandler = null } = {}) {
  const local = new Map();
  const session = new Map();
  const permissions = [];
  const fetchCalls = [];
  const config = configured ? {
    googleClientId: "test-client.apps.googleusercontent.com",
    firebaseApiKey: "test-web-api-key",
    firebaseProjectId: "test-project"
  } : { googleClientId: "", firebaseApiKey: "", firebaseProjectId: "" };
  const storageArea = (values) => ({
    async get(keys) {
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(requested.filter((key) => values.has(key)).map((key) => [key, values.get(key)]));
    },
    async set(entries) { for (const [key, value] of Object.entries(entries)) values.set(key, value); },
    async remove(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) values.delete(key); }
  });
  let launchUrl = "";
  const chrome = {
    permissions: { request: async (value) => { permissions.push(value); return true; } },
    identity: {
      getRedirectURL: (path = "") => `https://bmanhlhhockbokamcbmcfefckdifnokj.chromiumapp.org/${path}`,
      launchWebAuthFlow: async ({ url }) => {
        launchUrl = url;
        const state = new URL(url).searchParams.get("state");
        return `https://bmanhlhhockbokamcbmcfefckdifnokj.chromiumapp.org/sahayak-auth?code=google-code&state=${state}`;
      }
    },
    runtime: { id: "bmanhlhhockbokamcbmcfefckdifnokj" },
    storage: { local: storageArea(local), session: storageArea(session) }
  };
  const fetchMock = async (url, options = {}) => {
    fetchCalls.push({ url: String(url), options });
    if (fetchHandler) return fetchHandler(String(url), options);
    if (String(url).includes("identitytoolkit.googleapis.com")) return makeResponse(200, {
      idToken: "firebase-id-token", refreshToken: "firebase-refresh-token", expiresIn: "3600",
      localId: "firebase-user-1", email: "user@example.com", displayName: "Sahayak User"
    });
    if (String(url).includes("oauth2.googleapis.com/token")) return makeResponse(200, { access_token: "google-access" });
    if (options.method === "PATCH") return makeResponse(200, { name: "settings" });
    if (options.method === "DELETE") return makeResponse(200, {});
    return makeResponse(404, { error: { message: "NOT_FOUND" } });
  };
  const context = vm.createContext({
    window: { SAHAYAK_CLOUD_CONFIG: config }, chrome, crypto: crypto.webcrypto, fetch: fetchMock, btoa,
    URL, URLSearchParams, TextEncoder, Date, Object, Set, String, Number, Boolean, Array, Error, Math
  });
  vm.runInContext(source, context, { filename: "cloud-sync.js" });
  return { cloud: context.window.SahayakCloud, fetchCalls, permissions, launchUrl: () => launchUrl, local, session };
}

test("unconfigured account sync reports configuration missing", async () => {
  const { cloud } = makeHarness({ configured: false });
  assert.equal(cloud.configured(), false);
  await assert.rejects(cloud.signIn(), /cloud-config\.js/);
});

test("Google sign-in exchanges an OAuth token and keeps Firebase tokens in session storage", async () => {
  const harness = makeHarness();
  const account = await harness.cloud.signIn();
  assert.equal(account.uid, "firebase-user-1");
  assert.equal(account.email, "user@example.com");
  assert.match(harness.launchUrl(), /response_type=code/);
  assert.match(harness.launchUrl(), /code_challenge_method=S256/);
  assert.equal(harness.permissions.length, 1);
  assert.equal(harness.session.has("sahayakCloudAuth"), true);
  assert.equal(harness.local.has("sahayakCloudAuth"), false);
  const signInCall = harness.fetchCalls.find((call) => call.url.includes("identitytoolkit.googleapis.com"));
  const body = JSON.parse(signInCall.options.body);
  assert.match(body.postBody, /providerId=google.com/);
  assert.equal(body.requestUri, "chrome-extension://bmanhlhhockbokamcbmcfefckdifnokj");
  const codeExchange = harness.fetchCalls.find((call) => call.url.includes("oauth2.googleapis.com/token"));
  assert.match(codeExchange.options.body.toString(), /code_verifier=/);
});

test("sync uploads only approved fields and never writes provider API keys", async () => {
  const harness = makeHarness();
  await harness.cloud.signIn();
  await harness.cloud.upload({
    profile: { version: 1, fields: { name: { value: "Kartik", enabled: true }, email: { value: "k@example.com", enabled: true }, phone: { value: "123", enabled: false }, secret: { value: "omit", enabled: true } } },
    skills: [{ id: "skill-1", name: "Practice", taskTemplate: "Fill a demo form", enabled: true, allowedActionTypes: ["fill", "eval"], fieldMappings: [{ targetLabel: "Full name", profileField: "name", privateValue: "omit" }], apiKey: "omit" }],
    preferences: { language: "hinglish", providerSettings: { provider: "gemini", geminiModel: "flash-lite", geminiApiKey: "DO_NOT_SYNC_GEMINI", groqApiKey: "DO_NOT_SYNC_GROQ", fallbackToGroq: true } }
  });
  const patch = harness.fetchCalls.find((call) => call.options.method === "PATCH");
  const serialized = patch.options.body;
  assert.doesNotMatch(serialized, /DO_NOT_SYNC|apiKey|privateValue|secret/);
  assert.match(serialized, /flash-lite/);
  assert.match(serialized, /hinglish/);
  assert.match(serialized, /"fill"/);
  assert.doesNotMatch(serialized, /"eval"/);
});

test("sync uploads use a Firestore revision precondition when replacing cloud data", async () => {
  const harness = makeHarness({ fetchHandler: async (url, options = {}) => {
    if (url.includes("identitytoolkit.googleapis.com")) return makeResponse(200, { idToken: "id-token", refreshToken: "refresh-token", expiresIn: "3600", localId: "user-1" });
    if (url.includes("oauth2.googleapis.com/token")) return makeResponse(200, { access_token: "google-access" });
    if (options.method === "PATCH") return makeResponse(200, { updateTime: "revision-2" });
    return makeResponse(404, {});
  } });
  await harness.cloud.signIn();
  const result = await harness.cloud.upload({ profile: { fields: {} }, skills: [], preferences: {} }, "revision-1");
  const patch = harness.fetchCalls.find((call) => call.options.method === "PATCH");
  assert.equal(new URL(patch.url).searchParams.get("currentDocument.updateTime"), "revision-1");
  assert.equal(result.updateTime, "revision-2");
});

test("sync reads, deletes, and clears the local session on sign out", async () => {
  const mapValue = (fields) => ({ mapValue: { fields } });
  const remoteFields = {
    schemaVersion: { integerValue: "1" },
    profile: mapValue({
      version: { integerValue: "1" },
      fields: mapValue({ name: mapValue({ value: { stringValue: "Cloud User" }, enabled: { booleanValue: true } }) })
    }),
    skills: { arrayValue: { values: [] } },
    preferences: { mapValue: { fields: { language: { stringValue: "en" } } } }
  };
  const harness = makeHarness({ fetchHandler: async (url, options = {}) => {
    if (url.includes("identitytoolkit.googleapis.com")) return makeResponse(200, {
      idToken: "firebase-id-token", refreshToken: "firebase-refresh-token", expiresIn: "3600", localId: "firebase-user-1"
    });
    if (url.includes("oauth2.googleapis.com/token")) return makeResponse(200, { access_token: "google-access" });
    if (options.method === "DELETE") return makeResponse(200, {});
    if (options.method === "PATCH") return makeResponse(200, {});
    return makeResponse(200, { fields: remoteFields, updateTime: "2026-12-30T10:00:00Z" });
  } });
  await harness.cloud.signIn();
  await harness.cloud.setSyncRevision("revision-1");
  const downloaded = await harness.cloud.download();
  assert.equal(downloaded.state.profile.fields.name.value, "Cloud User");
  assert.equal(downloaded.updateTime, "2026-12-30T10:00:00Z");
  await harness.cloud.deleteCloudData();
  await harness.cloud.signOut();
  assert.equal(await harness.cloud.currentAccount(), null);
  assert.equal(await harness.cloud.syncEnabled(), false);
  assert.equal(await harness.cloud.syncRevision(), null);
});
