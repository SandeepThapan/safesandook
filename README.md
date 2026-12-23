# SafeSandook

Your files. Your phone. Only you. Offline document locker, version 1.

## PC par chalana

Node.js 22 chahiye.

```
npm install
npm run dev
```

Browser mein `http://localhost:5173` kholo. Offline mode dekhna ho to:

```
npm run build
npm run preview
```

## Phone ke liye APK banana

1. GitHub par ek **private** repo banao.
2. Is folder ko push karo:

```
git init -b main
git add .
git commit -m "SafeSandook v1"
git remote add origin <repo ka URL>
git push -u origin main
```

3. GitHub par **Actions** kholo aur "Build Android APK" khatam hone do.
4. Us run ke neeche **SafeSandook-apk** download karo, zip kholo aur `app-release.apk` phone mein install karo.

Android Studio hai to `npm run android` chalao aur `android` folder kholo.

## Phone par ye check karo

Sirf dummy files se, aur mobile data / Wi-Fi band karke:

- [ ] Camera aur gallery se photo save
- [ ] PDF kholna
- [ ] Back button
- [ ] App chhodne ke 1 min baad lock
- [ ] Expiry date daalne par notification permission aana
- [ ] Backup file Drive ya WhatsApp par bhejna
- [ ] Dusre phone par usi file se restore
- [ ] Naya APK purane ke upar install karna, data bacha rahe

## Data kaise safe hai

- Har file, naam aur note phone par AES-256-GCM se encrypted save hota hai.
- Password Argon2id se guzarta hai. Password aur recovery key kahin save nahi hote.
- App bahar ke kisi server se baat nahi kar sakti (Content Security Policy).
- Android app mein screenshots band hain aur Google ka automatic backup bhi band hai.
- Share ya download ki hui copy **unlocked** hoti hai.

## Launch se pehle

- `android/app/test-key.jks` sirf testing ke liye hai. Play Store ke liye apni nayi key banao aur use repo mein mat daalo. Key badalne par purani app uninstall karni padegi, isliye pehle backup lo.
- Kisi expert se security test karao.
- Privacy policy likho.

## Files

| File | Kaam |
|---|---|
| `src/crypto.ts` | Encryption, password, recovery key |
| `src/db.ts` | Phone mein save karna |
| `src/vault.ts` | Items, backup, restore |
| `src/App.tsx` | Saari screens |
| `src/Viewer.tsx` | Photo, PDF, text, video kholna |
| `src/native.ts` | Share, reminders (Android) |
| `src/styles.css` | Colours aur look |
