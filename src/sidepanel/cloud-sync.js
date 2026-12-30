(() => {
  const config = window.SAHAYAK_CLOUD_CONFIG || {};
  const AUTH_SESSION_KEY = "sahayakCloudAuth";
  const SYNC_ENABLED_KEY = "sahayakCloudSyncEnabled";
  const SYNC_REVISION_KEY = "sahayakCloudSyncRevision";
  const PERMISSIONS = {
    origins: [
      "https://oauth2.googleapis.com/*",
      "https://identitytoolkit.googleapis.com/*",
      "https://securetoken.googleapis.com/*",
      "https://firestore.googleapis.com/*"
    ]
  };

  function configured() {
    return Boolean(config.googleClientId && config.firebaseApiKey && config.firebaseProjectId);
  }

  function encodeValue(value) {
    if (value === null || value === undefined) return { nullValue: "NULL_VALUE" };
    if (typeof value === "boolean") return { booleanValue: value };
    if (typeof value === "number") return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
    if (typeof value === "string") return { stringValue: value };
    if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
    if (typeof value === "object") {
      const fields = {};
      for (const [key, entry] of Object.entries(value)) fields[key] = encodeValue(entry);
      return { mapValue: { fields } };
    }
    throw new Error("Cloud sync encountered an unsupported value.");
  }

  function decodeValue(value = {}) {
    if (Object.hasOwn(value, "nullValue")) return null;
    if (Object.hasOwn(value, "stringValue")) return value.stringValue;
    if (Object.hasOwn(value, "booleanValue")) return value.booleanValue;
    if (Object.hasOwn(value, "integerValue")) return Number(value.integerValue);
    if (Object.hasOwn(value, "doubleValue")) return value.doubleValue;
    if (Object.hasOwn(value, "arrayValue")) return (value.arrayValue.values || []).map(decodeValue);
    if (Object.hasOwn(value, "mapValue")) {
      return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, entry]) => [key, decodeValue(entry)]));
    }
    return null;
  }

  function firebaseError(payload, fallback) {
    const raw = payload?.error?.message || payload?.message || fallback;
    const code = String(raw).split(" ")[0];
    const known = {
      OPERATION_NOT_ALLOWED: "Google sign-in is not enabled in Firebase Authentication.",
      CONFIGURATION_NOT_FOUND: "Firebase Authentication is not configured for this project.",
      INVALID_IDP_RESPONSE: "Google did not return a valid sign-in credential.",
      USER_DISABLED: "This account is disabled in Firebase Authentication.",
      PERMISSION_DENIED: "Firestore rejected this sync. Check the deployed per-user security rules.",
      UNAUTHENTICATED: "Your Sahayak session expired. Sign in again."
    };
    return known[code] || String(raw).replaceAll("_", " ");
  }

  async function responseJson(response, fallback) {
    let payload = {};
    try { payload = await response.json(); } catch { /* provider returned no JSON */ }
    if (!response.ok) throw new Error(firebaseError(payload, fallback));
    return payload;
  }

  async function authorizeProviderHosts() {
    const allowed = await chrome.permissions.request(PERMISSIONS);
    if (!allowed) throw new Error("Sahayak needs permission to contact Google sign-in and Firebase for account sync.");
  }

  async function googleAccessToken() {
    const state = crypto.randomUUID();
    const verifierBytes = new Uint8Array(32);
    crypto.getRandomValues(verifierBytes);
    const verifier = base64Url(verifierBytes);
    const challengeDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const challenge = base64Url(new Uint8Array(challengeDigest));
    const redirectUri = chrome.identity.getRedirectURL("sahayak-auth");
    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.search = new URLSearchParams({
      client_id: config.googleClientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
      prompt: "select_account"
    }).toString();
    const returnedUrl = await chrome.identity.launchWebAuthFlow({ url: authUrl.toString(), interactive: true });
    if (!returnedUrl) throw new Error("Google sign-in was closed before it finished.");
    const returned = new URL(returnedUrl);
    const expectedRedirect = new URL(redirectUri);
    if (returned.origin !== expectedRedirect.origin || returned.pathname !== expectedRedirect.pathname) {
      throw new Error("Google sign-in returned to an unexpected extension address.");
    }
    const values = returned.searchParams.has("code") || returned.searchParams.has("error")
      ? returned.searchParams
      : new URLSearchParams(returned.hash.slice(1));
    if (values.get("state") !== state) throw new Error("Google sign-in state did not match. Try signing in again.");
    if (values.has("error")) throw new Error(`Google sign-in failed: ${values.get("error_description") || values.get("error")}`);
    const code = values.get("code");
    if (!code) throw new Error("Google sign-in did not return an authorization code.");
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.googleClientId,
        code,
        code_verifier: verifier,
        grant_type: "authorization_code",
        redirect_uri: redirectUri
      })
    });
    const tokenPayload = await responseJson(tokenResponse, "Google could not exchange the sign-in code.");
    if (!tokenPayload.access_token) throw new Error("Google sign-in did not return an access token.");
    return tokenPayload.access_token;
  }

  function base64Url(bytes) {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  }

  async function signIn() {
    if (!configured()) throw new Error("Google sign-in needs the Firebase and OAuth values in src/sidepanel/cloud-config.js first.");
    await authorizeProviderHosts();
    const accessToken = await googleAccessToken();
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${encodeURIComponent(config.firebaseApiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        postBody: new URLSearchParams({ access_token: accessToken, providerId: "google.com" }).toString(),
        requestUri: `chrome-extension://${chrome.runtime.id}`,
        returnSecureToken: true,
        returnIdpCredential: false
      })
    });
    const account = await responseJson(response, "Firebase could not finish Google sign-in.");
    if (!account.idToken || !account.localId) throw new Error("Firebase did not return a complete account session.");
    const auth = {
      idToken: account.idToken,
      refreshToken: account.refreshToken,
      expiresAt: Date.now() + Math.max(60, Number(account.expiresIn || 3600) - 90) * 1000,
      uid: account.localId,
      email: account.email || "",
      displayName: account.displayName || "Sahayak user",
      photoUrl: account.photoUrl || ""
    };
    await chrome.storage.session.set({ [AUTH_SESSION_KEY]: auth });
    return publicAccount(auth);
  }

  function publicAccount(auth) {
    return { uid: auth.uid, email: auth.email, displayName: auth.displayName, photoUrl: auth.photoUrl };
  }

  async function getAuth() {
    const stored = await chrome.storage.session.get(AUTH_SESSION_KEY);
    let auth = stored[AUTH_SESSION_KEY];
    if (!auth?.refreshToken) throw new Error("Sign in with Google to use account sync.");
    if (auth.expiresAt <= Date.now()) {
      const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: auth.refreshToken });
      const response = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(config.firebaseApiKey)}`, {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body
      });
      const refreshed = await responseJson(response, "Your Sahayak session could not be refreshed.");
      auth = {
        ...auth,
        idToken: refreshed.id_token,
        refreshToken: refreshed.refresh_token || auth.refreshToken,
        expiresAt: Date.now() + Math.max(60, Number(refreshed.expires_in || 3600) - 90) * 1000
      };
      await chrome.storage.session.set({ [AUTH_SESSION_KEY]: auth });
    }
    return auth;
  }

  function documentUrl(uid) {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(config.firebaseProjectId)}/databases/(default)/documents/users/${encodeURIComponent(uid)}/sahayak/settings`;
  }

  function buildSafePayload(state) {
    const sourceProfile = state?.profile?.fields || {};
    const profileLimits = { name: 120, email: 254, phone: 40 };
    const fields = {};
    for (const [key, maxLength] of Object.entries(profileLimits)) {
      const field = sourceProfile[key] || {};
      fields[key] = { value: String(field.value || "").slice(0, maxLength), enabled: Boolean(field.enabled) };
    }
    const incomingSkills = Array.isArray(state?.skills) ? state.skills : [];
    if (incomingSkills.length > 100) throw new Error("Sync data contains too many saved skills.");
    const actionTypes = new Set(["click", "fill", "select", "check", "uncheck"]);
    const skills = incomingSkills.map((skill) => ({
      id: String(skill?.id || "").slice(0, 100),
      name: String(skill?.name || "").slice(0, 80),
      taskTemplate: String(skill?.taskTemplate || "").slice(0, 1000),
      allowedActionTypes: Array.isArray(skill?.allowedActionTypes)
        ? [...new Set(skill.allowedActionTypes.filter((type) => actionTypes.has(type)))]
        : [],
      fieldMappings: Array.isArray(skill?.fieldMappings) ? skill.fieldMappings.slice(0, 20).map((mapping) => ({
        targetLabel: String(mapping?.targetLabel || "").slice(0, 120),
        profileField: ["name", "email", "phone"].includes(mapping?.profileField) ? mapping.profileField : "name"
      })) : [],
      enabled: Boolean(skill?.enabled)
    }));
    const sourcePreferences = state?.preferences || {};
    const inputSettings = sourcePreferences.providerSettings || {};
    const providerSettings = {
      provider: inputSettings.provider === "groq" ? "groq" : "gemini",
      geminiModel: String(inputSettings.geminiModel || "").slice(0, 120),
      geminiVisionModel: String(inputSettings.geminiVisionModel || "").slice(0, 120),
      groqModel: String(inputSettings.groqModel || "").slice(0, 120),
      fallbackToGroq: Boolean(inputSettings.fallbackToGroq)
    };
    return {
      schemaVersion: 1,
      profile: { version: 1, fields },
      skills,
      preferences: {
        language: sourcePreferences.language === "hinglish" ? "hinglish" : "en",
        providerSettings
      },
      updatedAt: new Date().toISOString()
    };
  }

  async function upload(state, expectedUpdateTime = null) {
    const auth = await getAuth();
    const safeState = buildSafePayload(state);
    if (JSON.stringify(safeState).length > 750_000) throw new Error("Sync data is too large. Shorten or remove some saved skills first.");
    const fields = Object.fromEntries(Object.entries(safeState).map(([key, value]) => [key, encodeValue(value)]));
    const query = new URLSearchParams({ "updateMask.fieldPaths": Object.keys(fields).join(",") });
    if (expectedUpdateTime) query.set("currentDocument.updateTime", expectedUpdateTime);
    else query.set("currentDocument.exists", "false");
    const response = await fetch(`${documentUrl(auth.uid)}?${query}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${auth.idToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `projects/${config.firebaseProjectId}/databases/(default)/documents/users/${auth.uid}/sahayak/settings`,
        fields
      })
    });
    const result = await responseJson(response, "Could not upload this device's Sahayak data.");
    return { updateTime: result.updateTime || null };
  }

  async function download() {
    const auth = await getAuth();
    const response = await fetch(documentUrl(auth.uid), { headers: { Authorization: `Bearer ${auth.idToken}` } });
    if (response.status === 404) return null;
    const document = await responseJson(response, "Could not load Sahayak data from the cloud.");
    return {
      state: Object.fromEntries(Object.entries(document.fields || {}).map(([key, value]) => [key, decodeValue(value)])),
      updateTime: document.updateTime || null
    };
  }

  async function deleteCloudData() {
    const auth = await getAuth();
    const response = await fetch(documentUrl(auth.uid), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${auth.idToken}` }
    });
    if (response.status === 404) return;
    await responseJson(response, "Could not delete this account's Sahayak cloud data.");
  }

  async function signOut() {
    await chrome.storage.session.remove(AUTH_SESSION_KEY);
    await chrome.storage.local.remove([SYNC_ENABLED_KEY, SYNC_REVISION_KEY]);
  }

  async function currentAccount() {
    const stored = await chrome.storage.session.get(AUTH_SESSION_KEY);
    const auth = stored[AUTH_SESSION_KEY];
    return auth?.uid ? publicAccount(auth) : null;
  }

  async function syncEnabled() {
    const stored = await chrome.storage.local.get(SYNC_ENABLED_KEY);
    return Boolean(stored[SYNC_ENABLED_KEY]);
  }

  async function setSyncEnabled(enabled) {
    if (!enabled) {
      await chrome.storage.local.remove([SYNC_ENABLED_KEY, SYNC_REVISION_KEY]);
      return;
    }
    await chrome.storage.local.set({ [SYNC_ENABLED_KEY]: true });
  }

  async function syncRevision() {
    const stored = await chrome.storage.local.get(SYNC_REVISION_KEY);
    return stored[SYNC_REVISION_KEY] || null;
  }

  async function setSyncRevision(revision) {
    if (revision) await chrome.storage.local.set({ [SYNC_REVISION_KEY]: revision });
    else await chrome.storage.local.remove(SYNC_REVISION_KEY);
  }

  window.SahayakCloud = Object.freeze({ configured, signIn, signOut, currentAccount, syncEnabled, setSyncEnabled, syncRevision, setSyncRevision, download, upload, deleteCloudData });
})();
