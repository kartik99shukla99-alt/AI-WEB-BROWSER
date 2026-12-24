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

## Blocked cases

- [ ] Verify Chrome internal pages and sensitive account pages are rejected.
- [ ] Verify password, payment, and other protected fields are absent from the automation map.
- [ ] Verify submit, purchase, delete, publish, consent, and account/security actions are not proposed or executed.
- [ ] Change tabs or navigate after a proposal and verify the approval expires.

## Packaging

- [ ] Run `npm test` and `npm run release:package`.
- [ ] Inspect the generated `sahayak-v<version>-chrome.zip` and load its extracted folder with **Load unpacked**.
- [ ] Replace the placeholder repository links in `docs/index.html` and enable GitHub Pages with GitHub Actions before sharing the landing page.

Record the Chrome version, date, and any failures here before publishing. No manual browser checks are marked complete by the automated test run.
