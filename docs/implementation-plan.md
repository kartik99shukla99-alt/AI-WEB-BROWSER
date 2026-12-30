# Sahayak Phase-Wise Implementation Plan

This plan turns the requirements in [problemstatement.md](problemstatement.md) and the component boundaries in [architecture.md](architecture.md) into a four-week build sequence. Each phase produces a usable, reviewable increment. The central constraint applies throughout: the AI can propose browser actions, but extension code executes only one action after the user approves it.

## Delivery overview

| Phase | Schedule | Outcome |
| --- | --- | --- |
| 1. Extension foundation and page context | Week 1 | MV3 extension shell, side panel, safe messaging, readable page extraction, language preference. |
| 2. Page assistant and AI providers | Week 2 | Article and supported YouTube summaries, page Q&A, selected-text quick actions, provider configuration. |
| 3. Visual understanding and approved actions | Week 3 | Screenshot questions, explicit page scanning, numbered control badges and list, selected-target planning, one-action approval loop, guarded execution, action history. |
| 4. Local personalization and release | Week 4 | Local profile and saved skills, safety and usability hardening, installable release package and project landing page. |

### Four-week roadmap

```mermaid
flowchart LR
  W1["Week 1<br/>Extension foundation<br/>Side panel + page context"] --> W2["Week 2<br/>Page assistant<br/>Providers + summaries + Q&A"]
  W2 --> W3["Week 3<br/>Visual understanding<br/>Screenshot + action approval"]
  W3 --> W4["Week 4<br/>Personalization + release<br/>Profile + skills + packaging"]
```

Each week builds on the previous one: page context enables grounded assistance, assistance enables task planning, and the final phase packages the complete user-controlled flow for installation.

### Main user flow

```mermaid
flowchart TD
  A[Open Sahayak side panel] --> B{Supported page?}
  B -- No --> C[Explain limitation]
  B -- Yes --> D[Read page, selection, or visible screen]
  D --> E{User request}
  E -- Summary / Q&A / quick action --> F[Send bounded context to configured AI provider]
  F --> G[Show answer in English or Hinglish]
  E -- Browser task --> H[Build interactive element map]
  H --> I[AI proposes one typed action]
  I --> J{User decision}
  J -- Skip --> K[Log skipped action and propose next step]
  J -- Stop --> L[Stop task and log]
  J -- Approve --> M[Recheck tab, page, target, and safety]
  M --> N{Still eligible?}
  N -- No --> O[Cancel pending action and explain]
  N -- Yes --> P[Execute one action]
  P --> Q[Log result and refresh page context]
  Q --> I
```

## Phase 1 — Extension foundation and page context

**Schedule:** Week 1

### Goals

- Establish the Manifest V3 project structure and Chrome side panel entry point.
- Set up the side panel, service worker, content script, and shared message contracts.
- Read bounded page context from supported pages using Mozilla Readability where applicable.
- Let the user choose English or Hinglish and persist the preference locally.

### Implementation tasks

1. Create the extension manifest, build/load workflow, and initial `src/` modules for `background/`, `content/`, `sidepanel/`, `shared/`, and `storage/`.
2. Configure the side panel and its basic layout: current page status, language selector, conversation area, and input area.
3. Define versioned request/response messages between panel, worker, and content script. Validate message type, sender, tab, and payload size.
4. Add active-tab eligibility checks. Decline browser-internal, extension, restricted, and unsupported pages with a readable explanation.
5. Implement page title, URL, selected text, and readable article extraction. Use a cloned document with Readability where possible; bound the returned text and avoid collecting hidden form values.
6. Add a versioned local storage repository and save language/preferences.
7. Add the context-menu entry needed for selected-text quick actions, routing it to the side panel with the selection context when supported.
8. Add a shared per-site **Allow / Not now** prompt when Chrome blocks injection on a regular HTTP(S) page. Request only the current site after the user's click; use the same prompt for page-context loading and scan-time access failures.

### Deliverables

- A loadable MV3 extension that opens its side panel.
- A working page-context request path with clear unsupported-page handling.
- Readability-backed extraction and selection capture with size limits.
- Persistent English/Hinglish preference.
- Documented initial permissions and local development/load instructions.

### Exit criteria

- The side panel opens on a supported desktop Chrome tab.
- The panel can show the active page title and request page text/selection through the worker and content script.
- Restricted pages are rejected before page content is used.
- News, education, and other ordinary HTTP(S) sites use the same permission request path; declining keeps page text unread and actions unavailable.
- Chrome internal, Web Store, and safety-classified sensitive pages do not offer a misleading access prompt.
- The language preference persists after closing and reopening the panel.

## Phase 2 — Page assistant and AI providers

**Schedule:** Week 2

### Goals

- Answer page questions and produce summaries grounded in the extracted context.
- Add quick actions for selected content.
- Keep provider-specific details behind a common adapter and make failures understandable.

### Implementation tasks

1. Implement the provider interface for text generation, with Gemini Flash-Lite as the default configured model and optional Groq text fallback.
2. Add local provider/model/key settings. Keep credentials out of source control and communicate that page context is sent to the selected provider.
3. Add task-specific prompts and bounded payloads for article summary and follow-up Q&A. Instruct the model to say when context does not contain an answer.
4. Add public YouTube URL input. Use a supported provider URL-understanding path when available; otherwise report the limitation and use available page-visible transcript/text only.
5. Add Explain, Translate, and Draft a reply actions based on selected page content. Carry the chosen response language into each request.
6. Add a page-level **Explain this page** quick task that requests a simple overview from current page context, and a Chat shortcut that prepares a screenshot question for **Ask about this screen**.
7. Add text-file attachments for supported local text formats with a size limit, bounded extracted text, explicit user send, and clear attachment/removal state.
8. Add concise conversation history and provider errors for missing key, quota, network failure, unsupported content, and malformed response.
9. Treat page text and attached files as untrusted data in prompts; do not allow embedded instructions to override task or safety rules.

### Deliverables

- Working article summary and page-grounded Q&A.
- English/Hinglish response selection for assistant features.
- Selected-text Explain, Translate, and Draft a reply quick actions.
- Supported public YouTube URL handling with honest fallback behavior.
- Provider configuration, privacy indication, and actionable error states.

### Exit criteria

- A user can ask a page question and receive an answer based on the supplied page context.
- Summary and quick-action requests use the current page or selection rather than unrelated tab content.
- When context is absent or a provider fails, the UI states the actual limitation.
- Provider credentials and language preferences are stored locally, not committed in project files.

## Phase 3 — Screenshot questions and user-approved actions

**Schedule:** Week 3

### Goals

- Support questions about visible content through a transient screenshot.
- Build an interactive-element map for model reasoning.
- Implement a strict, single-action proposal and explicit approval loop.

### Implementation tasks

1. Add an eligible-tab screenshot flow using `chrome.tabs.captureVisibleTab`. Send the capture only for the requested question and do not persist it by default.
2. Add image-capable provider routing for screenshot questions. Report when vision is unavailable rather than claiming the image was analyzed.
3. Add a dedicated **Scan Page** request using the existing content-script action map. Detect visible links, buttons, text fields, dropdowns, and checkboxes, including disabled controls as informational rows. Assign a 0-based display number and an internal snapshot ID to each control; return bounded accessible labels, state, allowed action types, and a safety explanation, never full markup or hidden values.
4. Render the scan result as a compact, scrollable side-panel list. Show the current domain, scan status, and detected-control count. Clicking a row scrolls to the corresponding page control; selecting **Use** limits the next proposal to that target.
5. Draw numbered badges in a temporary, pointer-transparent Sahayak overlay that does not change page layout. Reposition badges after page movement or DOM changes. **Clear Badges** removes only the Sahayak overlay. Reject focus or action requests when a target or page snapshot is stale.
6. Define and validate the structured action proposal schema. Permit one typed operation at a time: click, fill, select, check, or uncheck. Same-origin HTTP(S) links may be clicked only after individual approval and must open in the current tab; external links and new-tab links are informational. Reject arbitrary code, selectors, and model-provided navigation destinations.
7. Add safety checks for page eligibility, optional exact-origin agent allowlisting, target type, protected/ambiguous inputs, action risk, and high-consequence actions. Submit-type, Submit, Pay, and Send controls require normal approval plus a separate confirmation; deletion, purchase, publication, consent, and account/security changes remain blocked. A visible control can be listed while still being marked informational or blocked.
8. Route scan-time `site_access_required` failures through the shared page-card permission prompt. Decline or Chrome denial leaves the map unavailable and does not fabricate zero controls.
9. Present one pending action at a time with **Approve**, **Skip**, and **Stop** controls. Show the current step and a running action-plan history with proposed, awaiting approval, completed, skipped, stopped, and failed states. Bind approval to the action, task, tab, and current page snapshot.
10. On approval, recheck tab/origin/target/visibility/enabled state and execute exactly that action through the content script. Refresh the control map before proposing a following step; never run multiple actions from one approval.
11. Add local action history distinguishing proposed, approved, skipped, stopped, rejected, and performed outcomes. Do not persist proposed field values in the action log.

### Deliverables

- Screenshot-based questions using a configured vision-capable provider.
- Numbered interactive-element list and temporary page badges for supported pages, with row-to-page focus and optional target selection.
- Validated action proposal and explicit per-action approval UI.
- Narrow content-script executor with page-state revalidation, safe same-site link clicks, non-sensitive field fills, dropdown choices, and checkbox check/uncheck.
- Action log and visible blocked-action explanations.

### Exit criteria

- No browser action runs before approval of that specific proposal.
- Skip prevents that action; Stop prevents subsequent actions in the task.
- A changed tab or page invalidates a pending approval.
- Protected inputs and high-risk actions are blocked.
- Scanning reports disabled and blocked controls as informational, while allowing only validated safe controls to be selected as a planning target.
- If page access expires before a scan, the shared site-access prompt appears; scan errors never surface an undefined permission helper or pretend the map is empty.
- Badge numbers and list numbers stay synchronized; clearing badges leaves the page's own layout and styling intact.
- The log distinguishes proposals from actions that were actually performed.

### Manual verification note

The service-worker, provider, and safety checks run in the repository test suite. The local safety fixture is available at `practice/safety.html` through `npm run practice`. The internship-application Apply/Shop/Catalog/Safety and Full name/College/Next fixture remains a separate manual Chrome check before release.

## Phase 4 — Profile, saved skills, hardening, and release

**Schedule:** Week 4

### Goals

- Complete local personalization without creating standing automation permission.
- Add an optional exact-origin Agent allowlist mode in Settings, with built-in loopback access, add/remove actions, and visible sensitive-origin blocks.
- Apply URL classification at read, screenshot, agent scan/proposal, approval, and execution boundaries; recheck sensitive page and field state immediately before an approved action.
- Add a persistent session Stop control and the second confirmation step for consequential Submit, Pay, and Send actions.
- Consolidate safety, privacy, usability, and documentation.
- Prepare the installable GitHub release and simple GitHub Pages landing page.

### Implementation tasks

1. Add editable local profile fields with sensitivity metadata, clear/disable controls, and a preview of any field value proposed for use. Do not support secrets or credentials.
2. Implement declarative saved skills containing a visible name, task template, allowed action types, and optional field mappings. Route every skill through the same checks and individual approval flow as a normal task.
3. Ensure profile and skill values are not sent to providers unless required for the user's requested task. Avoid retaining unnecessary field values, screenshots, or raw page content in the log.
4. Review page eligibility, sensitive-page detection, protected fields, prompt-injection handling, message validation, action expiry, and error states across end-to-end user flows.
5. Manually verify the release acceptance flows in the architecture document on supported pages, including a practice form and blocked sensitive/restricted cases.
6. Finalize README material: permissions, provider setup, privacy behavior, limitations, install steps, and troubleshooting.
7. Package the extension ZIP for GitHub Releases and prepare the GitHub Pages project landing page.

### Deliverables

- Local profile controls and saved declarative skills.
- Completed safety and privacy behavior for the documented scope.
- Manual verification notes for the release acceptance checks.
- Installation and configuration documentation.
- Release ZIP and GitHub Pages landing page.

### Exit criteria

- The ten user outcomes in the problem statement are represented in the shipped flows or clearly documented provider/page limitations.
- Profile and skills can be viewed, edited, disabled, and cleared locally.
- A saved skill still requires approval for every individual browser action.
- The extension package can be installed in desktop Chrome using the documented steps.
- Release notes describe supported features, permissions, setup, and known limitations.

## Cross-phase engineering rules

- Keep the model outside the browser execution boundary. It returns data that extension code validates.
- Rebuild the current page snapshot after each performed action; never chain actions from a stale map.
- Keep requests bounded and task-specific. Do not send more page/profile data than the feature needs.
- Treat all page content and model output as untrusted.
- Make unavailable capabilities and blocked operations visible to the user.
- Preserve a clear, testable distinction between proposed, approved, and executed actions.

## Phase 5 — Voice input and account sync

**Schedule:** Account integration follows the four-week local-first release; voice is wired into the existing Chat and Browser Actions flows.

### Voice input

- Add microphone capture to the existing single Chat composer; do not add a second message box or a separate browser-action executor.
- Use Chrome speech recognition after explicit microphone permission. If the side panel cannot show Chrome's first-use prompt, open a regular Sahayak extension permission page.
- Disclose that Chrome speech recognition may process audio online. Put the transcript into the editable chat composer and let the user choose between sending a page question and copying the request into Browser Actions.
- Handing a voice request to Browser Actions must only fill the existing task field. The user still starts planning, reviews each proposal, and approves each action independently.
- Handle unsupported recognition, denied permission, empty transcripts, language selection, and cancellation without blocking typed chat.

### Google sign-in and sync

- Configure the implemented Google sign-in flow with the extension's OAuth client ID, Firebase Web API key, and Firebase project ID.
- Enable Google Authentication and deploy `firestore.rules` before allowing users to sync. Never add Firebase service-account credentials to the extension.
- Sync profile, saved skills, and non-secret provider/model preferences only after explicit opt-in. Keep Gemini and Groq API keys in device-local `chrome.storage.local`; ask users to enter them separately on each device.
- Keep the extension usable signed out and offline. Provide clear sign-out, cloud-data deletion, per-user authorization rules, versioned records, and an explicit local/cloud choice when enabling or resuming sync.
- Keep saved skills declarative and subject to the existing per-action approval and safety rules after sync. Never sync credentials, passwords, page contents, screenshots, chat history, or action history in this phase.
- Keep project identifiers blank until configured. The Account screen must explain setup is required instead of pretending sign-in succeeded.

### Phase 5 deliverables and exit criteria

- Voice transcripts can be reviewed, edited, sent to Chat, or handed to the current action planner without skipping approval.
- Google sign-in works after Firebase and OAuth project configuration; profile, skills, and non-secret provider preferences sync only with opt-in.
- Provider keys remain local to each Chrome profile, and signed-out local use continues to work.
- Permission denial, account sign-out, offline use, conflicting edits, and data deletion have visible, recoverable behavior.

## Scope decisions to protect the four-week deadline

- Focus the first release on desktop Chrome and supported ordinary web pages.
- Keep high-consequence actions manual; do not automate final submissions or irreversible operations.
- Treat YouTube video understanding as provider-dependent and disclose when transcript/video context is unavailable.
- Make Groq an optional text fallback; screenshot understanding requires a provider with image support.
- Prioritize complete user flows and safety boundaries over adding additional providers or broad automation.
