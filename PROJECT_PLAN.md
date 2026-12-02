# Limitless project plan

**Status** — Phase 1 is implemented. The core Phase 2 workflows passed on desktop web and a real Android phone against Telegram's Test Server. Android also passed network recovery with a 256 KiB file. The production-account pilot is complete. Sign-in, the 64 KiB checksum round trip, reconnect to the same account and message, and sign-out passed. iOS work is deferred. [Test record](TELEGRAM_TEST.md#verification-record)

**Release outcome** — On the web, Android, and iOS, a user can connect their own Telegram account, browse Saved Messages, upload and retrieve a file, and organize files into folders. Export and import let users recover their organization after clearing site data or reinstalling an app. The web version ships first.

**Working assumptions** — Start at ₹0 using an existing computer, internet connection, and Telegram account. Target personal use first, then an invite-only beta. Use an original interface. Start the web app with TypeScript, React, Vite, and IndexedDB. Evaluate Capacitor to reuse the React interface and core file logic in both mobile apps. Confirm the Telegram client library and mobile runtime in Phase 2 based on compatibility, licensing, maintenance, and transfer behavior.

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

Phase 2 work continues on web and Android. The iOS checks and Phase 6 are deferred until the project owner resumes them. Web beta testing can start once Phase 4 passes.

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

**Current milestone** — The owner confirmed that [Phase 8 live linked-chat search](TELEGRAM_TEST.md#phase-8-linked-chat-file-search) found same-name files in different subgroups. [Download verification](TELEGRAM_TEST.md#phase-8-download-verification) awaits a live check. The owner reported that [Phase 8 live multi-file uploads](TELEGRAM_TEST.md#phase-8-multi-file-uploads) and [live upload recovery](TELEGRAM_TEST.md#phase-8-resumable-uploads) passed and that the [live download resume test](TELEGRAM_TEST.md#phase-8-resumable-downloads) was completed. The upload recovery and download resume checksums remain independently unverified. [Phase 8 live encrypted backup and restore](TELEGRAM_TEST.md#phase-8-encrypted-organization-backup) passed from the protected web Preview to Android, including rejection of a wrong passphrase. [Phase 7 live beta checks](TELEGRAM_TEST.md#phase-7-private-web-beta) passed on the protected Preview for Telegram sign-in, same-account backup restore, a SHA-256-verified subgroup file transfer, and sign-out. The Phase 5 Android debug app passed [real-phone testing](TELEGRAM_TEST.md#phase-5-android-app), and [Phase 4 live index recovery](TELEGRAM_TEST.md#phase-4-organization-and-recovery) passed for same-account restore without duplicates.
