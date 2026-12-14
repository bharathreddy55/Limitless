# Limitless manual testing

## Current-build release checks

- [ ] **Large upload rate limit** · During a large album upload, confirm that a Telegram rate limit shows a countdown and that the queue resumes at the current file. Check that previously confirmed files stay confirmed and no duplicates appear.
- [ ] **Save a rate-limited upload** · During a cooldown, choose **Save for later**, close the browser or app after confirmation, and reopen under the same Telegram account. Open the destination album and resume the saved queue. Check that already confirmed files stay skipped and the remaining wait is respected.

- [ ] **Album upload confirmation** · In a disposable Telegram album, upload a small photo and set a cover. Verify that the photo appears once, its original downloads correctly, and the cover syncs to a fresh browser profile. Repeat a photo upload with a temporary connection interruption and resume the transfer.

- [ ] **Album passcodes** · On desktop web and a physical Android device, lock a parent and a separate child album. Check wrong and correct passcodes, hidden cover and file results, leaving and reopening, rename and move, change passcode, and removal.

- [ ] **Video hover** · Hover over a small playable video in a Telegram album. Verify the tile lifts, plays without audio, and stops on pointer exit. Check that sweeping across several videos doesn’t leave a preview playing. Repeat with reduced motion and open a video by tapping on Android.

- [ ] **Album cover sync** · Set a disposable cover on Production, open Limitless in a fresh browser profile with the same account, and confirm it appears without importing a backup. Update it on Android and refresh web, then remove it and verify removal on both. Retry an interrupted cover change and check that the latest cover appears.

- [ ] **Album organization on web and Android** · Move two disposable images from a child album to another parent or nested album. Compare the destination downloads by SHA-256 and check the originals are gone only after successful moves. Check favorites and tags. Interrupt a move and verify any unconfirmed source is kept. Move and rename a nested Telegram album with a cover and a child, then reopen Limitless and confirm the new path, cover, files, and Telegram chat titles.

Record the exact Preview commit or Android build before testing. Preserve historical results separately.

- [ ] **Protected web Preview** · In a disposable profile, sign in to account A, create a disposable album, sign out, and sign in to account B. Check album search, archived imports, and the new-album parent picker for isolation. Sign back in to A and confirm that its album still exists.
- [ ] **Physical Android** · On the APK built from the same commit, verify sign-in, nested album navigation, a disposable upload, a checksum-matched original download, network recovery, and sign-out. Record the Android and WebView versions.
- [ ] **Browser and Android Back** · Open three levels of archived albums, then use browser Back and Forward on web and the system Back gesture on Android. Verify each return lands on the expected parent. Reload the web tab while another is signed in, and confirm the open album returns.
- [ ] **Web to Android backup** · Add a cover and move a disposable album to Deleted albums. Save an encrypted backup from the Preview and restore it on Android using the same account. Check the cover and Deleted albums entry, repeat the restore, and confirm each appears once.
- [ ] **Protected web Preview** · Verify real Telegram sign-in, a thumbnail, a PDF preview, and an original download with the deployed content policy. Test same-profile tab and new-window sharing and sign-out in Chrome, Firefox, and Safari at the same stable Preview address. Where shared workers are unavailable, verify that open windows can still share sign-in through browser tab messaging.

- [ ] In a disposable Telegram album on web and Android, verify **Select images** → **Generate ZIP** includes only the selected originals. Cancel **Delete selection from Telegram** and confirm the originals remain. Confirm deletion of disposable images and check the Telegram chat and photo count. Repeat with **Delete image from Telegram** in the preview menu.

- [ ] On desktop web and Android, open a Telegram image from an album. Confirm the image opens directly and the three-dot button reveals photo actions, including saving the original and editing tags. Close the menu and verify the preview stays open. Use the on-screen arrows and desktop Left and Right keys to move between photos, including across an older-message page. Repeat with a large image that has a Telegram thumbnail.

- [ ] On the protected Preview, compare a parent album’s photo total with its nested Telegram chats. Include an older photo and an image sent as a file. Add a photo and check that the parent, child, and home totals update. Confirm that documents and videos do not increase the photo count.

- [ ] In a Telegram album on Android, choose **Add cover** and select a photo. Check the card and album header, reopen Limitless to confirm the cover persists, then replace it and remove it.

- [ ] On desktop web and a physical Android phone running the updated build, open Telegram albums in light and dark themes. Check card labels and search, then open a deeply nested album and use the breadcrumb to jump to a parent. Verify that file actions are reachable at phone width.

- [ ] On the protected Preview, refresh the album grid and locate **Nandu** and **Prasanna** at their expected paths. Compare each path with its original Telegram chat title. Create two sibling albums under an imported album and another child inside one sibling. Reload and check that the children and original files are still accessible.

- [ ] On the protected Preview, open **2026 → November → Kotitheerdham Temple** and verify its files. Add a photo to a newly created nested album and check in Telegram that the chat title starts with the leaf name, follows with its parents, and ends in `::tgstorage`.

- [ ] In your signed-in web Preview, compare the album grid against your Telegram archive. Open an older group and a nested subgroup, verify an original file, then refresh after changing the archive in Telegram. Confirm a linked chat appears only once.

- [ ] On the protected web Preview, sign in on the stable branch address. Open that same address in a second Chrome tab and a new regular window. Confirm your albums open without another code. Close the original tab, refresh one remaining tab while another stays open, then sign out and confirm all tabs return to the phone form. Check that an Incognito window starts signed out.

Use Telegram accounts you control or that invited testers have authorized. Work in a disposable subgroup and use generated files. Record the platform, app build or Preview commit, device and OS, browser or WebView version, and result. For transfers, log file sizes, expected and actual SHA-256, and retained progress where applicable. Keep phone numbers, verification codes, setup files, passphrases, and sessions out of screenshots and test records.

## Test builds

- **Web** · Open the [protected beta Preview](https://limitless-git-codex-phase-7-web-beta-bharathreddy55s-projects.vercel.app/) and record its deployment or commit.
- **Android** · Use [Beta 24](https://github.com/bharathreddy55/Limitless/releases/download/android-beta-v24/limitless-beta-24.apk) for the current Android checks. Keep older builds for update testing. [Install and migration steps](README.md#build-and-install-the-private-android-beta)
- [ ] **Android Beta 11 navigation** · Install over Beta 10 and confirm the saved session and album organization persist. In portrait, check all four bottom tabs, open a photo and close it with system Back, then go back through nested albums. Open a PDF, return to Limitless, and save the original from the same preview.
- **iOS** · Build and install Limitless from Xcode with your signing team and an iPhone running iOS 17.5 or later. [Build and install steps](README.md#run-the-ios-app)
- **Transfer fixtures** · Reuse the generated A, B, and C files and the local mismatch copy. The [test record](TELEGRAM_TEST.md#sprint-6-live-verification) contains all four expected hashes and byte counts.

## Sprint 6 · Live transfer and search

Desktop web already passed the upload of A, B, and C to GROUP 1, and both batch download modes paused on file 2, retained file 1, and resumed. All three originals and the ZIP were saved. The independently saved A matched the 65,536-byte original by SHA-256. Desktop web also passed linked-chat search for same-name attachments in separate subgroups.

- [ ] **Desktop web** · Compare the saved originals B and C to the manifest. Extract the saved ZIP and verify the three names and hashes.
- [ ] **Desktop web and Android** · Use **Verify download** on A with both the matching original and the same-size mismatch copy. Record the match and mismatch results.
- [ ] **Desktop web and Android** · Rename a staged file, add and remove a file before sending, and verify the resulting order, names, hashes, and one copy of each intended file in Telegram.
- [ ] **Desktop web and Android** · Pause and resume a tracked upload and a single download of B. Repeat after a network interruption. Confirm the final hash and verify that retry creates no duplicate attachment.
- [ ] **Android** · Pause both **Download ZIP** and **Download originals** at file 2 of 3. Confirm one completed file is retained, retry, save the outputs, and compare every file to the manifest.
- [ ] **Desktop web and Android** · Cancel a paused batch and start it again. Confirm it starts from file 1. Check that a network timeout offers a retry and retains completed files.
- [ ] **Desktop web and Android** · Search older pages of linked chats, interrupt a search and choose **Continue search**, and confirm the correct subgroup labels. On Android, include two attachments with the same name in separate subgroups. Edit or replace a disposable attachment in Telegram and verify the change after refresh.
- [ ] **Desktop web and Android** · Record supported file sizes and the outcome near the app's 100 MiB transfer limit on the candidate devices.

## Sprint 7 · Account safety

- [ ] **Protected Preview and Android** · Use a rejected code and then a valid code for an authorized account with two-step verification. Confirm the password prompt and successful sign-in.
- [ ] **Protected Preview and Android** · Sign in with account A, organize a file, and export a backup. In the same app profile, sign out and sign in with account B. Verify A's files, tags, and subgroup links are absent and that A's backup is rejected before a restore preview opens.
- [ ] **Protected Preview and Android** · End the specific Limitless session from another Telegram client and use **Refresh** or **Reconnect**. Confirm the phone sign-in screen appears. Relaunch Android and confirm the saved sign-in is cleared. Separately, verify a temporary network outage preserves access after reconnect.
- [ ] **Protected Preview and Android** · Choose **No album** for a file, then verify the source message remains. Edit a disposable source message in Telegram and check refresh.

## Sprint 8 · Private web candidate

- [ ] In a fresh browser without Vercel access, confirm both the Preview and its `/__limitless/telegram-config` route require Vercel sign-in.
- [ ] With invited Preview access, sign in, create or open a subgroup, upload and verify a disposable file, restore organization, and sign out.
- [ ] Complete the same flow with keyboard navigation and at a narrow viewport. Check focus visibility and that every action remains reachable.
- [ ] Before wider private access, record the deployed commit, the last verified rollback commit, and the tester's result. Review the current [Telegram API terms](https://core.telegram.org/api/terms) for the intended access.

## Sprint 9 · Private Android candidate

- [ ] Export a backup from the debug app, then install beta 1 alongside it. Use the same Telegram account and restore subgroup links, album assignments, tags, and favorites.
- [ ] Upgrade from beta 1 to beta 3 in place. Check saved sign-in and all four restored organization fields, then sign out and confirm the session is cleared after relaunch.
- [ ] Check the picker, **Save to Downloads**, sharing, TalkBack, backgrounding and relaunch during a disposable transfer, and a low-storage failure on a test device. Confirm recovery and a matching download hash.
- [ ] Repeat encrypted restore on the candidate. Check that an incorrect passphrase leaves the preview closed and the correct passphrase restores the expected records without duplicates.

## Sprint 10 · iPhone installation and first transfer

- [ ] Install and launch on a real iPhone. Import the private setup from Files once, then sign in with the Telegram code and two-step password if prompted.
- [ ] Open Saved Messages and a linked subgroup. Choose a disposable 64 KiB file from Files, upload it, download it, and compare its SHA-256 in Limitless and after saving to Files.
- [ ] Save and share a verified file. Check that cancelling either native sheet returns to Limitless and allows a retry. Reopen the saved copy in Files.
- [ ] Force-quit and relaunch, then use **Resume saved sign-in**. Sign out and relaunch again to confirm the app requires phone sign-in and retains the setup.

## Sprint 11 · iPhone parity and upgrade

- [ ] Exercise renamed multi-file uploads, ZIP and originals, pause, retry and cancellation, older-page search, and same-name matches in different subgroups.
- [ ] Restore an encrypted backup created on web or Android. Verify wrong-passphrase rejection, then check subgroup links, album assignments, tags, favorites, and a repeated restore without duplicates.
- [ ] Verify account isolation and remote session revocation as in Sprint 7. Check VoiceOver, landscape and narrow-screen navigation, low available storage, and recovery after backgrounding.
- [ ] Increment the build number and install an update with the same bundle identifier and signing team. Verify organization and saved sign-in survive the upgrade.

## Sprint 12 · Release acceptance

- [ ] Record one full sign-in, search, renamed upload, ZIP and original-file download, integrity check, recovery, restore, and sign-out on each intended release channel. The checks above count if they used the same candidate.
- [ ] Record the exact deployment or build and a verified recovery or rollback path for each channel. For mobile, confirm a backup restores on the reinstated build without losing recent organization.
- [ ] Review open issues, the [storage and recovery limits](PROJECT_PLAN.md#storage-and-free-tier-limits), and distribution approval before sharing builds with more testers. Store-specific checks apply if that channel is approved.

For each result, record `date | sprint/check | platform and build | pass/fail | evidence or issue`.

## December UI release checks · pending

Record the device, Android and WebView versions, viewport or font scale, build, steps and observed result. Preserve existing pass records for older builds.

- [ ] Upgrade to Beta 10 with an existing library. Check saved sign-in, previous album links, tags, favorites and local imports. Open a nested album, add a photo, then verify its downloaded bytes.
- [ ] Enable TalkBack. Follow country, phone, code and password fields. Confirm an album announces its name and contents. Expand Account, reconnect, sign out and verify focus returns to the sign-in form.
- [ ] Exercise system Back with a dialog, keyboard, nested album and active transfer. Rotate, switch apps, then return. Check system bars, reading order, text entry and transfer status.
- [ ] Check a small and a large Android display, increased font/display size, light/dark mode and older supported WebView versions. Verify touch targets and absence of clipping.
- [ ] Measure cold/warm startup, frame jank, memory, CPU, network and battery during a representative photo transfer. Record device and measurement conditions.
- [ ] On the protected Preview, test a real Telegram code, a reconnect and both download formats. Check Safari and Firefox, desktop screen-reader navigation and 200% text scaling.
- [ ] Measure web field LCP, INP and CLS with representative libraries and networks. Record a large local library open and a sustained transfer. iOS app testing remains deferred.

- [ ] Protected web Preview sign-in recovery. Confirm the displayed delivery location matches your Telegram account. If Telegram offers another method, wait for the timer, request one replacement code and verify that the newest code opens your albums. Record the delivery method and result only.
