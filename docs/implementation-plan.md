# Sahayak Phase-Wise Implementation Plan

This plan turns the requirements in [problemstatement.md](problemstatement.md) and the component boundaries in [architecture.md](architecture.md) into a four-week build sequence. Each phase produces a usable, reviewable increment. The central constraint applies throughout: the AI can propose browser actions, but extension code executes only one action after the user approves it.

## Delivery overview

| Phase | Schedule | Outcome |
| --- | --- | --- |
| 1. Extension foundation and page context | Week 1 | MV3 extension shell, side panel, safe messaging, readable page extraction, language preference. |
| 2. Page assistant and AI providers | Week 2 | Article and supported YouTube summaries, page Q&A, selected-text quick actions, provider configuration. |
| 3. Visual understanding and approved actions | Week 3 | Screenshot questions, interactive map, one-action approval loop, guarded execution, action history. |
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
6. Add concise conversation history and provider errors for missing key, quota, network failure, unsupported content, and malformed response.
7. Treat page text as untrusted data in prompts; do not allow embedded page instructions to override task or safety rules.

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
3. Scan visible and enabled buttons, links, inputs, dropdowns, and checkboxes. Assign IDs that are valid only for the current page snapshot and return bounded labels/metadata, not full markup or hidden values.
4. Define and validate the structured action proposal schema. Permit only supported typed actions such as click, fill, select, and check; reject arbitrary code, selectors, or navigation instructions.
5. Add safety checks for page eligibility, target type, protected/ambiguous inputs, action risk, and high-consequence actions. Do not automate form submission, payment, deletion, publication, or account/security changes in the initial release.
6. Present one pending action at a time with **Approve**, **Skip**, and **Stop** controls. Bind approval to the action, task, tab, and current page snapshot.
7. On approval, recheck tab/origin/target/visibility/enabled state and execute exactly that action through the content script. Refresh context before proposing a following step.
8. Add local action history distinguishing proposed, approved, skipped, stopped, rejected, and performed outcomes.

### Deliverables

- Screenshot-based questions using a configured vision-capable provider.
- Numbered interactive-element map for supported pages.
- Validated action proposal and explicit per-action approval UI.
- Narrow content-script executor with page-state revalidation.
- Action log and visible blocked-action explanations.

### Exit criteria

- No browser action runs before approval of that specific proposal.
- Skip prevents that action; Stop prevents subsequent actions in the task.
- A changed tab or page invalidates a pending approval.
- Protected inputs and high-risk actions are blocked.
- The log distinguishes proposals from actions that were actually performed.

## Phase 4 — Profile, saved skills, hardening, and release

**Schedule:** Week 4

### Goals

- Complete local personalization without creating standing automation permission.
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

## Scope decisions to protect the four-week deadline

- Focus the first release on desktop Chrome and supported ordinary web pages.
- Keep high-consequence actions manual; do not automate final submissions or irreversible operations.
- Treat YouTube video understanding as provider-dependent and disclose when transcript/video context is unavailable.
- Make Groq an optional text fallback; screenshot understanding requires a provider with image support.
- Prioritize complete user flows and safety boundaries over adding additional providers or broad automation.
