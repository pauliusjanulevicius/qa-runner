# QA Toolkit · Cross-Browser

Screenshot capture for the **Cross-Browser** tab of QA Toolkit. The toolkit starts the
`Cross-browser screenshots` workflow; GitHub's free machines (for public repositories) take
the screenshots and publish them to the `qa-results` branch; the toolkit compares them.

## What runs where
| Job | Machine | Browsers | Screenshots |
|---|---|---|---|
| Chrome, Edge, Firefox, WebKit | ubuntu-latest | Playwright: Chrome, Edge, Firefox, WebKit (Safari's engine) | Full page, each size |
| Safari + iPhone (macOS) | macos-latest (one machine for both) | Real Safari via safaridriver, then real Mobile Safari in the iPhone Simulator (iPhone 13 mini class, 375×812) | Safari: first screen, each size · iPhone: phone screen |
| Android Chrome (Emulator) | ubuntu-latest | Real Chrome for Android (375×812) | Full page |

Each browser's results are uploaded as soon as they're ready, so the toolkit fills in while the run continues.

Results: `qa-results` branch → `runs/<run id>/<job>.json` + PNGs. The newest 15 runs are kept.

## Files
- `.github/workflows/crossbrowser.yml`: the workflow (started from the toolkit)
- `crossbrowser/capture.mjs`: Chrome / Edge / Firefox / WebKit (Playwright)
- `crossbrowser/android.mjs`, `android.sh`: Android Chrome in the emulator (Playwright Android)
- `crossbrowser/safari.py`: real Safari on macOS (Selenium)
- `crossbrowser/ios.sh`: iPhone Safari in the iOS Simulator
- `crossbrowser/common.mjs`: shared helpers (banner hiding, lazy-load scrolling, checks)
- `crossbrowser/publish.sh`: publishes each job's results (with retries; jobs run in parallel)

## Setup
1. Upload the `crossbrowser` folder to the repository root (Add file → Upload files).
2. Create `.github/workflows/crossbrowser.yml` (Add file → Create new file) and paste the workflow.
3. Create a fine-grained token: only this repository, **Actions: Read and write**, **Contents: Read-only**.
4. In QA Toolkit → Cross-Browser → Setup: enter `owner/repo`, branch and the token, then Save & test.

## Notes
- The repository must be public for the machines to be free. Screenshots in `qa-results` are public too.
- The machines can't reach `localhost` or private networks; compare public URLs.
- You can also start a run manually: Actions → Cross-browser screenshots → Run workflow.
