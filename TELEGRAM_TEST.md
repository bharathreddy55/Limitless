# Phase 2 Telegram test lab

See [testingpendind.md](testingpendind.md) for the current manual acceptance checklist across all release sprints. This file preserves the observed results and fixture hashes.

The browser candidate is `@mtcute/web` 0.32.8 (MIT). It supports MTProto over WebSockets and browser cryptography. The test page uses memory-only session storage and connects to Telegram's test network. It checks the server's test-mode flag before signing in. The lab is served by the local development server and is excluded from the production build. [Client documentation](https://mtcute.dev/guide/) · [Telegram test accounts](https://core.telegram.org/api/auth#test-accounts)

## Run the web test

1. Get the project's API ID and hash through [Telegram API development tools](https://my.telegram.org/apps). Enter them directly in the local lab form. Keep the hash out of chat, screenshots, Git, and logs. [Telegram API registration](https://core.telegram.org/api/obtaining_api_id)
2. Run `npm run dev` inside Limitless and open `/telegram-lab.html` on the printed loopback address, typically `http://127.0.0.1:5173/telegram-lab.html`.
3. Use an account already registered on Telegram's Test Server. Enter its full international phone number with + and its country code. Click **Request test sign-in code** and enter the code Telegram delivers directly in the lab. The lab shows the delivery method returned by Telegram and prompts for a password if two-step verification is enabled. [Official Test Server instructions](https://core.telegram.org/bots/webapps#testing-mini-apps)
4. In **Saved Messages**, refresh the latest page. Upload a generated **64 KiB** file and click **Verify download**. The lab retrieves the exact message and compares its downloaded SHA-256 digest against the original. Repeat at **1 KiB** and **256 KiB** if those sizes pass.
5. Refresh after uploading and run **Reconnect and compare**. The test should return the same latest page of file IDs without duplicates. To check pagination, upload at least six test files and use **Load older**. The two pages should show distinct IDs.
6. Click **Sign out**. Confirm the lab reports that Telegram acknowledged sign-out, clears the test state, and requires fresh credentials. For the revoked-session case, terminate the lab session using a separate session for the same disposable test account and then refresh the lab. Telegram should deny access.

Keep a record of the device, browser or WebView version, sample size, checksum result, and reconnect and sign-out outcomes. The selectable sizes are for feasibility testing. Test servers may wipe test accounts and messages.

## Verification record

The project owner reported a **pass** for the core desktop web and Android workflows on Telegram's Test Server. The Android run used a real phone.

| Check | Desktop web | Android |
| --- | --- | --- |
| Sign-in | Signed in with a registered Test Server account. | Signed in on a real phone. |
| Upload | A generated 64 KiB file appeared in Saved Messages. | A 64 KiB file uploaded to Saved Messages. |
| Download integrity | The downloaded file's SHA-256 matched the original. | The downloaded file's SHA-256 matched the original. |
| Reconnect | The same file appeared without duplicates. | The same file appeared without duplicates. |
| Sign-out | Telegram acknowledged sign-out and Limitless cleared the local session. | Sign-out cleared the local session. |

The project owner also reported a **pass** for Android network recovery on Telegram's Test Server. After connectivity was restored, the 256 KiB test file appeared in Saved Messages. The downloaded file's SHA-256 matched the original, and reconnecting showed no duplicates.

The Phase 2 iOS workflow has no recorded live result. Two-step verification, pagination across multiple pages, remote session revocation, and other file sizes remain unrecorded for this baseline.

### Production account pilot

**Complete.** The project owner's screenshots show a successful production sign-in and one generated 64 KiB upload to Saved Messages (message #6025). The original and downloaded SHA-256 values matched for all 65,536 bytes. The project owner confirmed that reconnect returned to the same account and found the existing message #6025. Telegram confirmed sign-out, and Limitless returned to the sign-in screen with the local session cleared.

## Platform checks

| Target | What to verify | Current state |
| --- | --- | --- |
| Desktop web | Core sign-in, upload, download, reconnect, and sign-out. Follow-up cases cover two-step verification, pagination, and revocation. | **Core workflow passed** with a 64 KiB test file. Follow-up cases remain unrecorded. |
| Android System WebView | Core sign-in, upload, download, reconnect, sign-out, and network recovery. | **Core workflow passed** on a real phone with a 64 KiB file. **Network recovery passed** with a 256 KiB file. |
| iOS WKWebView | Run the same workflow, then check backgrounding and relaunch behavior on an iPhone. | **Deferred.** |
| Production account | Verify one generated 64 KiB file with the account owner's authorization. | **Complete.** Sign-in, upload, download integrity, reconnect to message #6025, and sign-out passed. |

## Run the production-account pilot

With the Limitless development server running, open [Telegram Production Pilot](http://127.0.0.1:5173/telegram-pilot.html). Check the **Production** badge before signing in. Enter the project's API ID and hash, your Telegram phone number, and the code Telegram delivers in the local form.

1. Click **Upload one 64 KiB file**. The pilot creates random bytes and sends the file to your own Saved Messages.
2. Click **Verify download**. The pilot downloads that exact message and displays the original and downloaded SHA-256 values.
3. Click **Reconnect**. The pilot verifies that the same account can still open the same message.
4. Click **Sign out**. Check for Telegram's sign-out confirmation and that the page returns to the sign-in form.

Use the same address and browser profile throughout. The pilot reserves one upload per browser profile and origin before sending. If delivery is unclear, the page shows the generated filename so you can check Saved Messages. The slot stays reserved after a reload or sign-out. Only the generated file's metadata and a derived account check are kept locally. Login details and the session stay in memory. Both this page and the native Test Server lab stay separate from the regular web build.

A local browser test with mocked Telegram responses verified the checksum, reconnect, sign-out, and the one-upload limit across tabs and reloads. See the [live pilot record](#production-account-pilot) for the checks confirmed against Telegram Production.

## Phase 3 connected workspace

Open the main Limitless app with the [local Telegram application configuration](README.md#use-saved-messages-in-limitless) in place. Sign in with your phone number and Telegram code. Live sign-in and transfer verification for this workspace are separate from the completed one-file pilot.

A mocked browser test passed for opening the workspace from the phone-number screen, retrying an invalid code, completing two-step verification when requested, and returning to the phone-number screen after sign-out.

The mocked browser workflow passed pagination, download-byte comparison, album and favorite persistence, cancelling and retrying with the same upload ID, reconnect without duplicates, missing-file handling, and sign-out.

1. Sign in and confirm the first page displays only your Saved Messages attachments. Load older messages and confirm they appear without duplicates.
2. Choose a small disposable file and click **Send to Saved Messages**. Verify the Telegram confirmation, open the file in the workspace, and save the download. Compare its bytes or SHA-256 to the original.
3. Use a disposable file to test cancellation while the upload is in progress. Restore connectivity, click **Retry same transfer**, and refresh. Confirm one source message in Telegram. The retry reuses the same upload ID for the staged file in that tab. If Telegram reports it has already seen the upload ID, refresh to check for delivery.
4. Add a file to a Limitless album, then choose **No album**. Verify the message stays in Telegram. Delete a disposable file directly in Telegram, then check that Limitless reports it missing and drops it when the relevant page is refreshed.
5. Reconnect, then use **Sign out** and verify the sign-in form returns. Reopen with the same account to check local album and favorite metadata. It is stored separately per Telegram account.

### Telegram subgroup checklist

A mocked browser test passed for one-click creation and archiving across multiple albums and subgroups, duplicate prevention, recovery from interrupted setup, separate upload destinations, matching download bytes, changes loaded on refresh, and reopening a subgroup after a fresh sign-in.

**Live one-click setup passed.** The project owner confirmed that **Add subgroup** in Limitless creates and archives the private chat in Telegram.

**Live subgroup transfer passed.** Telegram Production confirmed the upload to the selected subgroup. The 64 KiB download matched the original file's SHA-256 across all 65,536 bytes. Live checks for a second subgroup, isolation from Saved Messages, the direct Telegram link, refresh after Telegram edits, sign-in again, and interrupted setup are still pending.

1. In **Telegram subgroups**, choose an existing album, enter a name, and click **Add subgroup**. Wait for the archive confirmation in Limitless, then check that the named private group appears in Telegram’s **Archived Chats**.
2. Repeat under a different album. Confirm each click creates one archived chat and both appear as separate destinations in Limitless.
3. Send a small disposable file to the first subgroup. Verify the bytes on download and check that the second chat and Saved Messages show their own files. Open the message directly in Telegram from its details.
4. Add or delete a disposable file in Telegram, then refresh the associated subgroup in Limitless. Sign out, sign back in to the same account, and confirm the subgroup opens again.
5. If setup is interrupted, use **Set up chat**, **Find created chat**, or **Archive chat**, as shown. Verify recovery leaves one Telegram group per subgroup.

## Phase 4 organization and recovery

A mocked browser test passed for nested albums, bulk album and tag changes, favorites, tag filtering, duplicate warnings, checking missing files, rejecting another account’s backup, and restoring a linked subgroup and its organization in a fresh browser profile.

**Live recovery passed.** The project owner exported the organization backup, opened a fresh private browser window, and restored it after signing in with the same Telegram account. The subgroup returned, and the test file retained its album assignment, tag, and favorite status. Restoring the same backup again added no duplicate albums or records.

1. Create a child album under an existing album. In the connected workspace, use **Select files** to apply the album, a favorite, and tags to two files. Verify filters find those files.
2. Stage an upload with the same name and size as a loaded file in the selected chat. Verify the possible-duplicate prompt appears. Dismiss the upload after checking the prompt.
3. Export an **Organization backup**. Use a fresh browser profile at the same app address, sign in with the same Telegram account, and restore the backup. Confirm the nested album path, tags, favorites, and subgroup links are available. Importing the same file again should add no duplicate records.
4. Use **Check indexed files in this chat**. If an indexed attachment was already removed in Telegram, verify it is reported as unavailable and the organization record is kept.
5. Try the backup while signed in with another Telegram account you control. The app should reject it before applying any changes.

## Phase 5 Android app

**Real-phone test passed.** The project owner confirmed on November 23, 2026 that the Phase 5 Android app worked on a real phone. This is an overall result. Individual device checklist results were not reported.

The debug APK uses package `app.limitless.mobile`. Use the [Android build instructions](README.md#run-the-android-app) to generate it and the separate private setup file.

A local browser test with a simulated Android bridge passed for setup import, resuming a saved sign-in after reload, passing matching file bytes to the save and share actions, and clearing the session on sign-out. The native Android project compiled and assembled the debug APK.

1. Install the APK, import the setup file with the Android file picker, and sign in to Telegram with a phone number and code. Confirm the Telegram workspace opens.
2. Use **Choose files** to select a disposable file from Android Files. Upload to the intended chat. Download it in Limitless, choose **Save to Downloads**, and compare its SHA-256 with the original. Open **Share** and verify that the intended file can be read by the selected app.
3. Close and reopen Limitless. Choose **Resume saved sign-in** and verify the same library opens. Interrupt a disposable transfer and retry it. Check that it appears once in Telegram.
4. Export an organization backup to Downloads, then choose that file in Limitless and verify the restore preview. Sign out, reopen Limitless, and confirm the app asks for the phone number and code again.
5. Check the sign-in and file actions with TalkBack. Install an updated APK while keeping the app data and confirm the organization and saved sign-in are available.

## Phase 7 private web beta

**Live beta sign-in passed.** The project owner tested the protected Preview for `codex/phase-7-web-beta` after redeploying with branch-scoped Telegram settings. They signed in with the Telegram code and confirmed that Saved Messages opened successfully.

**Live beta backup restore, transfer, and sign-out passed.** The project owner signed in to the protected Preview with the same Telegram account and restored an organization backup. The existing subgroup and tags returned. They uploaded a 64 KiB test file to the restored subgroup, downloaded it through Limitless, and confirmed that sign-out returned to the country-code and phone-number screen. Both copies measured 65,536 bytes and matched SHA-256 `436d4d2110dac086cf3370b77b8b704431a0f35c3a8bd40f74adf4ab02176d77`.

1. Open the generated preview URL in a fresh browser without preview access. Vercel should require authorization before serving either the app or the Telegram configuration endpoint.
2. Open the preview with authorized access. Confirm the country-code and phone-number form loads, then use your own Telegram account to sign in. Verify Saved Messages and one intended subgroup using a disposable file.
3. Export organization from your existing Limitless address and restore it in the preview with the same account. Verify your subgroup link and file organization. Sign out and confirm the session clears.
4. Verify that the configuration endpoint denies a production hostname and cross-origin requests. The published assets should contain no Telegram credentials or private setup file.

## Phase 8 encrypted organization backup

A mocked browser test passed for saving an encrypted copy in Saved Messages, reusing the Telegram upload ID after a lost confirmation, locating the backup through Telegram search, rejecting a wrong passphrase, and restoring organization in a fresh profile.

**Live web-to-Android encrypted backup and restore passed.** On November 24, 2026, the project owner reported saving an encrypted backup from the protected web Preview and opening it on Android with the same Telegram account. The wrong passphrase was rejected and the restore preview stayed closed. With the correct passphrase, the subgroup link and the test file’s album assignment, tags, and favorite status were restored on Android.

1. With an existing Limitless subgroup and tagged file, choose **Organization backup → Encrypted backup in Telegram → Save new backup**. Enter and confirm a new backup passphrase, then save. Verify Telegram Saved Messages shows an encrypted `.ltx` document.
2. On another device or in a fresh browser profile, sign in to the same Telegram account. Choose **Load latest backup**. A wrong passphrase should give an error before changing any organization.
3. Use the correct passphrase, review the backup, and select **Restore backup**. Verify the subgroup link and file’s album, tags, and favorite status. Repeat the restore to check that records written locally remain intact.
4. If saving is interrupted, choose **Retry encrypted upload**. Verify there is only one Telegram copy for that upload.

## Phase 8 resumable downloads

Mocked browser tests passed for pause and timeout recovery from a nonzero offset, an exact match with the original bytes, restart from zero after cancellation or discard, and rejection of a replaced attachment. The project owner reported completing the live resume test. The platform, retained byte count, and downloaded file's SHA-256 remain unverified.

1. Download a disposable file larger than 256 KiB from Saved Messages or a linked subgroup. Pause or interrupt the download once **Pause download** is available. Check that Limitless reports retained bytes.
2. Restore connectivity if needed. Choose **Resume download**, save the file, and compare its SHA-256 with the original.
3. Try **Cancel download** or **Discard partial download** before completion. The next attempt should start from zero.
4. While a download is paused, change the attachment in its Telegram message and attempt to resume. Verify that Limitless discards the partial copy and prompts for a refresh.

## Phase 8 resumable uploads

Mocked browser tests passed for pause and resume without resending acknowledged parts, an exact match with the original downloaded bytes, and restart after staging expiry with the original send ID.

**Live upload recovery passed by owner report.** On December 2, 2026, the project owner confirmed the 32 MiB live upload check was successful. The platform was unspecified and the downloaded copy was unavailable for independent SHA-256 verification.

1. Choose a disposable file over 10 MiB and up to 100 MiB. Start uploading to Saved Messages or an existing subgroup. Pause once **Pause upload** is available.
2. Select **Resume upload**. Confirm the upload continues from its retained progress and that Telegram receives one message in the intended destination. Download the file and compare its SHA-256 with the original.
3. If Telegram expires the staged parts, confirm Limitless prompts for a retry from the beginning and the destination receives only one final message.

## Phase 8 download verification

Mocked browser tests verified both displayed hashes against independently computed SHA-256 values. The comparison accepted matching bytes, detected a one-byte difference in a same-size file, and cleared the result when the file details reopened. A simulated Android bridge also passed the matching-file check. Live verification is pending.

1. Open a Telegram file and choose **Download**. Keep the file details open after the download completes.
2. Open **Verify download** and choose the original file. Verify that both SHA-256 values are displayed and match.
3. Choose a different local file of the same size and verify that the checksums differ. Close and reopen the file details and check that the previous result is cleared.

## Phase 8 multi-file uploads

Mocked browser testing confirmed that one batch stayed in its selected subgroup, stopped at the failed file, retried with that file's original send ID, and finished with one copy of each file. The queue also handled an unconfirmed send after Telegram reported a duplicate ID. The simulated Android flow sent two selected files to Saved Messages.

**Live multi-file uploads passed by owner report.** The project owner confirmed completing the live test successfully. The platform was unspecified.

1. Select a subgroup and choose three disposable files using **Choose files**. Open the upload list and confirm all three names and the chat above the upload panel.
2. Select **Send 3 files** for that chat. Interrupt the second upload. Verify that the first file shows as confirmed and the third is waiting.
3. Restore the connection and select **Resume upload** or **Retry same transfer**. Verify that all three files appear once in the chosen Telegram chat. Repeat selection and uploading with the Android file picker.

### Rename files during upload review

Mocked browser tests verified edited names for a single resumable upload and a batch. The resumed download matched the original bytes. The batch retained the renamed file's send ID on retry and applied a new name to a file still waiting in the queue. A simulated Android upload sent a PNG under its edited name. Live verification is pending.

1. Select a disposable image and document together. Edit both filenames during review, keeping the intended extensions. Confirm that an empty name or a name containing a slash prevents sending.
2. Send the files, then confirm the edited filenames in the selected Telegram chat. Download each file and compare it with the original. Repeat for a single file on Android.
3. Pause and resume a renamed large file. Verify that it keeps the edited name and arrives once.

### Edit the upload selection

Mocked browser tests verified that files could be added to a single selection or batch, that removing files preserved the remaining names and chat, and that excluded files were never sent. Live verification is pending.

1. Select a file and edit its name. Choose **Add more files** and pick two more. Verify that the first name and the destination chat are preserved.
2. Choose **Remove** beside one of the files. Send the remaining files and verify that only those files appear in the selected Telegram chat.

## Phase 8 linked-chat file search

Mocked browser tests found same-name files in distinct linked chats, excluded an unrelated chat, located an older result, and recovered from a timed-out history request. Opening results preserved their source links and albums, and the download matched the selected chat's file. The simulated Android flow found and opened a Saved Messages result.

**Live same-name subgroup search passed on desktop web.** The project owner confirmed that Limitless showed two files with the same name as separate results, each with the correct subgroup label.

1. Put disposable files with the same filename in two linked subgroups. From Saved Messages, open **Search linked chats**, enter part of the filename, and choose **Search**. Verify that each result shows the correct subgroup.
2. Choose **Search older pages** to look beyond the most recent page in each chat. Verify that results from earlier pages remain visible.
3. Open each match. Check the file’s album and Telegram link, then download to verify that each result points to the correct file. Close the file details to return to the same search.
4. Interrupt connectivity during a search. Restore the connection and choose **Continue search** to scan the remaining pages. Repeat the filename search on Android.

## Phase 8 multi-file downloads

Mocked browser tests saved a three-file ZIP and verified its entries and exact contents with an independent extractor. Duplicate names became distinct entries. Oversized selections, missing files, and cancelled downloads produced no saveable archive. The simulated Android bridge received the completed ZIP with its filename and MIME type.

**Live ZIP download passed by owner report.** The project owner confirmed that the ZIP download worked. The platform was unspecified.

Mocked browser tests saved two same-name originals separately and verified their original names and exact bytes. The simulated Android flow saved individual originals and verified that a second save could start when the current one finished.

**Live separate-file downloads passed by owner report.** The project owner confirmed that downloading originals separately worked. The platform was unspecified.

1. Select several attachments in a linked subgroup, including two with the same name. Choose **Download ZIP** and save the result. Extract it, confirm that both same-name files are present under distinct names, and compare the extracted bytes with the originals.
2. Cancel while fetching an attachment. Verify that the dialog closes and that no ZIP is offered. Repeat after deleting a disposable selected attachment in Telegram and check that Limitless identifies the missing file.
3. Select files totaling more than 100 MiB. Check that Limitless explains the limit. On Android, repeat a small download and check the ZIP in **Downloads/Limitless**.
4. Select **Download originals** using the same files. Save the files separately and compare each one's filename and contents with its original. Repeat using **Save to Downloads** on Android.

### Recover an interrupted batch download

Mocked browser tests confirmed that a ZIP retry and an originals resume reused the completed first file. The interrupted file restarted, the saved contents matched the originals, and cancelling caused a fresh batch to fetch the first file again. Live recovery testing is pending.

1. Select three files. Start **Download ZIP** and interrupt the connection on the second file. Check that Limitless reports one retained file. Restore the connection, choose **Retry download**, and verify the ZIP contains all three originals.
2. Repeat using **Download originals**. Use **Pause download** on the second file and choose **Resume download**. Save the completed files and compare their bytes.
3. Pause another batch partway through and choose **Cancel download**. Reopen the download and verify that it starts with the first file.

## Sprint 6 live verification

The December 2, 2026 baseline uses the protected Preview from commit `3121064` and the signed Android debug APK from application commit `da5c463`. The APK SHA-256 is `b5e01f68689438044cf70a2d760fcf905b8e53e22a1faa8751b7495dfbd7cf5a`. Later documentation commits can update the Preview without changing the application. [Protected web Preview](https://limitless-git-codex-phase-7-web-beta-bharathreddy55s-projects.vercel.app/)

The baseline production build and mocked browser regressions passed. The browser run covered ZIP retry, original-file pause and resume, reuse of completed files, cancellation, byte comparisons, and the simulated Android save path. The Android APK signature and all four test kit checksums were independently verified.

Use one disposable subgroup you control. The local test kit contains three generated files and a same-size mismatch copy. Keep the mismatch copy on your device for the comparison.

| Local fixture | Bytes | Expected SHA-256 |
| --- | ---: | --- |
| `sprint6-a-64k.bin` | 65,536 | `436d4d2110dac086cf3370b77b8b704431a0f35c3a8bd40f74adf4ab02176d77` |
| `sprint6-b-32mib.bin` | 33,554,605 | `b42cba9e0cafc82c136458c45c68f073688929a43f06ff2852580a4155685017` |
| `sprint6-c-16k.bin` | 16,384 | `23a8484a106e86c59c58caa1670a08d7f3d303cf3b1050559e0591bd22ff88b9` |
| `sprint6-checksum-mismatch-64k.bin` | 65,536 | `19d278fb87a8bda0e21267fa52e8c51d493b59723f52bfa31fee539e9830d6f3` |

1. **Prepare the subgroup once.** Stage A first and rename it `sprint6-a-renamed.bin`. Use **Add more files** to add B, then C, then the mismatch copy. Remove the mismatch copy and confirm the edited name and A, B, C upload order. Send the three files. If time permits during B, choose **Pause upload**, then **Resume upload**. Verify each file appears once. Both platforms can reuse these three attachments for download checks.
2. **Batch recovery.** Select only the three attachments and choose **Download ZIP**. When the progress message shows file 2 of 3, pause or interrupt connectivity. After restoring connectivity, confirm one file was retained and choose **Resume download** or **Retry download**. Save and extract the ZIP. Verify the three filenames and hashes. Repeat with **Download originals**. Pause one more attempt and cancel it, then verify that the fresh attempt starts at file 1.
3. **In-app checksum and single-file recovery.** Open A in the subgroup, choose **Download**, then open **Verify download**. Select the local A file and check the match. Select the mismatch copy and check the rejection. Open B, pause after bytes have been retained, resume, and compare B’s SHA-256 with the manifest.
4. **Linked-chat search and refresh.** Search for a known older attachment, continue to older pages, and confirm the result’s subgroup label. Interrupt a search and verify recovery with **Continue search**. Make a change to a disposable file directly in Telegram and confirm the change appears after refreshing the subgroup.

| Live check | Desktop web | Android |
| --- | --- | --- |
| Three-file upload | Passed in GROUP 1 by owner report. | Pending |
| File review edits and large upload pause and resume | Pending | Pending |
| ZIP and separate-file batch pause and resume | Passed by owner report. Both paused at file 2 of 3, showed 1 of 3 files retained, and resumed. The owner saved the ZIP and all three originals. | Pending |
| Batch cancellation and fresh restart | Pending | Pending |
| Independent SHA-256 for saved originals | A passed by owner report. Saved and original copies both measured 65,536 bytes and matched SHA-256 `436d4d2110dac086cf3370b77b8b704431a0f35c3a8bd40f74adf4ab02176d77`. B and C are pending. | Pending |
| In-app checksum match and mismatch, and single-download recovery | Pending | Pending |
| Linked-chat pagination, retry, and refresh after Telegram changes | Pending | Pending |

Record the build or URL, browser or Android device and WebView, retained count or byte count, and expected and actual hashes where relevant. Record which action triggered recovery and whether the final chat showed one copy.

## Sprint 7 account safety

Mocked browser tests passed for rejected codes, two-step sign-in, account isolation, rejection of a different account’s backup, and active-session cleanup on desktop web and simulated Android. Refreshing a revoked session or reconnecting as a different account cleared the workspace. A network timeout left the workspace signed in. Android’s saved sign-in was absent after revocation and relaunch.

The configuration endpoint passed local checks with synthetic settings for HTTPS Preview host scope, cross-origin rejection, the no-store response, and rejection of production hosts. The configured local API hash was absent from the current tracked files and static web output. Authorized Preview clients receive the application configuration at runtime. The signed Android APK contains the session cleanup update. Its SHA-256 is `018afe176005f4bf628cafc981269ee9c8b10edff687b06cac00e648d67e07ce`.

Live Sprint 7 verification is pending.

1. On the protected web Preview and Android, sign in with a Telegram account you control that uses two-step verification. Confirm that a rejected code leaves the sign-in flow available and that the correct code and password open the intended account.
2. With an attachment, tag, and subgroup in account A, create an organization backup. Sign out and sign in with a different account you control in the same app profile. Verify that account A’s attachments, tags, and linked chats are absent, and that Limitless rejects the account A backup before showing a restore preview.
3. On the first account, use another authorized Telegram client to end the specific Limitless session from Telegram’s active sessions screen. In Limitless, select **Refresh** or **Reconnect**. Verify that Limitless closes the workspace and returns to sign-in. On Android, reopen the app and confirm there is no **Resume saved sign-in** option. [Telegram session errors](https://core.telegram.org/api/errors)
4. Reconnect normally after a temporary network failure. Verify that the workspace remains available and that a transient error does not clear the saved sign-in.
5. Choose **No album** for a disposable Telegram file and verify the source message still exists. Change a disposable source file in Telegram and refresh its subgroup in Limitless.

Record the platform, app build, and outcome for each check. Keep Telegram codes, passwords, credentials, and session data out of screenshots and test records.

## Sprint 8 private web release

The clean-install build and three automated checks passed locally. They covered the synthetic Preview configuration contract, static build exclusions, and the Chromium sign-in screen at desktop and narrow widths. The previous beta revision `91ae0c9` also built from an isolated checkout and passed the browser smoke test during a local rollback rehearsal.

An unauthenticated request to the protected Preview page and to `/__limitless/telegram-config` each returned HTTP 302 to Vercel sign-in. [Protected web Preview](https://limitless-git-codex-phase-7-web-beta-bharathreddy55s-projects.vercel.app/)

The [web release instructions](README.md#verify-a-private-web-release) cover a clean build, automated configuration and browser smoke checks, invited-user acceptance, and reverting a faulty change on the protected beta branch.

The invited tester’s live sign-in, transfer, checksum confirmation, restore, and sign-out for this release candidate are pending.

## Sprint 9 private Android release

The [Android beta instructions](README.md#build-and-install-the-private-android-beta) cover building a signed APK and migrating organization from a debug install. The beta uses `app.limitless.mobile.beta`.

Both release APKs built and passed signature and alignment verification. They share the expected package and signing certificate, with version codes 1 and 2. Their manifests label the app **Limitless Beta**, use a beta-specific file provider, and leave app and WebView debugging disabled. The packages contain the local web bundle and exclude the Android setup file and lab entry points.

| APK | SHA-256 |
| --- | --- |
| `limitless-beta-1.apk` | `4f317fd969c23d037a5beac15f56b19fa0ec4744a3479daae2c6977af534fa8e` |
| `limitless-beta-2.apk` | `80a28d52398c060f6d16d92f879a7053c5468f3429041938e20f5939003a5429` |
| `limitless-beta-3.apk` | `f83eaf14b90ca1f4798f90e377341f23054704874101d3307532ada1dcceb29b` |

The signing certificate SHA-256 is `95e69269d813c3be03e5cc545e7d89301cd6f639866f409f562348f976d8f800`.

Version code 3 was built from application commit `adbb4ff`. The APK passed signature and alignment checks, and the certificate matches the earlier beta builds. Use beta 3 for the [current Android acceptance](testingpendind.md#sprint-9--private-android-candidate).

1. Export an organization backup from the existing debug app. Install **Limitless Beta** version code 1, import the private setup file, sign in with the same Telegram account, and restore the backup. Confirm the debug build still opens separately.
2. Check the system picker, filenames and batch actions, saving to Downloads, sharing, transfer recovery, and a checksum-verified download. Verify TalkBack navigation, relaunch, backgrounding during a disposable transfer, and storage errors on a test device.
3. Install **Limitless Beta** version code 2 over version code 1. Reopen the beta and check that saved sign-in and restored subgroup links, album assignments, tags, and favorites are available. Sign out, relaunch, and confirm Android returns to phone-number sign-in.

Record the device, Android and WebView versions, package and version code, and the result of each workflow. Real-device acceptance is pending.

## Run the Phase 2 mobile test lab

Build the dedicated test bundle from the repo. It uses the same lab as desktop and keeps its sessions in memory. Capacitor loads the bundle from its local app origin, and the lab checks for a secure cryptography context before showing credential fields. The regular web build stays separate.

On Android, install the debug APK on a test device or run the Capacitor project on a configured emulator. To regenerate the project from a clean checkout with Android Studio, SDK 36, and Java 21 available for Gradle:

```sh
npm ci
npm run lab:mobile:build
npx cap add android
npx cap run android
```

If the Android project already exists, skip `cap add`. Rerun `npm run lab:mobile:build` before each device run so Capacitor copies the current test bundle. For a build without a connected device, run `npx cap sync android`, then run `.\gradlew.bat :app:assembleDebug` from `mobile-lab/android` on Windows. The APK is generated at `mobile-lab/android/app/build/outputs/apk/debug/app-debug.apk`.

The verified local APK is for package `app.limitless.telegramtest`. It contains the lab's HTML, JavaScript, and WebAssembly assets. Its SHA-256 is `c03e159e9da73da988e6aba56323d9e408e2c3d8be5d9b07f2d19c4ac3f91bdd`.

On macOS with Xcode, run `npm ci` and `npm run lab:mobile:build`. If the generated iOS project is absent, run `npx cap add ios --packagemanager SPM`. Run `npx cap sync ios` after rebuilding and open the project with `npx cap open ios`. Choose a simulator or a signed development build on an iPhone. [Capacitor Android setup](https://capacitorjs.com/docs/android) · [Capacitor iOS setup](https://capacitorjs.com/docs/ios)

On each device, repeat the desktop 64 KiB workflow and record the device, OS, and WebView version. Also lock or background the app once during a transfer, then check which operations recover when returning. Enter credentials and codes on the test device.
