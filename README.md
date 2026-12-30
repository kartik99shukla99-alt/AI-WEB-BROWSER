# Sahayak

Sahayak is a Chrome Manifest V3 side-panel assistant. It reads supported pages when requested and helps users understand page content and take browser actions with approval.

**Project landing page:** [Sahayak on GitHub Pages](https://kartik99shukla99-alt.github.io/AI-WEB-BROWSER/) · [Landing page source](docs/index.html) · [GitHub repository](https://github.com/kartik99shukla99-alt/AI-WEB-BROWSER)

The side panel has a dark-purple navigation drawer that opens over the lavender workspace. When closed, it leaves the full workspace width available, including in narrow Chrome side panels. The drawer links to Chat, Browser Actions, Summarize, Profile, Skills, and Settings.

## Project structure

- `src/background/` coordinates browser requests, safety checks, and AI providers.
- `src/content/` reads visible page context and safely maps or acts on page controls.
- `src/shared/` contains message, page-guard, and personalization rules used across the extension.
- `src/sidepanel/app.js` holds shared UI state and page context. `src/sidepanel/app/` separates profile, browser actions, panel events, account sync, and startup.
- `practice/`, `test/`, `docs/`, and `scripts/` contain the local safety fixture, automated checks, project docs, and build/release helpers.

## Features

- Summarize a supported page and ask follow-up questions grounded in its content.
- Explain the current page in simple language from the Chat quick tasks.
- Choose English or Hinglish responses.
- Explain, translate, or draft from selected page text.
- Ask Gemini about the visible screen or a user-selected screenshot area.
- Summarize supported public YouTube videos with Gemini.
- Scan visible page controls into a numbered list with temporary page badges; select multiple targets and request a one-step-at-a-time plan. Each action needs approval, and Submit, Pay, or Send actions also need a second confirmation.
- By default, allow browser actions on regular supported websites. Optionally turn on **Restrict agent to allowlisted origins** to limit actions to localhost, 127.0.0.1, and exact origins you add. Sensitive URLs and protected fields stay blocked either way.
- Save optional profile fields and declarative skills locally in the current Chrome profile.
- Sign in with Google and optionally sync profile, saved skills, and non-secret provider/model choices through Firebase. API keys stay on each device.
- Review a local history of proposed and performed actions.

The **Ask about this screen** quick task in Chat prepares a screenshot question in the single message box. Edit it and choose **Screen**, or use **+** to select a screen area first. The paperclip in Chat opens a file picker for TXT, MD, CSV, JSON, HTML, XML, and LOG files (up to 1 MB); up to 12,000 characters are included with the next question. To attach selected page text, use **Attach to chat** in the selected-text card. Attachments are sent to the selected AI provider only when you send the question.

Chat also has a microphone button. On first use, Chrome opens a Sahayak permission tab because the side panel cannot reliably show the initial microphone prompt. Allow microphone access there, return to the panel, and tap the microphone again. Chrome speech recognition may process audio online; Sahayak places the resulting transcript in the composer for review. **Send** asks about the page, while **Use this request in Browser Actions** copies it into the existing planner. Voice input never approves or runs an action.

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

When you navigate to a different website while the side panel is open, Chrome may revoke temporary page access. If Chrome blocks reading, the page card shows **Allow Sahayak to read this site** and **Not now**. This works for news, education, and other regular websites. Choose Allow to open Chrome's site-access prompt; Sahayak reads the page only after you grant access. Sahayak requests access only for the current site, not every website at install time. Chrome internal pages and Chrome Web Store pages cannot be granted to extensions.

The content script is injected when Sahayak requests page context. Chrome internal pages and the Chrome Web Store are restricted and cannot be read. To use selected-text actions, select text on a page, right-click, and choose **Ask Sahayak about selection**.

## Project landing page

The landing page source is [`docs/index.html`](docs/index.html). GitHub Pages is configured to deploy the `docs/` folder through [`.github/workflows/pages.yml`](.github/workflows/pages.yml).

The public URL is [https://kartik99shukla99-alt.github.io/AI-WEB-BROWSER/](https://kartik99shukla99-alt.github.io/AI-WEB-BROWSER/). For the first deployment, open **Repository Settings → Pages** and select **GitHub Actions** as the build and deployment source. After the workflow runs, the URL is available directly from the Pages settings and the workflow deployment summary.

To preview the page without GitHub Pages, open `docs/index.html` in a browser.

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

Voice recognition is provided by Chrome and may use an online recognition service. Review the transcript before sending it to an AI provider or using it to prepare a browser-action plan. Voice capture itself does not persist the transcript in extension storage.

## Google account and cross-device sync setup

The Account page uses Google OAuth and Firebase Authentication plus Cloud Firestore. Sign-in is unavailable until the project identifiers are configured. To enable it:

1. Create a Firebase project, enable **Authentication → Google**, and create a Cloud Firestore database.
2. Register a Google OAuth client for the Chrome extension ID `bmanhlhhockbokamcbmcfefckdifnokj`. The manifest contains a public key so unpacked and ZIP installs use the same ID. The OAuth redirect URL is `https://bmanhlhhockbokamcbmcfefckdifnokj.chromiumapp.org/sahayak-auth`.
3. In Firebase Authentication settings, add `chrome-extension://bmanhlhhockbokamcbmcfefckdifnokj` to **Authorized domains** and configure the Google provider with the OAuth client.
4. Copy the Firebase Web API key, Firebase project ID, and Google OAuth client ID into `src/sidepanel/cloud-config.js`. These are public project identifiers; never put a service-account private key in the extension.
5. Deploy [`firestore.rules`](firestore.rules) to the Firebase project's Firestore Rules tab before enabling sync. The rules restrict the account document to its signed-in owner.
6. Reload Sahayak in `chrome://extensions`, open **Account**, sign in, then choose **Enable sync**. If cloud data already exists, choose whether this device or the cloud copy should be used.

Sync covers the local profile, saved skills, response language, provider selection, model names, and fallback preference. Gemini and Groq API keys stay in `chrome.storage.local` and must be entered separately on each device. Sync remains off until enabled. When enabled, local edits sync while the current Chrome session is signed in; after restarting Chrome, sign in again and use **Sync now** to choose the copy to apply. Sign out and **Delete my cloud data** are available in Account; deleting cloud data does not clear local data.

The OAuth and Firebase values are intentionally blank in `src/sidepanel/cloud-config.js` until the project owner configures them. Google sign-in therefore shows a setup message until those values and Firestore rules are installed.

Profile fields stay local unless an enabled saved skill maps a field for a skill the user explicitly runs. That mapped value is included in the provider request for that skill and shown in the proposed-action preview. Action history stores the status, action type, and target label; it does not store field values or page URLs.

## Browser actions

Open **Browser Actions**, describe a task, and review each proposed step. **Approve** performs that step, **Skip** discards it and requests another proposal, and **Stop task** prevents further proposals. Each approval is tied to a page snapshot, tab, and short-lived token. Sahayak rechecks the target before execution.

By default, Browser Actions can run on any regular supported website after Chrome site access. To limit them, turn on **Restrict agent to allowlisted origins** in **Settings → Agent allowlist**; actions will then be limited to localhost, 127.0.0.1, and exact origins you add. Entries must be origins such as `https://example.com`; paths and wildcards are rejected. Removing an origin blocks future scans and proposals there while restriction is on. Sensitive banking, payment, health, identity, sign-in, and protected-field operations remain blocked either way. Page chat and summaries work on regular supported pages regardless of this action setting.

The supported action set includes safe button clicks, same-site links opened in the current tab, non-sensitive text fills, dropdown choices, and eligible checkbox checks or unchecks. Each action needs separate approval; link navigation ends the current task for review. External or new-tab links are informational. Delete, purchase, publish, consent, account or security changes, and protected fields are blocked. Submit, Pay, Send, and submit-type buttons require an additional **Confirm consequential action** click after the normal approval. A persistent **Stop** button remains available in the side-panel header while the agent task is running.

For the local safety fixture, run `npm run practice` and open `http://127.0.0.1:4173/safety.html`. Password, OTP, and card fields should appear as protected; the Submit, Pay, and Send controls should require the extra confirmation. The fixture prevents all actions from sending data.

## Profile and saved skills

Open **Profile** to edit optional name, email, and phone fields. Each field has an enable control and sensitivity label. **Clear profile** removes the stored values. Credentials, passwords, payment information, and government identifiers are not supported.

Open **Skills** to create or edit declarative task templates, set allowed action types, and optionally map a profile field to a visible page field. Skills can be enabled, disabled, run, or cleared. A skill cannot expand its action allowlist or invent a mapped fill value, and every proposed browser action still requires approval.

## Release package

On Windows, run the following command to build and package the extension:

```sh
npm run release:package
```

This creates `sahayak-v<manifest-version>-chrome.zip`, containing the manifest, runtime source files, and built content script. Upload the ZIP to a GitHub Release. Generated ZIP files are ignored by Git.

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
