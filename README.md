# Sahayak

Sahayak is a Chrome Manifest V3 side-panel assistant. It reads supported pages when requested and helps users understand page content and take browser actions with approval.

The side panel has a dark-purple navigation drawer that opens over the lavender workspace. When closed, it leaves the full workspace width available, including in narrow Chrome side panels. The drawer links to Chat, Browser Actions, Summarize, Profile, Skills, and Settings.

## Features

- Summarize a supported page and ask follow-up questions grounded in its content.
- Choose English or Hinglish responses.
- Explain, translate, or draft from selected page text.
- Ask Gemini about the visible screen or a user-selected screenshot area.
- Summarize supported public YouTube videos with Gemini.
- Map visible page controls and request one browser action at a time. Every action needs approval.
- Save optional profile fields and declarative skills locally in the current Chrome profile.
- Review a local history of proposed and performed actions.

The paperclip in Chat opens a file picker for TXT, MD, CSV, JSON, HTML, XML, and LOG files (up to 1 MB); up to 12,000 characters are included with the next question. To attach selected page text, use **Attach to chat** in the selected-text card. Attachments are sent to the selected AI provider only when you send the question. The screenshot **+** button lets you drag-select an area before asking a screenshot question.

## Install and run locally

1. Install Node.js 20 or newer.
2. From the project directory, install dependencies:

   ```sh
   npm install
   ```

3. Build the content script:

   ```sh
   npm run build
   ```

4. In desktop Chrome, open `chrome://extensions` and enable **Developer mode**.
5. Choose **Load unpacked** and select the project directory.
6. Open a regular website and click the Sahayak toolbar icon.

When you navigate to a different website while the side panel is open, Chrome may revoke temporary page access. Click **Refresh page context** in Sahayak and allow access to that site in Chrome when prompted. Sahayak requests access only for the current site; it does not request access to every website at install time.

The content script is injected when Sahayak requests page context. Chrome internal pages and the Chrome Web Store are restricted and cannot be read. To use selected-text actions, select text on a page, right-click, and choose **Ask Sahayak about selection**.

## Configure an AI provider

Open **Settings** from the navigation drawer. Choose a text provider, enter its API key and model settings, then save. Sahayak requests optional access only to the provider hosts it needs.

- Create a Gemini key in [Google AI Studio](https://aistudio.google.com/app/apikey). Gemini is the default text provider. Text and vision model IDs are editable in Settings.
- Groq is an optional text-only provider or fallback. Page context may be sent to Groq when it is selected or fallback is enabled.
- Screenshot questions require a Gemini key and a vision-capable model. Leave the area unselected to send the visible viewport, or click **+** and drag over a specific area. Sahayak crops the capture before sending it with the question. Screenshots are not saved, and an area selection is rejected if the tab, page, or viewport size changes.
- Public YouTube summaries use Gemini video understanding. Private, unlisted, inaccessible, or unsupported videos may fail; Sahayak reports provider errors instead of claiming a summary succeeded.

For provider details, see Google's [Gemini text generation](https://ai.google.dev/gemini-api/docs/text-generation) and [video understanding](https://ai.google.dev/gemini-api/docs/video-understanding) guides, and Groq's [chat completion API reference](https://console.groq.com/docs/api-reference).

## Privacy

API keys are stored in `chrome.storage.local` in the current Chrome profile. Chrome does not encrypt or sync this storage. Never commit API keys to the repository.

Page content and selected text are sent to the selected provider only when a requested feature needs them. Selected-text quick actions send the selected excerpt instead of the full page body. Follow-up requests may include a short in-memory conversation history.

Profile fields stay local unless an enabled saved skill maps a field for a skill the user explicitly runs. That mapped value is included in the provider request for that skill and shown in the proposed-action preview. Action history stores the status, action type, and target label; it does not store field values or page URLs.

## Browser actions

Open **Browser Actions**, describe a task, and review each proposed step. **Approve** performs that step, **Skip** discards it and requests another proposal, and **Stop task** prevents further proposals. Each approval is tied to a page snapshot, tab, and short-lived token. Sahayak rechecks the target before execution.

The supported action set includes safe standalone button clicks, non-sensitive text fills, dropdown choices, and eligible checkboxes. Links, form submission, payment, deletion, publishing, consent, account or security changes, sensitive pages, and protected fields are blocked. Every action needs separate approval.

## Profile and saved skills

Open **Profile** to edit optional name, email, and phone fields. Each field has an enable control and sensitivity label. **Clear profile** removes the stored values. Credentials, passwords, payment information, and government identifiers are not supported.

Open **Skills** to create or edit declarative task templates, set allowed action types, and optionally map a profile field to a visible page field. Skills can be enabled, disabled, run, or cleared. A skill cannot expand its action allowlist or invent a mapped fill value, and every proposed browser action still requires approval.

## Release and project page

On Windows, run the following command to build and package the extension:

```sh
npm run release:package
```

This creates `sahayak-v<manifest-version>-chrome.zip`, containing the manifest, runtime source files, and built content script. Upload the ZIP to a GitHub Release. Generated ZIP files are ignored by Git.

The landing page is [`docs/index.html`](docs/index.html). The [Pages workflow](.github/workflows/pages.yml) deploys the `docs` directory when it changes on `main`. In the repository settings, open **Pages** and choose **GitHub Actions** as the build source.

## Development checks

Run the unit tests:

```sh
npm test
```

Build the extension:

```sh
npm run build
```

## Troubleshooting

If the panel says **Page unavailable** after visiting a restricted Chrome page, return to a regular website and click **Refresh**. Refresh checks the currently active tab and clears old page details while access is checked.

If an AI request fails, confirm the selected provider, API key, model ID, and provider-host permission in **Settings**. Screenshot questions need Gemini vision access; Groq is text-only.

Before publishing a release, complete the manual Chrome checks in [`docs/release-verification.md`](docs/release-verification.md), including the practice form and blocked sensitive or restricted cases.
