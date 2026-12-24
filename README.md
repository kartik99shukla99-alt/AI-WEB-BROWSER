# Sahayak

Sahayak is a Chrome Manifest V3 side-panel assistant. It reads the current supported page on request and can summarize it, answer page-grounded questions, explain, translate, and draft from selected text. It also supports questions about the visible screen and user-approved browser actions.

## Build and load locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Run `npm run build` to bundle Mozilla Readability into `dist/content.js`.
4. In desktop Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select this project directory.
5. Open a regular website and click the Sahayak toolbar icon.

The content script is injected only after you open Sahayak and request page context. Chrome restricted pages and the Chrome Web Store are not accessible. Right-click selected text and choose **Ask Sahayak about selection** to open the panel with that selection.

## Configure an AI provider

Open **AI provider and API keys** in the panel, choose a provider, enter its key, and save. Sahayak requests optional access only to configured provider API hosts. Keys are stored in `chrome.storage.local` in this Chrome profile; Chrome does not encrypt or sync this storage. Never commit a key to this repository.

- Create a Gemini key in [Google AI Studio](https://aistudio.google.com/app/apikey). Gemini is the default text provider. Text and vision model IDs can be edited in settings.
- A Groq key is optional and text-only. Groq receives page context if selected as provider or enabled as the explicit fallback.
- Public YouTube summaries use Gemini video understanding. Private, unlisted, inaccessible, or unsupported videos may fail; the panel reports provider errors without claiming a summary was made.
- Screenshot questions use the configured Gemini vision model. Leave the area unselected to send the visible viewport, or click **+** and drag over a specific area. Sahayak crops the capture before sending it with the question and does not save the screenshot. Area selections are cleared after use and rejected if the tab, page, or viewport size changes.

For API details see Google's [Gemini text generation](https://ai.google.dev/gemini-api/docs/text-generation) and [video understanding](https://ai.google.dev/gemini-api/docs/video-understanding) guides, and Groq's [chat completion API reference](https://console.groq.com/docs/api-reference).

Page content and selected text are sent to the selected provider only when you request an AI response. Selected-text quick actions send the selected excerpt, not the full page body. Follow-up requests may include a short in-memory conversation history.

## Action mode

Open the **Action** tab, describe a task, and review the proposed next step. **Approve** performs that single step, **Skip** discards it and requests another proposal, and **Stop task** prevents subsequent proposals. Each proposal is bound to a page snapshot, tab, and short-lived approval token. The extension rechecks the target before execution.

The initial action set supports safe standalone button clicks, non-sensitive text fills, dropdown choices, and checking eligible checkboxes. Links, form submission, payment, deletion, publishing, consent, account/security changes, and sensitive pages/fields are blocked. Every action requires individual approval. Action history stores status, action type, and the target label, but not field values or page URLs.

## Local profile and saved skills

Open **Local profile and saved skills** in the Action tab to edit optional name, email, and phone fields. Each field has an enable checkbox and a sensitivity label. Clear profile removes all values. Credentials, passwords, payment information, and government identifiers are not supported.

Saved skills are declarative task templates with an allowed action set and an optional field mapping. Skills can be edited, disabled, run, or cleared. Profile values are resolved locally by the extension worker and are added to a provider request only for an explicitly run skill with an enabled matching mapping. The proposed value is shown for review, and every individual action still requires approval. The model cannot widen the skill's allowed action types or invent a mapped fill value.

## Release and project page

Run `npm run release:package` on Windows to build and create `sahayak-v<manifest-version>-chrome.zip`. Upload that ZIP to a GitHub Release; it contains the manifest, source runtime files, and built content script. The ZIP is ignored by Git so generated archives do not enter normal commits.

The landing page source is [`docs/index.html`](docs/index.html). The workflow in `.github/workflows/pages.yml` deploys the `docs` folder when its files change on `main`. Choose **GitHub Actions** as the Pages build source to publish the project page.

## Development checks

- `npm test` runs unit tests for page safety, provider requests, message validation, and approval flow.
- `npm run build` builds the content script used by Chrome.

If the panel says **Page unavailable** after visiting a Chrome restricted page, return to a regular website and click **Refresh**. Refresh queries the active tab again and clears old page details while it checks access.

Phase 4 manual acceptance still needs to be completed in Chrome before publishing a release: test a practice form, verify a mapped profile fill preview and approval, and check restricted and sensitive cases.
