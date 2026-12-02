# Limitless project plan

**Status** — Phase 1 is implemented. The core Phase 2 workflows passed on desktop web and a real Android phone against Telegram's Test Server. Android also passed network recovery with a 256 KiB file. The production-account pilot is complete. Sign-in, the 64 KiB checksum round trip, reconnect to the same account and message, and sign-out passed. iOS work is deferred. [Test record](TELEGRAM_TEST.md#verification-record)

**Release outcome** — On the web, Android, and iOS, a user can connect their own Telegram account, browse Saved Messages, upload and retrieve a file, and organize files into folders. Export and import let users recover their organization after clearing site data or reinstalling an app. The web version ships first.

**Working assumptions** — Start at ₹0 using an existing computer, internet connection, and Telegram account. Target personal use first, then an invite-only beta. Use an original interface. Start the web app with TypeScript, React, Vite, and IndexedDB. Evaluate Capacitor to reuse the React interface and core file logic in both mobile apps. Confirm the Telegram client library and mobile runtime in Phase 2 based on compatibility, licensing, maintenance, and transfer behavior.

## Sprint plan

**Baseline as of December 2, 2026.** Web and Android have working beta builds. The next four one-week sprints aim to make both ready for a private release. The full cross-platform release includes two additional iOS engineering sprints once the owner resumes iOS and has access to a Mac and iPhone. Allow a final week for release preparation. These are planning estimates. Tester recruitment, hardware availability, and store review can extend the calendar.

### Sprints 1–5 · Work already delivered

| Sprint | Delivered | Evidence and remaining checks |
| --- | --- | --- |
| 1 · Workspace and library | GitHub workspace and beta branch, responsive gallery, device import, nested albums, search, sorting, previews, favorites, and theme settings. | Implemented in the shared app. Final keyboard, mobile layout, and screen-reader checks are in Sprints 8 and 9. |
| 2 · Telegram sign-in and transfers | One app login with a country-code dropdown, phone number, Telegram code, and a two-step password prompt when required. Saved Messages browsing, upload, download, reconnect, and sign-out. | Core desktop web and real-phone Android workflows passed on Telegram’s Test Server. Android’s 256 KiB network recovery and the 64 KiB production-account pilot passed. Live two-step verification and remote revocation still need evidence. [Test Server and pilot results](TELEGRAM_TEST.md#verification-record) |
| 3 · Subgroups and organization | Creating a Limitless subgroup creates and archives its own private Telegram chat. Nested album assignments, tags, favorites, filters, multi-select organization, duplicate warnings, and backup and restore. The encrypted Telegram backup can restore organization on another device. | Live subgroup creation and a 64 KiB subgroup round trip passed. The fresh-browser restore preserved organization without duplicates. The protected web Preview to Android encrypted restore passed, including wrong-passphrase rejection. [Subgroup test](TELEGRAM_TEST.md#telegram-subgroup-checklist) · [Organization recovery](TELEGRAM_TEST.md#phase-4-organization-and-recovery) · [Encrypted restore](TELEGRAM_TEST.md#phase-8-encrypted-organization-backup) |
| 4 · Android and web beta | Android debug APK with the system picker, Downloads, sharing, and Keystore-backed saved sign-in. Protected Vercel web Preview with preview-scoped configuration. | Overall real-phone Android test passed. The protected web Preview passed sign-in, restore, checksum-verified subgroup transfer, and sign-out. Android’s individual TalkBack and upgrade checks are still open. [Android result](TELEGRAM_TEST.md#phase-5-android-app) · [Web beta result](TELEGRAM_TEST.md#phase-7-private-web-beta) |
| 5 · Batch workflows and recovery | Multi-file uploads with filename edits and add or remove controls, resumable large transfers, in-app SHA-256 comparison, linked-chat filename search, ZIP and separate-file downloads, and batch download recovery. | Desktop web found same-name files as separate results with correct subgroup labels. The owner reported passes for multi-file upload, ZIP, and separate-file downloads. The owner reported upload recovery and download resume, with independent checksums still open. Upload review edits, the in-app comparison, and batch download recovery passed mocked tests and await live evidence. [Upload checks](TELEGRAM_TEST.md#phase-8-multi-file-uploads) · [Search](TELEGRAM_TEST.md#phase-8-linked-chat-file-search) · [Batch downloads](TELEGRAM_TEST.md#phase-8-multi-file-downloads) |

### Sprints 6–12 · Remaining work

| Sprint | Work | Done when |
| --- | --- | --- |
| **6 · Live transfer and search verification** | Test the current protected Preview and Android APK using disposable files. Cover edited names, adding and removing files before upload, SHA-256 match and mismatch, tracked single-file upload and download recovery, and ZIP and originals batch recovery. Exercise a linked subgroup after a Telegram edit, older pages, and a search timeout followed by retry. | Record the build, platform, browser or WebView, file size, expected and actual checksum where applicable, and result. Recovery produces one intended upload or one complete download. Cancellation clears resumable progress as designed. Record bounded file sizes and any failures. [Test record](TELEGRAM_TEST.md) |
| **7 · Account safety and product clarity** | Use two authorized accounts to verify separate files, organization, subgroup links, and backups. Exercise live two-step verification, rejected codes, remote revocation and sign-out. Verify that removing an album assignment leaves the Telegram attachment available and that refreshing reflects source changes. Explain when Limitless creates and archives chats, where data is stored, what backups recover, and how to revoke access. Review client-delivered configuration and mitigate any exposed app credentials using the options Telegram supports. | Account B cannot see or restore Account A’s records. Revocation and sign-out clear session access. Users can distinguish local organization from source attachments. Production credentials, verification codes, and session data are absent from Git, public bundles, and logs. Review the third-party client terms before approving broader access. [Telegram API terms](https://core.telegram.org/api/terms) |
| **8 · Private web release candidate** | Make the build and mocked smoke tests reproducible from Git using a clean install. Check keyboard and narrow-screen navigation, protected sign-in and configuration responses, and recovery on the approved share URL. Write the setup, recovery, support, and rollback instructions. Use the protected Preview as the free personal-use route. | An authorized tester signs in, creates or opens a subgroup, transfers and verifies a file, restores organization, and signs out. A visitor without access cannot open the protected app or configuration. The tagged build has a tested rollback and a stable link for approved testers. |
| **9 · Android release candidate** | Finish real-phone checks for picker, rename and batch actions, encrypted restore, Downloads and sharing, TalkBack, relaunch, low storage, backgrounding, and updates. Prepare a signed private APK and document its setup. If Google Play is approved, prepare the Android App Bundle and schedule any required closed test. | A tester can install, sign in, complete the transfer and recovery workflow, and sign out. A signed release-to-release update preserves organization and behaves correctly with saved sign-in. The upgrade instructions cover backup and restore for existing debug users. |
| **10 · iOS build and device integrations** | Start when the owner resumes iOS and a Mac with compatible Xcode and an iPhone are available. Generate and sign the native project, connect the shared interface, and add Files import, save and share actions, and Keychain-backed saved sign-in. | A build runs on a real iPhone. Telegram sign-in, private subgroup access, a checksum-verified transfer, and sign-out with session cleanup all pass. |
| **11 · iOS parity and release candidate** | Test batch upload and both download formats, pause and retry, linked-chat search, encrypted backup restore, VoiceOver, backgrounding, relaunch, and signed updates. Prepare an approved reviewer access or demo flow if distributing via the App Store. | The iPhone passes the same core workflow and recovery checks as the web and Android candidates. The signed build and its test evidence are ready for the approved distribution route. [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) |
| **12 · Release and handoff** | Run a final cross-platform acceptance pass and cut a versioned GitHub release with build references, setup instructions, privacy disclosures, and a known-issues list. For approved store routes, submit the Android App Bundle and iOS candidate, complete required testing, and track review separately. | Each approved channel has a tested, versioned build available to its intended users. Close issues that block sign-in, transfer integrity, account isolation, restore, or installation. Record remaining lower-priority issues and document support and rollback steps. |

### Release choices and budget

- **Free personal release.** Keep the web app on a protected Vercel Preview and test Android with a directly installed build. Test iOS on an existing or borrowed Mac and your own iPhone with a free Apple developer account when iOS resumes. Free iOS provisioning expires after seven days. Vercel Hobby is for personal or non-commercial use. Its standard protection covers Preview URLs, and direct external access grants are limited. [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Deployment protection](https://vercel.com/docs/deployment-protection) · [External access](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication) · [Apple developer account](https://developer.apple.com/help/account/basics/about-your-developer-account)
- **Store distribution.** Google Play charges US$25 once. Eligible new personal developer accounts require 12 opted-in testers for 14 continuous days before applying for production access. Apple Developer Program membership costs US$99 per year or the local equivalent and enables TestFlight and App Store distribution. Allow external time for verification, testing, and review. [Google Play registration](https://support.google.com/googleplay/android-developer/answer/6112435) · [Google Play closed testing](https://support.google.com/googleplay/android-developer/answer/14151465) · [Apple membership](https://developer.apple.com/programs/)
- **Public web or paid services.** The current configuration endpoint serves approved HTTPS Preview hosts. A public web launch needs its own approval, an onboarding and configuration design, and a host and privacy review. Approve any paid hosting, Mac access, store enrollment, or custom domain before spending.
- **After v1.** Public links with expiry and revocation, team libraries, automatic organization sync, background transfers, and independent storage remain separate projects. Define access, revocation, cost, and release tests before choosing one.

### v1 completion checklist

1. A new tester on each platform signs in, creates or opens a subgroup, finds files across chats, uploads a renamed batch, downloads ZIP and originals, and verifies file integrity.
2. The tester recovers a stopped transfer, restores organization to a fresh profile or another device with the same account, and signs out. Account isolation and revocation checks pass.
3. Web, Android, and iOS have versioned builds on their approved channels and a recorded acceptance result. Web and Android can release privately while iOS is deferred. The full cross-platform checklist closes after real-iPhone acceptance.
4. GitHub contains the release notes, test evidence, supported limits, and recovery instructions. Push completed sprint work and record the build or deployment associated with each live check.

## Original phase roadmap

| Phase | Deliverable | Ready to advance when |
| --- | --- | --- |
| 0 · Workspace and plan | Local Git checkout linked to the supplied GitHub repository, README, and this roadmap. | The checkout and remote are verified and the owner approves Phase 1. |
| 1 · Local file manager | Build an accessible library view using sample files and files the user selects. Support folders, filename search, sorting, favorites, image/PDF previews, and theme preferences. Store metadata in IndexedDB. | A user can add a file, organize it, find it, preview it, and reload the page with organization and preferences intact. Keyboard navigation and the mobile layout work. |
| 2 · Telegram and mobile feasibility | Register our own API ID. Use Telegram's test environment for sign-in and two-step verification. With the owner's authorization, validate the real Saved Messages flow on a small set of disposable files. Run the same transfer on desktop web, Android WebView, and iOS WKWebView. | A retrieved file matches the original by checksum on each tested platform. Reconnecting creates no duplicate listing, and logout clears local session access. Record tested file sizes and device limits. An unavailable device leaves that platform unverified. If Capacitor cannot support reliable transfers, evaluate a native transfer module before committing to it. |
| 3 · Connected personal release | Connect the library to Saved Messages. Map each entry to its Telegram account, chat, and message. Add upload progress, cancellation, safe retries, download, refresh, and an explicit distinction in the UI between removing a folder entry and deleting its source message. | A user can complete the first-release workflow with real files. Interrupt a transfer, retry, then refresh. Verify no duplicate uploads or false success messages, and handle files removed in Telegram. |
| 4 · Organization and recovery | Add nested folders, tags, filters, multi-select actions, duplicate detection, and versioned index export/import. Store the user's folder and tag assignments separately from file contents. | Export, clear site data, reconnect, and restore the index. Reject an index from the wrong account. Explain missing source files and require confirmation before a destructive action. |
| 5 · Android app | Build the Android app on Windows using Android Studio. Integrate the system file picker, Downloads and sharing, and session storage protected by Android Keystore. Produce an APK for local testing. | Install on a real Android device. Sign in, import a file, verify its downloaded checksum, save or share it, recover from an interrupted transfer, and sign out. Check TalkBack and test an app update. |
| 6 · iOS app | Build the iOS app using macOS and Xcode. Integrate the Files picker, save and share actions, and session storage protected by Keychain. Test in the simulator and on a real iPhone. | Exercise the same file workflow and recovery checks as Android. Verify behavior after backgrounding and relaunch, session cleanup on sign-out, and VoiceOver. |
| 7 · Beta and distribution | Deploy the web app over HTTPS on a free host and run a private beta. For mobile, use direct device testing first, then Play Console testing and TestFlight once store accounts and their costs are approved. Prepare store listings, privacy disclosures, and review access. | A tester on each platform can onboard, transfer, recover, and sign out without developer help. Verify account isolation and credential handling. Track store review and approval separately for each platform. |
| 8 · Optional expansion | Choose the next feature from beta feedback. Candidates include encrypted index sync across devices, resumable large transfers, public links with expiry/revocation, and team libraries with access controls. | For each selected feature, document who can access the data, how access is revoked, expected monthly cost, and a testable release condition before building it. |

The phase table and feature notes provide the feature history and acceptance details. The sprint plan sets the remaining release order. Phase 6 remains deferred until the project owner resumes iOS work.

## Phase 8 encrypted organization backups

The first Phase 8 feature lets a user save an encrypted organization backup to their own Telegram Saved Messages and restore it on another device. The device encrypts confirmed subgroup links, album assignments, tags, and favorites with a separate passphrase. The user controls the Telegram copy and can remove it in Saved Messages. Anyone holding a downloaded copy can decrypt it only with the matching passphrase. The feature uses the existing Telegram connection and requires no new paid service.

The release check is to save a backup, open a fresh browser profile or another device with the same Telegram account, and restore its subgroup links and file organization. Check that a wrong passphrase makes no changes and that retrying an interrupted upload produces one snapshot. Restore keeps any existing organization records on the device.

## Phase 8 resumable downloads

An interrupted or paused download keeps complete chunks in memory while its file details stay open. Only the signed-in account can resume its own download. Closing the details or cancelling discards the partial file. The next request verifies the Telegram attachment's identity and size before reusing those bytes. This uses the existing Telegram connection and requires no new paid service.

The release check is to pause or interrupt a multi-chunk Telegram download, resume from a nonzero offset, and verify the saved file's SHA-256. Also check that cancellation restarts from zero and that replacing the attachment discards cached bytes.

## Phase 8 resumable uploads

For files over 10 MiB and up to 100 MiB, an active upload tracks acknowledged Telegram file parts in memory. The upload stays bound to the chosen destination and signed-in account. Limitless sends the message only after the parts are uploaded. Cancelling or dismissing discards local progress, and Telegram expires its temporary parts. This uses the existing Telegram connection and requires no new paid service.

The release check is to interrupt a large upload, retry without resending acknowledged parts, and verify that Telegram receives one file with the original SHA-256. Also check that an expired staging session can restart with the same send ID used for retry protection.

## Phase 8 download verification

Compare a retrieved Telegram file with an original selected from the device. Both SHA-256 hashes are calculated locally, and only someone using the open file details on the device can see the result. Closing the details clears the comparison. No new service or recurring cost is required.

The release check is to compare a downloaded file against its original and against a same-size file with different bytes. Verify the match, mismatch, and that reopening the details clears the previous comparison. Repeat on the protected web Preview and Android.

## Phase 8 multi-file uploads

Select and review multiple files before sending them to the current Telegram chat. Limitless sends one file at a time and keeps the queue in memory while the workspace is open. Telegram controls access to the sent files. The account owner can remove them in Telegram. No additional storage service or recurring cost is required.

The release check is to send three files to one subgroup, interrupt the second, and retry. Verify that each file appears once in the chosen subgroup and that the retry starts with the interrupted file. Repeat selection and sending on Android.

## Phase 8 linked-chat file search

Search filenames across the signed-in account’s Saved Messages and linked private subgroup chats. Limitless reads a page from each chat and matches the filename locally. The user can scan older pages, review the source chat, and open the file. Search results stay in the open workspace and end when the search closes or the account signs out. No additional service or recurring cost is required.

The release check is to find equally named files in two subgroups, find an older result on the next pass, and open each result with the correct source and album. Verify that a failed page can be retried and that searches exclude unrelated chats. Repeat on Android.

## Phase 8 multi-file downloads

Download up to 100 MiB of selected attachments from the current Telegram chat as one ZIP or as separate original files. The signed-in account retrieves each attachment. The device prepares the selected format and holds the downloads while the dialog is open. The user controls saved copies on their device. No additional service or recurring cost is required.

The release check is to download files with the same name, confirm that the archive contains both under distinct names, and compare extracted bytes with their originals. Repeat with **Download originals** and verify that both files can be saved separately with their original contents. Verify that an unavailable file or a cancelled download leaves nothing to save. Repeat saving on Android.

### Batch download recovery

Paused or interrupted batches keep completed files in the open dialog for the signed-in account. Retrying downloads the remaining files. Closing the dialog or cancelling releases the retained copies. The same 100 MiB combined limit applies and no additional service is required.

The release check is to interrupt the second of three files in each format, then verify that retry keeps the first file and completes the selection. Check that cancelling clears the retained data and reopening starts a fresh download.

## Shared core and mobile behavior

- Share file models, library screens, search, folders, tags, and export/import across platforms. Keep file picking, download destinations, share actions, and session storage behind platform-specific interfaces. [Capacitor setup](https://capacitorjs.com/docs/getting-started)
- Start with transfers while the app is open. Test switching networks, backgrounding, low disk space, and transfers interrupted by the OS. Show the actual transfer status and provide a safe retry. Set supported file sizes from real device tests.
- Test index export from web and import on mobile with the same Telegram account. Phase 8 adds encrypted copies that users can save to and restore from Telegram.
- For iOS store review, plan for device features such as importing from Files, saving and sharing downloads, and browsing cached file metadata offline. Apple evaluates apps for utility beyond a repackaged website. [App Review Guidelines, section 4.2](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality)

## Storage and free-tier limits

- **Files** live in the user's Saved Messages or linked private Telegram subgroups. App folders and tags are local metadata. Losing access to the account or deleting a source message can make a file unavailable. An exported index restores organization only. Keep separate copies of irreplaceable files.
- **Browser storage** can be cleared or evicted. Restore the exported index while signed in to the same Telegram account and reload the files in each linked chat. Offline access initially covers cached metadata. Downloading uncached files requires connectivity.
- **Hosting** can start locally, followed by a free static deployment on a provider subdomain. Keep file transfers between the browser and Telegram where the feasibility test confirms this works. Closing the browser or mobile suspension can interrupt transfers. Background processing, independent backups, and public sharing require separate design and cost estimates.
- **Telegram** controls transfer limits, rate limits, and account access. Honor server-specified waits and give the user a clear retry time. Use the user client API for Saved Messages. A bot would require a different workflow. Review [API terms](https://core.telegram.org/api/terms), [application registration](https://core.telegram.org/api/obtaining_api_id), [authorization](https://core.telegram.org/api/auth), and [error handling](https://core.telegram.org/api/errors) before the integration milestone.
- **Spending decision** — Use local tools and free static hosting where feasible. Confirm costs before enrolling in either store or enabling any metered backend, paid storage, custom domain, or monitoring subscription. Review the host's [published limits](https://developers.cloudflare.com/pages/platform/limits/) at deployment time.

## Mobile testing and store costs

| Platform | Free route | Distribution cost and limits |
| --- | --- | --- |
| Android | Build on Windows with Android Studio and test via the emulator or install a debug APK on your own device. | Google Play Console registration is **US$25 one time**. Personal accounts subject to Google's closed testing rule need at least **12 opted-in testers for 14 continuous days** before applying for production access. [Registration](https://support.google.com/googleplay/android-developer/answer/6112435) · [Testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465) |
| iOS | Use an existing or borrowed Mac with Xcode and test on your own iPhone with a free Apple account. Free device provisioning expires after **seven days** and requires rebuilding and reinstalling. | **US$99 per year** for the Apple Developer Program for TestFlight and App Store distribution, or the local price shown at enrollment. Budget separately for Mac or hosted macOS access if needed. [Xcode requirements](https://capacitorjs.com/docs/getting-started/environment-setup) · [Free device testing](https://developer.apple.com/help/account/basics/about-your-developer-account) · [Apple membership](https://developer.apple.com/programs/) |
| Mobile web | Keep using the mobile browser and add the site to the home screen on supported devices. | No store enrollment for the web version. Device integrations and background behavior can differ from the Android and iOS apps. |

## How to run each phase

1. Open a milestone with the phase outcome and acceptance checks above. Split it into issues small enough for one reviewed change each.
2. Work on a feature branch. Keep credentials, login codes, session files, and personal test data out of Git and build logs.
3. Demonstrate the user workflow and record the checks performed, defects, and known limits in the pull request. For Telegram or storage changes, include a failure or recovery case.
4. Close the milestone when its acceptance checks pass. Record any scope or budget decision before starting the next phase.

**Current sprint** — Sprint 9 private Android release preparation has started. The [Android release checklist](TELEGRAM_TEST.md#sprint-9-private-android-release) tracks signing, tester setup, and in-place update checks. Open [Sprint 6 transfer checks](TELEGRAM_TEST.md#sprint-6-live-verification), [Sprint 7 account safety checks](TELEGRAM_TEST.md#sprint-7-account-safety), and [Sprint 8 invited web acceptance](TELEGRAM_TEST.md#sprint-8-private-web-release) carry forward.
