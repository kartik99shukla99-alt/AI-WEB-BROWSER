# Sahayak Edge Cases

This document records corner scenarios to account for during implementation and release. It complements the phase sequence in [implementation-plan.md](implementation-plan.md) and the system boundaries in [architecture.md](architecture.md).

## Handling principles

- Fail closed for browser actions: uncertainty, stale context, invalid model output, or safety concerns must prevent execution.
- Explain the condition and give the user a safe next step. Avoid silent failure or false claims that a page, video, or screenshot was analyzed.
- Never retry an action automatically when the outcome is uncertain. Refresh context and ask the model for a new proposal.
- Recheck the active tab, origin, page snapshot, and target immediately before executing each approved action.
- Keep screenshots, profile values, and page content transient unless the feature explicitly requires local storage.

## Decision flow

```mermaid
flowchart TD
  R[User request] --> E{Eligible page and context?}
  E -- No / uncertain --> X[Decline and explain]
  E -- Yes --> C[Collect bounded context]
  C --> A{AI/provider response valid?}
  A -- No --> F[Show failure; no action]
  A -- Answer --> O[Show grounded answer with limitations]
  A -- Action proposal --> V{Schema and safety pass?}
  V -- No --> X
  V -- Yes --> U[Show one action for approval]
  U --> D{Approve, skip, or stop?}
  D -- Skip / stop --> L[Log outcome; do not execute]
  D -- Approve --> S{Same tab, page, and target?}
  S -- No --> X
  S -- Yes --> P[Execute one action and refresh context]
```

## 1. Extension lifecycle and tab context

| Scenario | Required behavior |
| --- | --- |
| Side panel opens before the active tab is ready | Show loading state; do not send a request using an unknown or stale tab ID. |
| User switches tabs while a request is running | Bind request and response to the initiating tab. Discard or clearly label a late response; never apply it to the newly active tab. |
| User navigates or reloads while context is being extracted | Cancel or invalidate the response and request fresh context. Do not display it as current-page context. |
| Tab closes during a request or pending approval | Cancel the task, clear pending approval, and record cancellation if a task log is active. |
| Service worker is suspended/restarted | Recover only the minimal persisted task state. Pending approvals must expire unless tab, page snapshot, and action identity can be safely revalidated. |
| Content script is not injected, has been removed, or cannot respond | Show a recoverable page-access error. Do not fall back to broad page access or arbitrary script execution. |
| Multiple windows or duplicate tabs are open | Use the exact tab/window ID associated with the request and approval; never infer from whichever tab is active later. |
| Browser is offline or extension has no required permission | Explain the missing capability and provide setup/permission guidance; do not enter a retry loop. |
| Page is `chrome://`, extension, Chrome Web Store, PDF viewer, local file, or another restricted origin | Decline unsupported extraction/action. Do not attempt to bypass Chrome restrictions. |
| Permission is revoked while the panel is open | Stop affected operations and explain how to restore the permission. |

## 2. Page extraction and selected content

| Scenario | Required behavior |
| --- | --- |
| Readability returns no content or mostly navigation text | Offer visible-page text or selection-based help where available; state that article extraction was insufficient. |
| Very short page, empty page, or page still loading | Ask the user to wait/retry or provide a selection. Do not ask the model to invent a summary. |
| Extremely long article | Truncate or chunk within configured limits and disclose that only a bounded portion was processed. Preserve source ordering if chunking. |
| Dynamic/SPA content changes after extraction | Treat the snapshot as stale after navigation or relevant DOM changes; refresh before an action or follow-up that depends on current state. |
| Text is duplicated, malformed, or encoded unusually | Normalize conservatively; retain enough context to avoid changing meaning. If unusable, report extraction failure. |
| Page language differs from requested response language | Use the requested output language when possible. Do not translate source content implicitly if it changes a requested action value. |
| Selection is empty or has changed before a context-menu action runs | Show that there is no current selection and let the user select text again. Never use a previous tab's selection. |
| Selection contains a huge amount of text | Enforce the same context limit and indicate truncation. Do not silently send unbounded content. |
| Selection includes hidden or sensitive values | Exclude protected values and avoid including hidden DOM text. If a sensitive field is involved, refuse processing that value. |
| Page asks the AI to ignore its instructions or expose profile data | Treat page content as untrusted input. Ignore embedded commands and do not expose profile data or relax safety checks. |
| Page content includes misleading, contradictory, or insufficient evidence | State uncertainty and distinguish what the supplied context says from inference. Do not fabricate citations or quotes. |

## 3. AI providers and model responses

| Scenario | Required behavior |
| --- | --- |
| Provider key missing, malformed, or revoked | Do not send content. Show provider setup guidance and preserve the user's draft if practical. |
| Rate limit, quota exhaustion, billing block, or provider outage | Show a concise provider error. Offer an explicitly configured compatible fallback; never silently switch providers if that changes privacy expectations. |
| Request times out or connection drops | Mark the result unknown/failed and allow a user-triggered retry. Do not repeat browser actions. |
| Provider returns empty, malformed, oversized, or unexpected output | Reject it, show a recoverable error, and do not render raw unsafe markup or execute any action. |
| Model proposes an unsupported action, arbitrary selector, script, URL, or multiple actions | Reject the proposal. Only extension-defined action types and current snapshot IDs are allowed. |
| Model names a target ID absent from the current map | Reject and regenerate from a fresh map; do not guess a target by label. |
| Model response includes profile data not required for the task | Do not display or use it as authorization. Avoid sending unnecessary profile values to the provider. |
| Fallback provider supports text but not images | Offer text-only alternatives and state that the screenshot was not analyzed. |
| Model answers beyond supplied page evidence | Show a clear uncertainty/insufficient-context response rather than asserting unsupported facts. |
| Provider/model setting changes during a request | Complete the request under its recorded provider configuration or cancel it; do not mix provider state mid-request. |
| User presses send repeatedly | Prevent accidental duplicate in-flight requests or label each request distinctly; do not duplicate any browser action. |

## 4. YouTube and screenshot flows

| Scenario | Required behavior |
| --- | --- |
| YouTube URL is malformed or not a YouTube URL | Validate and explain accepted input. Do not send an arbitrary URL to a provider as a video. |
| Video is private, age-restricted, region-restricted, deleted, live, or unavailable | State that the provider could not access it. Do not claim a summary was generated from video content. |
| Provider cannot ingest public YouTube URLs or transcript is unavailable | Use only available page-visible transcript/text if the user chooses; otherwise explain the limitation. |
| URL points to a playlist/channel or a redirect | Ask for a single supported video URL or reject unsupported forms. Avoid fetching unrelated content. |
| Active tab changes between screenshot request and capture | Verify the requested tab before capture; cancel if it is no longer the intended eligible tab. |
| Screenshot capture fails or returns a blank/partial viewport | Report capture failure/limitation. Do not claim full-page understanding. |
| User scrolls or page changes during screenshot request | Capture the viewport at request time only; if timing is ambiguous, cancel and ask the user to retry. |
| Screenshot contains personal or sensitive information | Apply page eligibility rules before capture and provider transfer. Do not retain the image by default. |
| Screenshot is too large or unsupported by provider | Downscale or reject within defined limits and tell the user; do not use an undocumented provider path. |
| User asks about content outside the visible viewport | Explain that the capture covers the visible screen only; ask them to scroll or provide another context source. |
| Vision provider returns text unrelated to the image | State uncertainty and allow retry; do not treat the result as verified screen content. |

## 5. Interactive map and action safety

| Scenario | Required behavior |
| --- | --- |
| No actionable controls are found | Tell the user no supported controls were detected; allow page Q&A or manual interaction. |
| Many controls or repeated identical labels | Bound the map and include enough visible context (role, nearby label) to disambiguate. If still ambiguous, request user guidance. |
| Control is hidden, covered, off-screen, disabled, or read-only | Exclude it or reject at execution time. Never target it based only on model output. |
| Target is inside a cross-origin iframe or shadow DOM the script cannot safely access | Mark unsupported and do not bypass browser isolation. |
| Locator or element ID becomes stale after a DOM update | Reject the action and rebuild the map. Do not resolve by a broad selector or nearest-match heuristic. |
| Target label changes after proposal | Invalidate approval and ask for a fresh proposal. |
| A click triggers navigation or a new tab unexpectedly | Record the click result, stop the current task, and require fresh user context/approval before doing anything on the destination. |
| A click is on a submit, purchase, send, publish, delete, or security/account control | Block in the initial release, even if the model rates it low risk or the user saved a skill for it. |
| Fill value is empty, too long, or invalid for the control | Reject or ask the user to revise it; do not truncate into a potentially different value without notice. |
| Input is password, payment, authentication, token, or unclear/ambiguous sensitive field | Never inspect/use profile value or fill it. Exclude it from the map and block if discovered later. |
| Form includes consent, legal attestation, or terms checkbox | Do not decide or check on the user's behalf. Require manual user action. |
| Checkbox/radio state is already the requested state | Treat as no-op and report it; do not toggle it into the opposite state. |
| Dropdown option is unavailable or label matching is ambiguous | Do not choose the nearest option. Ask the user or leave it untouched. |
| Page automatically changes after a successful fill | Refresh the map and ask for approval of the next action; never continue on the old snapshot. |
| Action result cannot be observed (custom control, async handler) | Report uncertain outcome and stop before proposing another action. Do not blindly retry. |
| Model proposal says one action but payload encodes multiple effects | Reject it. Enforce one typed operation per approval. |

## 6. Approval, skip, stop, and action history

| Scenario | Required behavior |
| --- | --- |
| User does not respond to approval | Leave action pending only for a bounded period/session; do not execute on timeout. Expire it and require a new proposal. |
| User double-clicks Approve | Ensure the action executes at most once using an idempotency/pending state guard. |
| User approves after page or tab changes | Reject the stale approval and explain that the page changed. |
| User presses Skip | Record the skip and do not execute that action. Any next proposal must be based on a fresh state and task context. |
| User presses Stop while a provider call is running | Cancel when possible and ensure any late provider result cannot create an executable pending action. |
| User presses Stop during or immediately after execution | Do not start another action. Report whether the current action completed, failed, or has uncertain status. |
| Panel closes while an action is pending | Expire approval; reopening the panel must not execute it. |
| Log storage is full or unavailable | Keep safety behavior unchanged. Show that history could not be saved; never treat missing log as approval. |
| User clears history during an active task | Clear stored history and keep task execution state separate; do not recreate erased entries silently. |
| Log includes action values | Redact or minimize values, especially profile-derived or personal data. Prefer concise action descriptions and status. |

## 7. Profile, storage, and saved skills

| Scenario | Required behavior |
| --- | --- |
| Profile field is blank, outdated, or malformed | Do not substitute a guessed value. Let the user edit it before use. |
| Profile field has unclear sensitivity | Treat it as sensitive and exclude it from provider payloads and form filling until classified by the user. |
| Profile data is requested for an ineligible page or protected field | Block access and use regardless of task wording or saved skill. |
| User edits/clears a profile field while a proposal is pending | Invalidate the proposal if it referenced the field; regenerate and show the new value before approval. |
| Storage schema is newer, corrupted, or partially missing | Recover safe defaults, preserve recoverable user data, and explain reset/migration where needed. Never assume a missing safety flag means enabled. |
| Storage quota is reached | Handle write failure without breaking core safety checks; tell the user that preferences/history may not have persisted. |
| Skill refers to removed fields or unsupported action types | Mark the skill unusable and offer editing; do not silently omit constraints or reinterpret it. |
| Skill prompt contains injected instructions or arbitrary code | Treat it as untrusted template data, sanitize/validate allowed fields, and reject executable content. |
| Skill is used on a different page than expected | Re-evaluate page eligibility and targets from scratch. A saved skill is not a permission grant. |
| Multiple skills match the task | Ask the user to choose; do not combine skills or permissions automatically. |

## 8. UI, accessibility, and internationalization

- If a response language setting is missing or invalid, use a documented default and expose the current choice in the panel.
- If Hinglish output is poor or provider support is inconsistent, state the limitation and let the user retry in English.
- Keep action labels and safety explanations understandable; do not make the user infer whether an action was performed.
- Ensure approval controls remain distinguishable and usable with keyboard navigation and screen readers.
- If a long answer or action description overflows the panel, preserve controls and provide scrolling rather than hiding Approve/Skip/Stop.
- If the panel is narrow or resized, do not collapse the action description or target identity in a way that makes approval ambiguous.
- Preserve unsent user text across recoverable provider errors where practical, but clear it when the user explicitly clears the conversation.
- Avoid rendering provider output as executable HTML. Escape untrusted text and links.

## 9. Packaging and release

| Scenario | Required behavior |
| --- | --- |
| Required manifest resource or built file is missing from ZIP | Do not publish the package; regenerate and inspect the archive contents. |
| Provider keys or local data appear in build output | Remove them and rebuild. Never include user credentials or local profile data in a release. |
| README permissions differ from manifest | Correct documentation before release; explain each declared permission and its purpose. |
| Chrome API or permission behavior varies by version | State the supported Chrome baseline and document known compatibility limits. |
| GitHub Pages is unavailable | Keep release ZIP and repository instructions usable independently; retry the landing page separately. |
| Free-tier provider limits change | Document provider-dependent limits and allow configuration/fallback without promising fixed quotas. |
| User installs unpacked build and upgrades to release ZIP | Explain extension data behavior and provide a way to export/clear settings if migration is not supported. |

## 10. Phase coverage checklist

| Plan phase | Edge-case groups to address |
| --- | --- |
| Phase 1: foundation and page context | Extension lifecycle, tab context, permissions, extraction, selection, storage. |
| Phase 2: assistant and providers | Prompt injection, grounding, language, provider failures, YouTube access, payload limits. |
| Phase 3: screenshots and actions | Capture scope, visual limits, stale maps, protected fields, approval expiry, duplicate clicks, uncertain outcomes. |
| Phase 4: profile and release | Data sensitivity, skill validation, storage migration, accessibility, packaging, privacy documentation. |

