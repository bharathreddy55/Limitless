# Limitless web and Android quality audit

Initial assessment of commit `edc83f0`, 5 December 2026. The inventory and baseline below were recorded before product edits.

## Reconnaissance and screen inventory

| Surface | Primary actions and implementation | Baseline evidence |
| --- | --- | --- |
| Web entry, phone, code, password | Vite SPA at `/`, country selector and native validation, in-memory mtcute session, busy/status/alert, retry and start over | Chrome sign-in, tab order and configuration failure exercised. Challenge states inspected in SavedMessages. |
| Android first use and resume | Same React screens inside Capacitor BridgeActivity. Setup document import, resume/forget, SessionVault and device plugin. Single-activity configuration changes, internet permission, non-exported file provider, system share and save | Mock bridge setup exercised. SDK 24 minimum, target 36. No attached device or configured AVD. |
| Telegram album home and nested albums | Account-linked folders and archived subgroup peers in IndexedDB, album picker, photo queue, new child, subgroup repair, breadcrumb-style back button, Saved Messages entry | TelegramAlbums, SubgroupSettings, saved-client and storage inspected. Album UI opens first. |
| Chat, search, preview and transfers | SavedMessages controls pagination, filter, tags, selection, history and reconnect. LinkedSearch handles peer-labelled results. SavedDetails handles previews, original comparison and downloads. BatchDownload offers ZIP and individual originals with pause/retry. Upload queue supports renaming and acknowledged parts. | Source review. Historical live pilot and separate desktop/Android results are in TELEGRAM_TEST.md and testingpendind.md. |
| Organization and recovery | SavedOrganization, index-backup and encrypted-index implement export, passphrase, restore preview, merge and retry | Source review. Account-scoped record keys and backup validation are part of the restore boundary. |
| Local gallery, albums, files and favorites | App state drives destinations at the same URL. Gallery renders timeline, tiles, folder grid and table. File details, move, favorite, remove confirmation, viewer arrows, settings and new album use a shared native HTML dialog. Browser storage holds file blobs and preferences. | Chrome exercised local library navigation and creation. Initial library reads all files and seeds seven demo photos on first use. |
| Lab and production pilot | Separate development HTML entries for environment-specific sign-in, sample upload, verification and logout | Source and packaging tests. Excluded from shipping web build. iOS outside current device scope. |

React 19, TypeScript 5.9, Vite 7, Capacitor 8, mtcute 0.32, libphonenumber-js, Lucide and zip.js. State lives in component hooks and IndexedDB. The Preview configuration endpoint checks deployment, method and origin. Native builds use device configuration. Shared CSS uses light/dark semantic colors, responsive grids, a rail that becomes bottom navigation, reduced motion, bottom-sheet dialogs on phones and safe-area padding. Node tests exercise endpoint/asset isolation and Playwright runs Chromium against a local Vite preview.

## Initial issue register and roadmap

| ID / priority | Screen, evidence and user impact | Remediation and acceptance benchmark |
| --- | --- | --- |
| UI-01 P1 | Cold sign-in loads 270,446 + 1,459,793 decoded script bytes before interaction. Telegram transport is imported through the screen's static dependency graph. | Load the network client on demand. Measure actual entry requests again. |
| UI-02 P2 | At 320 × 640 the primary sign-in action ends at y=690. The promotional panel precedes the task on mobile, including password and setup screens. | Give the form first use of the viewport. Keep the visual for wider screens. |
| UI-03 P2 | The light input outline uses #a7afc5 on white. A user relying on the outline has difficulty locating fields. Several touch controls are 44 CSS px or smaller. | Increase field boundary contrast and touch size. Retest narrow screens and native font scaling separately. |
| UI-04 P2 | Album cards say “0 subgroups” for an album containing its own photos. An aria-label replaces visible contents and hides the organizational context. | Describe known child albums, subgroups and photo collections. Expose context as an accessible description. |
| UI-05 P2 | Refresh, reconnect and sign-out compete with creation and search in each album header. On a phone actions consume several rows before content. | Keep frequent actions near content. Group occasional account commands behind a keyboard-operable disclosure. |
| UI-06 P2 | Telegram's code and password forms replace the previous form with no focus handoff. | Focus the next credential field when its challenge appears. Preserve ordinary tab order on initial load. |
| UI-07 P2 | A rejected lazy workspace import has a Suspense loading state and no error boundary. A missing asset can take down the application. | Provide local recovery and a reload action on chunk failure. |
| UI-08 P2 | Local library initialization waits for demo photo requests before rendering sign-in. Storage reads all file records. Large-library cost is unmeasured. | Separate first-run sample initialization from sign-in in a measured storage change. Preserve existing local libraries. |
| UI-09 P2 | Android system Back is delegated to the host while album navigation is React state. TalkBack, IME, rotation, system bars and task restoration lack current device evidence. | Test real Back at each depth and during transfers before choosing a history/lifecycle change. |
| UI-10 P3 | Shared SavedMessages component owns authentication, album state, transfer state and rendering. Changes have a broad regression surface. | Extract bounded components at verified interaction boundaries. Keep session and queue ownership stable. |

Implementation order is entry reliability and transport, mobile sign-in, album navigation and accessibility, then automated regressions and native release checks. Retain the existing photo-first local gallery and desktop image, one primary action per context, semantic palette and Lucide icons. Use the existing table for file comparison, grid for album discovery, inline alerts for recoverable errors and modal dialogs for bounded tasks. Apply consistent field and touch tokens across both themes.

The baseline production-build smoke test passed. At all nine requested widths sign-in had no document overflow. At heights of 640 px, submit bottom was 690, 608, 608, 585, 615, 499, 503, 505 and 510 respectively. These are local Chrome layout measurements. [WCAG reflow guidance](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) and [Android accessibility guidance](https://developer.android.com/guide/topics/ui/accessibility/apps) inform the checks.

## Implementation and verification · 6 December 2026

| Issue | Implemented change and retest |
| --- | --- |
| UI-01 | Deferred the Telegram client constructor until a configured connection is requested. The remaining transport chunk is 1.21 MB decoded (282 kB gzip). Initial entry and screen scripts together fell from 1.73 MB to 0.53 MB decoded. Local configuration errors still render and mock authentication passes. |
| UI-02 | Desktop keeps the lake photograph alongside the form. On narrower screens the form leads and the photograph is not requested. At 320 × 640 the submit button moved from y=690 to y=512 in Chrome. |
| UI-03 | Strengthened field outlines in both themes, added summary focus styling and a 48 CSS px coarse-pointer token for common controls. Automated sign-in accessibility score was 100/100. Full conformance, zoom, native target and TalkBack checks remain open. |
| UI-04 | Album cards now describe child albums, subgroups and linked photo libraries. Their accessible descriptions supplement the album name. Mock three-level photo upload/download and accessible-description lookup passed. |
| UI-05 | Grouped reconnect and sign-out under Account. Tested keyboard disclosure, reconnect and sign-out with the local Telegram fixture. |
| UI-06 | Focus moves to the code or password when that step opens. Password managers can identify the current-password field. Mock wrong-code, correct-code and two-step transitions passed. |
| UI-07 | A Telegram render/load failure offers reload and a path into the local library. Aborted the screen chunk in Chrome and Edge and successfully opened the local gallery. |
| UI-08 | The entry reads folders and theme. Local blobs and first-use sample photos load on demand when the gallery opens. A transaction guards sample writes across tabs, existing initialized databases skip seeding and local loading has a retry state. A changed favorite survived reload and gallery reopening without a repeat sample fetch. Large-library timing remains open. |
| UI-09 | Native release builds and bridge simulation are available. Actual lifecycle, navigation and accessibility behavior needs device testing. |
| UI-10 | A dedicated boundary isolates workspace rendering errors. The broader split of transfer, navigation and authentication ownership remains open. |

### Test evidence

| ID | Conditions, action and expected result | Actual result |
| --- | --- | --- |
| WEB-01 | Fresh production-build preview. Change viewport through 320, 375, 390, 430, 768, 1024, 1280, 1440 and 1920 CSS px. Open sign-in, gallery, files, favorites, albums and creation dialog. Expect no document overflow. | Passed in Chrome and Edge. Both are Chromium browsers. A 64-character connected album name also passed the nine-width check in mock Chrome. |
| WEB-02 | Submit an empty phone number, tab from country to phone, trigger a configuration failure, switch to local storage, try a whitespace-only album name, select dark theme, dismiss dialogs with Escape and search for special characters. | Passed in both browsers. The initial test matched two legitimate Clear search controls; scoping it to the header fixed the test. |
| WEB-03 | Abort the workspace JS request. Expect a recovery screen, then enter the local library. Request a cross-origin or ineligible configuration and inspect release assets. | Recovery and endpoint/build tests passed in both final runs (3/3 each). An earlier asset scan overlapped the APK rebuild and saw an empty dist directory. Reran against the completed build. |
| TG-01 | Against a mock account, reject an incorrect code, accept a valid one, require a password, reconnect and sign out. | Passed. Focus reached both credential inputs. No production account used. |
| TG-02 | Create three levels, reject a non-photo, rename, simulate archive failure, retry, reuse the group, reopen photos after moving between levels, export the backup and compare downloaded original bytes. | Passed. Only the intended chats received uploads, and all three photo links were present in the backup. |
| PERF-01 | Lighthouse 12.8.2 mobile on a loopback production build, fresh storage. Repeat after deferring gallery samples. | Performance 70 → 98, LCP 9.60 → 2.08 s, total blocking time 256 → 83 ms, CLS 0 in both. Final mobile trace requested six resources and zero demo images. These are individual lab runs; field INP and device performance remain unmeasured. |
| TG-03 | Revoke a mock session, reconnect as a different account, restore organization with two accounts, retry transfers, inspect ZIP entries and save originals individually. | Full local regression passed, including account isolation and cleanup of the simulated Android saved sign-in. |
| AND-01 | Check device inventory and release build separately. | ADB returned no devices and the emulator returned no configured AVD. Bridge simulation exercised setup and local navigation. Real Android release verification remains pending. |

### Product assessment

| Category | Score / 10 | Evidence and limit |
| --- | --- | --- |
| Visual design | 8 | Inspected phone entry and measured responsive layouts. Album cards prioritize destination and contents. Authenticated states still need broader visual review. |
| UX | 8 | Mocked account and nested upload journeys and both local navigation paths passed. Hardware Back remains a release question. |
| Responsiveness | 8 | Nine-width matrix in two Chromium browsers. Native font scale and additional browser engines remain open. |
| Accessibility | 7 | Observable labels, focus transitions, keyboard controls and sign-in Lighthouse checks passed. Product-wide AA and screen-reader coverage are incomplete. |
| Frontend architecture | 7 | Deferred heavy dependencies and isolated workspace failure. SavedMessages still owns several workflows. |
| Android implementation | Unscored | A signed build and bridge checks cannot establish real lifecycle, usability or performance. |
| Performance | 8 for mobile web entry | One final local Lighthouse run. No field distribution or native measurements. |
| Functional reliability | 8 for exercised web paths | Repeated storage, authentication, recovery and original-file checks passed with local fixtures. |
| Security | Unscored | Endpoint eligibility and release-asset checks passed. This was a bounded defensive review. |
| Overall | 8 for protected web beta | Broad release readiness depends on accessibility, browser-engine, device and real transfer evidence. |

**Release decision.** Ship to the protected web beta and distribute the signed Android build to existing testers. Hold public release until the hardware Back, TalkBack, native upgrade and live transfer checks pass. The next engineering priority is measuring large libraries and separating transfer ownership from navigation before extending the workspace. The manual matrix is in [testingpendind.md](testingpendind.md).
