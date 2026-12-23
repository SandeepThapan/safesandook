# SafeSandook

Your files. Your phone. Only you.

An offline document locker for photos, PDFs, files and notes. It can also set a daily time limit for other apps on Android. Version 1.

## Run it on a PC

You need Node.js 22 or newer.

```
npm install
npm run dev
```

Open `http://localhost:5173` in a browser. To try offline mode:

```
npm run build
npm run preview
```

## Build the Android APK

### With GitHub Actions

1. Push the code to the `main` branch of a **private** repository.
2. Open **Actions** and wait for "Build Android APK" to finish.
3. Download **SafeSandook-apk** at the bottom of that run, unzip it and install `app-release.apk` on the phone.

### With Android Studio

1. Run `npm install` and `npm run android`.
2. Open the `android` folder in Android Studio and let it sync.
3. In CMD, run:

```
set "JAVA_HOME=C:\Program Files\Android\Android Studio\jbr"
cd android
gradlew.bat assembleRelease
```

The APK is saved at `android\app\build\outputs\apk\release\app-release.apk`.

## Phone test checklist

Use dummy files only, with mobile data and Wi-Fi turned off.

- [ ] Save a photo from the camera and from the gallery
- [ ] Open a PDF
- [ ] Use the back button
- [ ] The app locks 1 minute after leaving it
- [ ] Adding an expiry date asks for notification permission
- [ ] Send the backup file to Drive or WhatsApp
- [ ] Restore that file on another phone
- [ ] Install a new APK over the old one and check that the data is still there

App limits:

- [ ] Allow the permissions and set a 2 minute limit on an app
- [ ] The lock screen appears when the time is used up, and again when the app is reopened
- [ ] Changing or removing the limit needs the password
- [ ] The limit still works after closing SafeSandook and after restarting the phone

## App limits

Settings → App limits. Choose an app and the minutes allowed each day. When they are used up, the app is covered and closed each time it is opened, until midnight.

- Android only. It needs Usage access and Display over other apps. If Android says "Restricted setting", open App info, tap the three dots and choose "Allow restricted settings".
- Limits help with self-control. Turning off a permission, force stopping or uninstalling SafeSandook, or changing the phone's clock gets around them.
- Usage is read from Android on the phone and is never sent anywhere. The names of limited apps are saved without encryption, because the limits must work while the sandook is locked. They are not part of the backup file.
- The Play Store asks for a declaration about the background service, and the privacy policy must mention usage access.

## How data is protected

- Every file, name and note is encrypted on the phone with AES-256-GCM.
- The password is strengthened with Argon2id. The password and recovery key are never stored.
- A Content Security Policy blocks the app from contacting outside servers.
- The Android app blocks screenshots and turns off Google's automatic backup.
- A shared or downloaded copy is **unlocked**. Anyone who has it can open it.
- If both the password and the recovery key are lost, the data cannot be recovered.

## Before launch

- `android/app/test-key.jks` is for testing only. Create a new key for the Play Store and keep it out of the repository. Changing the key means uninstalling the old app, so make a backup first.
- Get a security review from an expert.
- Write a privacy policy.

## Project files

| File | Purpose |
|---|---|
| `src/crypto.ts` | Encryption, password and recovery key |
| `src/db.ts` | Storage on the device |
| `src/vault.ts` | Items, backup and restore |
| `src/App.tsx` | All screens |
| `src/Viewer.tsx` | Opens photos, PDFs, text and video |
| `src/native.ts` | Sharing, reminders and the link to app limits on Android |
| `src/Limits.tsx` | App limits screen |
| `android/app/src/main/java/…/LimitService.java` | Counts app use and shows the lock screen |
| `src/styles.css` | Colours and layout |
