# Limitless 

Limitless manages files in Telegram Saved Messages and linked private subgroups. The web, Android, and iOS apps share the file manager. The mobile apps add native file picking, saving, sharing, and saved sign-in.

## Open or install Limitless

| Platform | Access |
| --- | --- |
| Web | [Open Limitless Production](https://limitless-tan.vercel.app/) |
| Android | [Download Limitless Android Beta 24 (.apk)](https://github.com/bharathreddy55/Limitless/releases/download/android-beta-v24/limitless-beta-24.apk) · [Installation and setup](#run-the-android-app) |
| iPhone and iPad | [Build and install with Xcode](#run-the-ios-app) |

The Android download is a signed beta build for Android 7 or later. The iOS project can be installed from Xcode on a device signed by your Apple team.

## Get started

The local file manager includes a date-grouped photo and video gallery, albums, a file list, favorites, search, multi-file import, previews, and downloads. Files and appearance preferences are saved in IndexedDB for the browser profile and address you use.

Sign in once and open the same Limitless address in another tab or window in that browser profile. Your albums open automatically. Tabs share sign-in in memory while Limitless is open, including when the browser blocks shared workers but allows tab messaging. Signing out in one tab signs out the others. Incognito windows and different site addresses have separate sign-ins.

See how to [browse Telegram albums](#browse-telegram-albums), including nested navigation, origin filters, and custom covers.

Run the app from this directory with Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. Use the same address each time to open the same library. Run `npm run build` to type-check and bundle the app.

See the [sprint plan](PROJECT_PLAN.md#sprint-plan) for delivery status and the [manual testing checklist](testingpendind.md) for release acceptance.

The local development server provides a [Telegram test lab](TELEGRAM_TEST.md) and a [one-file production pilot](TELEGRAM_TEST.md#run-the-production-account-pilot) for Phase 2.

### Run the Android app

Install the APK from the link above. It includes the current album tools and layouts, nested albums, photo and video uploads, photo previews and timelines, linked search, batch downloads, and encrypted organization backup. Use the bottom navigation on a phone to reach **Albums**, **Saved**, **Search**, or **On device**. Android Back closes an open preview or dialog first. Use **Open PDF** to send a PDF to an installed Android viewer.

Use Android Studio with SDK 36 and Java 21. From the project root, run `npm run android:sync`. Build the debug APK from the `android` directory with `.\gradlew.bat :app:assembleDebug` on Windows, or open that directory in Android Studio and build the `app` module. The output is `android/app/build/outputs/apk/debug/app-debug.apk` for `app.limitless.mobile`.

Run `npm run android:setup-file` to generate the private setup file from your local Telegram configuration. Transfer the APK and setup file to your phone. Install Limitless, choose the setup file once, and sign in with your phone number and code. The setup file contains the app's Telegram API credentials and should be transferred privately. The Android app encrypts its saved session with Android Keystore and offers **Resume saved sign-in** when relaunched.

Pick files with the Android file picker. After downloading a file inside Limitless, use **Save to Downloads** or **Share**. Android 10 and later save to `Downloads/Limitless`. Android 7–9 ask you to choose a save location. To transfer existing subgroup links and organization from the web app, restore your organization backup on Android with the same Telegram account. See the [Android device checklist](TELEGRAM_TEST.md#phase-5-android-app).

#### Build and install the private Android beta

On Windows, use PowerShell 7, Java 21, Android SDK 36, and Android SDK Build-Tools 36.0.0. From a checkout with dependencies installed, run:

```powershell
pwsh -NoProfile -File scripts/build-android-beta.ps1 -VersionCode 1
```

The signed APK is `android/app/build/outputs/limitless-beta/limitless-beta-1.apk`. The script keeps the signing key and its Windows-protected password in the current user's local app data. Keep access to that key for future beta APKs and increase the version code for each update. [Android app signing](https://developer.android.com/studio/publish/app-signing)

**Limitless Beta** uses `app.limitless.mobile.beta` and installs alongside the debug app. Export an organization backup from your current build before switching. Open the beta, import your private setup file, sign in to the same Telegram account, and restore organization. To test a beta update, install the higher-version APK over the existing beta and check the saved sign-in, subgroup links, and organization. [Sprint 9 device checklist](TELEGRAM_TEST.md#sprint-9-private-android-release)

### Run the iOS app

Use a Mac with Xcode 26, Node.js 24, and a simulator or iPhone running iOS 17.5 or later. From the project root, run:

```sh
npm ci
npm run ios:sync
open ios/App/App.xcodeproj
```

Select the **App** scheme and an iOS Simulator, then run it. For a real iPhone, connect the device and select your Apple team under **Signing & Capabilities**. If your team needs a unique bundle identifier, set it for the App target and keep it fixed for updates. Use the same signing team and increment the build number when testing an in-place upgrade. [Run your app on a device](https://developer.apple.com/documentation/xcode/running-your-app-in-simulator-or-on-a-device)

Generate the private mobile setup file with `npm run android:setup-file`. Copy that JSON file to Files privately, then open Limitless and choose **Choose iOS setup file** once. Sign in with your Telegram country code, phone number, and code. iOS keeps the setup and saved sign-in in the device Keychain. Signing out clears the saved session. The setup remains available for your next sign-in.

Use the Files picker for uploads and backup imports. Download a Telegram attachment or batch in Limitless, then choose **Save to Files** or **Share**. The iPhone acceptance steps cover both save and share, sign-in recovery, and upgrade behavior. [iPhone checklist](testingpendind.md#sprint-10--iphone-installation-and-first-transfer)

### Browse Telegram albums

Limitless opens **Telegram albums** after sign-in. The grid combines albums created in Limitless with groups and channels from Telegram’s **Archived Chats**. Use **All**, **Created here**, or **From Telegram** to filter the grid. An album that combines both origins appears once in **All** and is available under either origin filter.

Use **Find albums** to search by name or album path at any depth. Matching results show their parent path. For example, `Kotitheerdham Temple:NOVEMBER::2026::tgstorage` appears under **2026 → November → Kotitheerdham Temple**. Earlier titles such as `Trips / Japan · Tokyo` still appear under **Trips → Japan**. Already-linked chats remain in their existing Limitless albums. Choose **Refresh** to check for changes in the archive.

Open a card to browse its child albums, subgroups, or files. Use **Back** to return one level or select an ancestor in the breadcrumb to jump to it. Choose **New album** on the home screen or **New child album** inside an album, including imported albums.

In Telegram albums, **Album tools** groups search, filters, file selection, and media layout for the open album. **Manage album** holds cover, child album, and deletion controls. Use **Search linked chats** in the sidebar to search across the library.

Open **Layout** to choose **Timeline**, **Large preview**, **3 × 3**, **4 × 4**, **5 × 5**, **6 × 6**, or **Names only**. Photos and videos share the selected layout. Choose **Load more** to add the next batch below the items already shown. Click an item to open its preview.

Hover over a video tile with a mouse to play it silently. Moving away stops playback. Telegram hover previews use the 16 MiB preview limit and require a format your browser can play. Touchscreens open videos by tapping, and the hover effect respects reduced motion.

Choose **Lock album** and set a passcode of at least six characters. The lock applies to the album and its descendants in Limitless. After unlocking, use **Lock now**, **Change passcode**, or **Remove passcode**. Leaving the protected album tree or reloading asks for the passcode again. Locks are specific to the browser profile and site address or to the app installation. Files retain their existing storage and can still be accessed directly through Telegram or device storage.

In a photo preview, scroll the thumbnail timeline below the image and choose a photo to jump to it. The strip highlights the current photo and shows its date. In Telegram albums, **Load older photos** extends the timeline when more history is available.

Use **Move to Deleted albums** inside a Telegram album to remove it and its descendants from the Telegram album browser on this device. Restore them from **Deleted albums** on the Albums home. Telegram keeps the original files and chats.

Use **Select images** in an album to choose multiple photos. **Generate ZIP** packages the selected originals into one download. **Delete selection from Telegram** asks for confirmation. For one photo, open the preview and choose **Delete image from Telegram** from the three-dot menu. Confirmed deletion removes the original image messages from Telegram when your account has permission. In the local library, deletion removes the stored Limitless copies.

Open an album and choose **Add cover** to pick an image. Limitless centers the image and crops it to fill the card or header. Use **Change cover** and **Remove cover** to update it later. Cover changes sync through Telegram Saved Messages when you sign in, change a cover, or choose **Refresh**. Limitless also keeps a local copy for quick loading. Sync records, including previous versions, are visible in Telegram and hidden from Limitless’s Saved Messages view.

Covers saved by older versions sync when you open a current build in the same browser profile and at the same address that still holds them. For covers left on an older protected Preview, use an existing Organization backup or export one from that browser and restore it once in the current build. After the covers sync, the same Telegram account can load them at a new address or on another device.

The shortcut rail stays visible while albums and photos scroll. Use it to open **Albums**, **Saved Messages**, **Search linked chats**, or **Local library**. The toggle to the right of the **Limitless** name closes the labeled sidebar. Use the toggle at the top of the rail to reopen it. On phones, the shortcuts run across the top and the labeled sidebar starts closed. The **Dark mode** switch lives in the sidebar and on the sign-in screen. Limitless remembers your theme choice in the current browser or app.

### Use Saved Messages in Limitless

For a local checkout, configure the Telegram application once in an untracked `.env.local` file in the project root. Set `LIMITLESS_TELEGRAM_API_ID` and `LIMITLESS_TELEGRAM_API_HASH` using [Telegram API development tools](https://my.telegram.org/apps), then start or restart the local server. The server provides the configuration to its local browser for the direct Telegram connection.

Open the main app, choose your country code, and enter your Telegram phone number. Submit the code Telegram sends. If your account has two-step verification, enter your Telegram password when prompted. Choose **Saved Messages** on the album home or in the sidebar to open your personal Telegram chat.

Telegram stores the connected files. The local library’s albums are available on this device, and Telegram file assignments, favorites, tags, and subgroup links are scoped to the signed-in Telegram account. If you end the Limitless session from Telegram, **Refresh** or **Reconnect** returns the app to sign-in once Telegram reports that the session ended.

Telegram albums and local albums have separate storage. On the first open after upgrading, Limitless moves previously linked folders into their Telegram account and preserves the folders used by local files. The updated browser database uses version 2. To roll back to a build using database version 1, use a separate browser profile and restore a backup created by that earlier build.

Use **Rename album** or **Move album** inside an album to change its name or location. A move keeps the album’s children and its cover. Telegram album changes may require permission to edit the linked chat titles. To move photos, open **Select images**, select the photos, and choose **Move selected images**. For Telegram albums, Limitless verifies each destination copy before removing the original.

Album navigation uses your tab’s history. Use browser Back and Forward or Android’s system Back to revisit albums. Reloading returns to the album once the same Telegram account is connected. The browser address keeps album titles private.

New organization backups include album covers and the Deleted albums list in both JSON exports and encrypted Telegram backups. Limitless can still open version 1 backups. An older build that supports only version 1 requires an earlier export.

Use **Choose files** to stage one or more files for the current Telegram chat. During review, edit each filename, use **Add more files** to extend the batch, or select **Remove** beside a file to leave it out. Select **Send** to upload the files one at a time. Limitless sends each file with the name you entered and keeps its original contents. If an upload stops, retry the current file while the workspace is open. Files already confirmed stay in Telegram. Use **Load more** to browse older items in the current chat.

Album and favorite changes are saved in this browser for the connected account. The file stays in its original Telegram chat. To download a file, open it, choose **Download**, then **Save file**. Browser downloads are capped at 100 MiB and previews at 16 MiB. Use **Sign out** in the sidebar to end the Telegram session across open Limitless tabs at the same address in that browser profile.

If a download is interrupted after receiving complete chunks, keep the file details open and choose **Resume download**. Use **Pause download** to stop and keep the received bytes, or **Cancel download** to discard them. Closing the details discards partial data. Before resuming, Limitless confirms that Telegram still has the same attachment.

After downloading, open **Verify download** in the file details and choose your original file. Limitless compares both SHA-256 checksums on your device and shows whether they match.

For uploads up to 100 MiB, Limitless keeps the parts Telegram has acknowledged while the job stays open. **Pause upload** is available while there are parts left to send. Choose **Resume upload** to continue after pausing or losing the connection. If Telegram no longer has the staged parts, Limitless asks you to retry from the beginning.

When Telegram reports a timed rate limit, Limitless shows a countdown and resumes the batch at the current file. Choose **Save for later** during a long wait to keep the remaining files on this device and close the app. Reopen the same browser profile or app installation, sign in with the same Telegram account, and choose **Resume saved upload** in the destination album. Only one saved batch per account can be kept at a time. The remaining files require local storage until you resume or discard the batch.

If an upload is awaiting verification, choose **Check upload** to look for the exact Telegram document in the destination chat.

### Use private Telegram chats for subgroups

New Limitless albums appear immediately, even while empty, and are included in your organization backup. To set up a subgroup, open **Telegram subgroups** and enter a name. **Add subgroup** saves the setup in this browser, creates a private group under your Telegram account, and moves it to **Archived Chats**. Its Telegram title starts with the subgroup, followed by its parents from nearest to outermost and the `::tgstorage` suffix. Album photo chats use the album itself as the leaf. Repeat for as many subgroups as you need, subject to Telegram’s group and rate limits.

Open an album and then a subgroup from **Telegram albums**. Once inside a chat, the **Telegram chat** menu lets you switch chats directly. In Telegram, open **Archived Chats** and find the group by title to manage its files. If you change the group’s files in Telegram, refresh the subgroup in Limitless. You can also use **Open in Telegram** in a subgroup file’s details. The album-to-chat links are stored in the current browser profile for your Telegram account.

Choose **Add photos or videos** inside an album at any level. You can send either type or mix both in the same batch. Review the filenames before sending. Limitless uses the album’s existing Telegram chat or sets up a private one in **Archived Chats** on the first send. Include the chat link when moving your organization to another device with an organization backup.

Use **Search linked chats** to find filenames in Saved Messages and all linked subgroups. Each result shows its Telegram chat. If you need earlier files, select **Search older pages** and open any result for download or organization.

If setup stops partway through, use the action next to the subgroup. **Set up chat** retries a rejected creation or completes an older draft. **Find created chat** checks the original title and description when Telegram’s confirmation was interrupted. **Archive chat** retries archiving a chat already created.

See the [connected workspace checklist](TELEGRAM_TEST.md#phase-3-connected-workspace) for live verification.

### Organize and back up your Telegram library

In **Local library → Albums**, open an album and use **New child album** to build a nested structure. In the connected workspace, open a file to assign an album or edit its tags. Use the album, favorite, and tag filters to narrow the files currently loaded from the selected chat. **Select files** lets you apply an album, favorite, or tags to several files at once.

Use **Select files** to download up to 100 MiB of attachments from the current chat. Choose **Download ZIP** for one archive or **Download originals** to save each file separately. Choose **Save to Downloads** on Android or **Save to Files** on iOS for the archive or each original file.

If a batch stops, keep the download dialog open and choose **Resume download** after pausing or **Retry download** after an interruption. Limitless keeps completed files and starts the interrupted file again. **Cancel download** clears those copies.

When you stage an upload, Limitless flags a possible duplicate if a loaded file in the selected chat has the same name and size. To look for older matches, load more messages first.

Use **Organization backup → Export backup** to save a versioned JSON file containing the connected account’s album assignments, their parent albums, favorites, tags, and subgroup links. Sign in with the same Telegram account to choose and restore it. Restore adds missing records and keeps existing organization. The backup covers organization metadata. Telegram holds the files, and device-only imports need their own copies. Use **Check indexed files in this chat** to see whether any linked attachments are unavailable in Telegram.

To move organization between devices without copying a file yourself, open **Organization backup → Encrypted backup in Telegram**. Choose **Save new backup**, enter and confirm a separate backup passphrase, then choose **Save encrypted backup**. Limitless encrypts your organization on this device and adds a copy in Telegram Saved Messages. Keep the passphrase somewhere you can access on your other device. Limitless does not store or recover it.

On the other device, sign in to the same Telegram account, choose **Load latest backup**, and enter the same passphrase. Review the preview, then choose **Restore backup**. Restore adds missing records and keeps local changes. Each save creates a new copy. You can manage copies in Telegram Saved Messages.

New libraries include [sample photos](public/demo/CREDITS.md).

### Web production

Deploy `main` to Vercel Production at [Limitless Production](https://limitless-tan.vercel.app/). Set `LIMITLESS_TELEGRAM_API_ID` and `LIMITLESS_TELEGRAM_API_HASH` as sensitive Production variables. Production returns the public API ID to the browser. The code request runs on the server, and the browser submits the Telegram code and any two-step password directly to Telegram.

Before allowing public access to the production domain, apply a Vercel Firewall rate limit to `POST /api/telegram-request-code` and confirm that the Production configuration response contains no API hash. Use **Standard Protection** to keep Preview domains protected. Before rolling back to a build that returned the API hash on Production, switch back to **All Deployments** protection. [Vercel Firewall rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)

Moving from Preview to Production changes the site address. Export an **Organization backup** from Preview, then sign in to the same Telegram account on Production and restore it to bring over browser-stored organization data. The Telegram files stay in your account.

### Private web beta

Publish the beta from a preview branch in the Limitless Vercel project with **Vercel Authentication** enabled. When ready for invited testers, share the protected preview using a Vercel shareable link. Keep the link private. [Vercel shareable links](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/sharable-links)

Set `LIMITLESS_TELEGRAM_API_ID` and `LIMITLESS_TELEGRAM_API_HASH` as sensitive Preview variables, scoped to the beta branch, and redeploy after changing them. Enable Vercel's system environment variables so the sign-in configuration endpoint can verify generated HTTPS Preview addresses. Responses containing Telegram app configuration use a no-store cache policy.

Browser organization is tied to the site address. Export an **Organization backup** from your previous Limitless address and restore it after signing in to the same Telegram account on the beta. See the [private beta checklist](TELEGRAM_TEST.md#phase-7-private-web-beta).

#### Verify a private web release

Run the release checks from a clean checkout with Node.js 24. GitHub Actions runs the same build and tests on the beta branch and on `main`.

```sh
npm ci
npx --no-install playwright install chromium
npm run verify:web
```

The checks build the production bundle, validate the Preview and Production configuration handler with synthetic values, and run the desktop and narrow-screen sign-in smoke test against a local server. An installed Chromium browser can be used by setting `LIMITLESS_TEST_CHROMIUM` to its executable path. [Playwright CI setup](https://playwright.dev/docs/ci)

1. Record the commit and the ready Vercel Preview deployment. Open the branch Preview in a fresh browser without deployment access and confirm the page and configuration route require Vercel sign-in. [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication)
2. With approved Preview access, have a tester sign in to Telegram, open a subgroup, transfer a disposable file, verify it, restore organization, and sign out. Note the build and any steps the tester needed help with.
3. If a released change needs to be rolled back, build and verify the last known-good commit in a separate checkout. After reviewing the rollback, revert the relevant change and push normally to the protected beta branch. Verify that the branch URL serves the corrected commit, then repeat the access and authorized smoke checks.

### Private release candidate 0.1.0

Use the `v0.1.0-rc.1` source tag to identify the candidate. Record the exact Preview deployment and mobile build used for acceptance.

| Channel | Candidate | Recovery |
| --- | --- | --- |
| Web | [Protected Preview](https://limitless-git-codex-phase-7-web-beta-bharathreddy55s-projects.vercel.app/) | Verify and redeploy a known-good revision, then repeat the Preview checks above. |
| Android | Signed private APK, version code 3 | Keep a copy of your organization backup. For an in-place rollback, rebuild the known-good source with the same signing key and a higher version code. |
| iOS | Xcode project, version 0.1.0 build 1 | Build the known-good source with the same bundle identifier and team and a higher build number. Restore your organization backup if needed. |

Limitless contacts Telegram to authenticate and transfer files. Telegram holds your attachments. Limitless saves albums, tags, favorites, and subgroup links in the app or browser profile, and its backups cover that organization. Open tabs at the same address share browser sign-in in memory. The mobile apps save sign-in using Android Keystore or iOS Keychain. See the [storage and transfer limits](PROJECT_PLAN.md#storage-and-free-tier-limits).

For support, record the build, platform, and steps to reproduce using disposable files. Keep credentials, codes, sessions, and private backups out of shared reports. Complete the [manual acceptance checklist](testingpendind.md) before widening private distribution. Store submission requires a separate distribution decision.
