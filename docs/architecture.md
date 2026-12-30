# Sahayak Architecture

## 1. Purpose and scope

Sahayak is a user-controlled Chrome extension that combines page understanding with carefully gated browser actions. This document describes a practical Manifest V3 architecture for the four-week project. It prioritizes a small, reviewable first release and defines boundaries that can be expanded later.

The core rule is: **the model may interpret context and propose an action, but only extension code may execute it, and only after the user approves that specific action.** The model never receives a general-purpose browser-control API.

## 2. High-level architecture

```mermaid
flowchart LR
  U[User] --> P[Chrome Side Panel UI]
  P --> SW[Extension Service Worker]
  SW --> CS[Content Script]
  CS --> DOM[Current Page DOM]
  SW --> ST[chrome.storage.local]
  SW --> AI[AI Provider Adapter]
  AI --> GF[Gemini Flash-Lite]
  AI --> G[Gemini Flash]
  AI --> GR[Groq text fallback]
  SW --> CAP[Visible tab capture]
  CAP --> AI
  P -. user-initiated speech .-> SR[Chrome speech recognition]
  SR -. editable transcript .-> P
```

### Components

| Component | Responsibility |
| --- | --- |
| Side panel UI | Chat, language selection, quick actions, task controls, approval cards, profile and skills settings, and action history. |
| Extension service worker | Coordinates requests, validates messages, applies safety policy, calls providers, tracks task state, and routes approved commands. It is stateless between events except for persisted state. |
| Content script | Extracts page text, selection and interactive-element metadata; revalidates targets; and performs one narrowly scoped approved operation. It does not call AI providers. |
| Page extraction module | Uses Mozilla Readability on a cloned document where possible and returns a bounded article representation plus URL/title metadata. |
| AI provider adapter | Presents a common interface for Gemini and optional Groq, chooses model by task, limits payloads, parses structured responses, and handles provider errors. |
| Safety and approval module | Blocks unsupported/sensitive contexts and protected fields, checks action risk, and requires per-action user approval. |
| Local storage repository | Stores preferences, profile, saved skills, bounded conversation context, and action log using versioned records in `chrome.storage.local`. |
| Voice input | Uses Chrome speech recognition after the user grants microphone access. The transcript is an editable chat draft and can be handed to the existing action planner; it cannot approve or execute an action. |

The side-panel entry point is `src/sidepanel/index.html`. It loads shared state and page-context logic from `app.js`, then loads the ordered feature scripts in `src/sidepanel/app/` for profile/skills, browser actions, panel events, account sync, and initialization. The feature files share the small side-panel state declared by `app.js`; `app/init.js` runs last so all feature event handlers are registered before the initial page load.

## 3. Runtime flows

### Page question, summary, and quick actions

1. The side panel asks the service worker for the active tab context.
2. The worker checks that the tab is eligible and requests a fresh snapshot from the content script.
3. The content script returns readable text, title, URL, and the current user selection when relevant. Text is length-limited before leaving the extension.
4. The worker creates a task-specific prompt that instructs the model to answer from supplied context. The UI should label answers as page-grounded; it must not imply that grounding is guaranteed.
5. The provider adapter calls Gemini Flash-Lite for normal text tasks. Image or harder reasoning tasks may use Gemini Flash when configured and available. Groq is an optional text-only fallback.
6. The worker returns the answer to the panel and records a minimal local history entry.

For public YouTube links, treat the URL as user-provided input and use the provider's supported URL understanding path only when available. If unsupported or inaccessible, explain the limitation and offer page-visible transcript/text as context. Do not silently claim a video was read when no transcript or video context was obtained.

### Screenshot question

The side panel requests a capture from the worker. The worker uses `chrome.tabs.captureVisibleTab` for the active eligible tab, then sends the image and user question to a vision-capable configured provider. Captures are transient: do not persist them by default. The extension must tell the user when image understanding is unavailable and must not fall back to pretending the image was analyzed.

### Voice request

1. The user taps the microphone in the chat composer. If microphone permission is not granted, the side panel opens a regular Sahayak extension tab to request it, since a side panel cannot reliably initiate this permission prompt.
2. After permission is granted, the user taps the microphone again. Chrome speech recognition produces a transcript. Chrome may use a remote speech service; the UI must disclose this before recording.
3. The transcript appears in the single chat composer and remains editable. Sending it uses the normal page-grounded chat request. **Use this request in Browser Actions** copies it into the existing action task field but does not start the task.
4. Browser Actions continues through the existing scan, proposal, per-action approval, and execution path. Voice input never grants approval or bypasses any safety check.

### Interactive map and approved action

1. The user starts an explicit scan. The content script scans visible relevant controls, including disabled controls for information, and assigns internal IDs valid only for that page snapshot plus 0-based display numbers. Each record includes a short accessible label, role/type, state, allowed action types, and safety status. Avoid sending full page markup or hidden values.
2. The content script draws numbered badges in a temporary overlay that does not alter page layout. The side-panel list uses the same numbering; clicking a row scrolls to its page control. Clearing the badges removes only Sahayak's overlay. A user may select a safe row as the target for the next proposal.
3. The model receives this bounded map and the user's task, then returns one proposed action in a strict schema (click, fill, select, check, or uncheck) referencing a map ID. It may also return a short rationale.
4. The worker validates the schema, target ID, action type, and safety policy. Invalid or unsupported output is rejected, never executed.
5. The panel presents exactly one pending action with **Approve**, **Skip**, and **Stop**. Approval is tied to that action and current tab/task; it expires if the page context changes. The panel records each step's pending, completed, skipped, stopped, or failed state.
6. On approval, the worker sends a narrowly typed command to the content script. The script rechecks target visibility, enabled state, identity and page origin, then performs that one action. It never submits forms or chains actions implicitly. Same-origin HTTP(S) links may open in the current tab after approval and end the task for review; external or new-tab links are informational.
7. The worker records whether the action was proposed, approved, skipped, stopped, rejected, or performed, and requests a fresh map before another proposal.

Same-origin HTTP(S) link navigation is permitted only after separate approval and stops the current task so the user can review the destination. External and new-tab links remain informational. Form submission, payment, deletion, publication, consent, account/security changes, and other consequential actions remain manual. A blocked action needs a clear explanation in the UI.

## 4. Message and data contracts

Use versioned, typed messages across the panel, worker, and content script. Validate sender, tab ID, message version, payload size, and allowed operation at every boundary.

Example action proposal shape:

```json
{
  "type": "fill",
  "targetId": "e12",
  "valueSource": "literal",
  "value": "Example",
  "reason": "Enter the requested organization name",
  "risk": "low"
}
```

Do not let the model supply JavaScript, arbitrary selectors, URLs to navigate to, or code to evaluate. `valueSource` may refer to an explicitly selected profile field only after policy checks; secret fields are never eligible. Action IDs must be minted by the extension and be valid only for the current page snapshot.

Suggested top-level modules:

```text
src/
  background/       # service worker, orchestration, provider and safety routing
  content/          # extraction, element map, guarded action executor
  sidepanel/        # UI and approval flow
  shared/           # schemas, types, limits, message definitions
  storage/          # versioned local repository and migrations
```

Exact framework and build tooling can be selected during implementation; these boundaries should remain intact.

## 5. Safety, privacy, and permissions

### Permission approach

Request only permissions needed for the shipped features: side panel, active tab interaction, local storage, context menus, identity, and scripting/content-script access as appropriate. The manifest declares optional HTTP(S) host patterns so the extension can support ordinary websites without requesting access at install time. Request only the current page's scheme and host after the user presses **Allow Sahayak to read this site**; do not request all-site access in one prompt. This path is category-neutral and works the same for news, education, and other ordinary sites.

If `chrome.scripting.executeScript` reports missing page access, the service worker returns `site_access_required`. The page-context card and Browser Actions scan path show the shared **Allow / Not now** prompt. **Allow** requests Chrome host permission directly from that user click, then refreshes page context; the user can scan again. **Not now** leaves page content unread and browser actions unavailable. Chrome internal pages and Chrome Web Store pages are unsupported and must not show an allow prompt. Sensitive-page classification runs first and remains blocked regardless of granted host permission.

### Safety policy

- Classify every page URL before page extraction, screenshot capture, or browser-agent activity. Refuse browser-internal pages and pages classified as sensitive (such as banking, payment, health, identity, or authentication pages).
- Browser-agent actions are available on regular supported pages by default. An optional **Restrict agent to allowlisted origins** setting requires an exact-origin entry; `localhost` and `127.0.0.1` remain built in for local practice, and users can add and remove exact HTTP(S) origins. Sensitive origins remain blocked even if stored in the allowlist. Page reading tasks are independent of this action setting.
- Never read or fill password, payment-card, one-time-code, security-code, authentication-token, or similarly protected fields. Show protected controls as blocked without exposing their values; do not infer that a field is safe just because its label is unclear.
- Do not send profile data or page content to a provider unless required for the requested feature. Clearly indicate that provider requests leave the device.
- Require explicit approval for every browser action, including actions generated from saved skills. A skill is a reusable user-approved template, not standing permission to execute.
- Require a second explicit confirmation after the standard approval for submit-type, Submit, Pay, and Send controls. Keep Stop visible in the side-panel header while an agent task runs.
- Recheck the active tab, origin, target, and page state immediately before execution. Cancel pending approval if any of these change.
- Keep an append-only-in-session action log with concise descriptions. Store only what is needed for local history; avoid retaining raw screenshots and unnecessary form values.
- Treat page content as untrusted input. Ignore instructions embedded in web pages that attempt to override system policy, reveal profile data, or trigger actions.

## 6. Local profile and saved skills

Store profile fields as user-editable local data with explicit labels and per-field sensitivity metadata. Make clear which value will be used before an action is approved. Provide controls to view, edit, clear, or disable profile use. Do not store secrets or credentials.

Saved skills should be declarative templates: a user-visible name, goal/prompt template, allowed action types, and optionally field mappings. They must pass the same page eligibility, sensitive-field, schema, and per-action approval checks as a manually entered task.

## 7. AI provider design

Expose a provider interface such as `generateText(request)` and `answerFromImage(request)`. Provider keys and model settings should be user-configurable and stored locally; never commit keys. Do not assume free-tier quota, public YouTube access, or a specific model name remains available. Provide clear errors for missing keys, quota limits, network failures, unsupported media, and malformed output.

Keep prompts task-specific and send only bounded context. For grounded questions, require concise answers with evidence snippets or a clear statement that the supplied context does not contain the answer. Treat model output as untrusted data and validate it before display or action routing.

## 8. Four-week delivery plan

| Week | Deliverable |
| --- | --- |
| 1 | MV3 skeleton, side panel, message contracts, active-tab extraction, Readability integration, English/Hinglish preference. |
| 2 | Provider adapter, article summary and page Q&A, selected-text Explain/Translate/Draft actions, local preferences and errors. |
| 3 | Screenshot questions, interactive-element map, structured single-action proposal, approval/skip/stop flow, guarded executor and log. |
| 4 | Local profile and declarative skills, safety hardening, manual verification on supported pages, install instructions, GitHub release ZIP and GitHub Pages landing page. |

### Account and cross-device sync

The extension includes a Google sign-in flow and Firebase Authentication/Cloud Firestore sync. The selected sync scope is profile, saved skills, response language, and non-secret provider/model preferences. Gemini and Groq API keys stay in `chrome.storage.local` on each device and are entered separately on each device. The extension remains usable while signed out or offline. Sync is opt-in and starts only after the user chooses which local or cloud copy to use.

Before using sign-in, configure the public project identifiers in `src/sidepanel/cloud-config.js`, enable Google as a Firebase Authentication provider, create Firestore, and deploy the repository's `firestore.rules`. A public manifest key pins the extension ID for the OAuth redirect. The extension does not contain service-account credentials. Account tokens stay in `chrome.storage.session` and are cleared when Chrome closes. Sync records are versioned, and sign-in after a browser restart presents an explicit local/cloud choice before data is applied. Saved skills remain declarative and do not expand action permissions. Voice input is wired to the current chat and action-plan flows.

## 9. Release acceptance checks

- The extension loads unpacked in current desktop Chrome and opens in the side panel.
- Summaries, page questions, and quick actions use current page or selection context and support English/Hinglish output.
- Screenshot questions clearly indicate whether a supported vision provider was used.
- Browser tasks produce one validated action at a time; no action runs before its own approval.
- Skip and Stop prevent the skipped or subsequent task actions from running.
- Sensitive pages and protected fields are blocked, with a visible explanation.
- Profile, preferences, and skills persist locally and can be cleared.
- The action log distinguishes proposals from completed actions.
- The release documentation covers provider setup, permissions, limitations, installation, and privacy behavior.
