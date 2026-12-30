# Release verification checklist

Run these checks in desktop Chrome before publishing a GitHub Release. Automated unit tests do not replace the browser interaction checks below.

## Practice page

- [ ] Load the unpacked project after running `npm run build`.
- [ ] Open a regular article and verify page context, summary, follow-up question, and English/Hinglish switching.
- [ ] Ask a screenshot question and verify the response describes only the visible viewport.
- [ ] Open a harmless practice form with name/email text inputs, a dropdown, a checkbox, and a standalone button.
- [ ] Save a test profile value, enable it, create a saved skill mapping it to the practice form, and use the skill.
- [ ] Verify the exact mapped value appears in the pending action preview before approving.
- [ ] Verify each step requires a separate approval, Skip discards one proposal, and Stop ends the task.
- [ ] Verify profile and skill edits, disable controls, and clear controls persist as expected after reopening the side panel.
- [ ] Check the action history shows proposed/approved/performed outcomes without recording field values or page URLs.
- [ ] Run `npm run practice`, open `http://127.0.0.1:4173/safety.html`, and verify password, OTP, and card fields are marked protected while the plain note remains usable.
- [ ] Verify Submit, Pay, and Send show an extra confirmation after the standard approval; Skip and the persistent header Stop cancel them without triggering the fixture.
- [ ] Verify browser actions work on a regular public origin by default after Chrome site access.
- [ ] Revoke Sahayak's access to a regular test site, scan it, and verify the shared **Allow / Not now** prompt appears instead of an empty map or script error.
- [ ] Choose **Not now** and verify the page remains unread; then choose **Allow**, accept Chrome's site prompt, refresh context, and scan successfully.
- [ ] Repeat the site-access flow on ordinary news and education sites; verify the prompt is not category-specific.
- [ ] Turn on **Restrict agent to allowlisted origins**; verify an unlisted origin is blocked, adding that exact origin permits actions, and removing it blocks future scans and proposals.
- [ ] Verify a sensitive bank/payment/login origin remains blocked even if a stored allowlist entry is present, in both restriction modes.
- [ ] Verify article summary, chat, and screenshot Q&A still work on a regular supported page regardless of the agent allowlist setting.

## Blocked cases

- [ ] Verify Chrome internal pages and sensitive account pages are rejected.
- [ ] Verify a sensitive URL blocks page extraction, screenshots, scans, proposals, and execution with a `sensitive_page` status.

## Project landing page

- [ ] Set repository **Settings → Pages → Build and deployment → Source** to **GitHub Actions** on first deployment.
- [ ] Confirm the Pages workflow completes and the landing page loads at `https://kartik99shukla99-alt.github.io/AI-WEB-BROWSER/`.
- [ ] Check both landing-page buttons open the latest release and the GitHub repository.
- [ ] Verify password, payment, and other protected fields are absent from the automation map.
- [ ] Verify submit, purchase, delete, publish, consent, and account/security actions are not proposed or executed.
- [ ] Change tabs or navigate after a proposal and verify the approval expires.

## Packaging

- [ ] Run `npm test` and `npm run release:package`.
- [ ] Inspect the generated `sahayak-v<version>-chrome.zip` and load its extracted folder with **Load unpacked**.
- [ ] Replace the placeholder repository links in `docs/index.html` and enable GitHub Pages with GitHub Actions before sharing the landing page.

Record the Chrome version, date, and any failures here before publishing. No manual browser checks are marked complete by the automated test run.
