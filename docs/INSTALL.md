# Installing the app on a phone

The app is not in a store. Every merge to `main` that touches the app builds it again
([app.yml](../.github/workflows/app.yml)) and replaces the two files on one release, so these links never change:

- Android: <https://github.com/Royc4515/fit-check/releases/download/app-latest/fit-check.apk>
- iPhone: <https://github.com/Royc4515/fit-check/releases/download/app-latest/fit-check.ipa>

## Android

1. Open the Android link on the phone and open the downloaded file.
2. Android asks once to allow installs from the browser. Allow it, go back, tap Install.
3. To update, open the same link again. The new version installs over the old one and keeps the sign-in.

## iPhone

Apple does not let an iPhone open an app file from a link. There are three ways:

| Way | Cost | What it gives |
| --- | --- | --- |
| The website on the home screen: Safari, `fit-check-il.vercel.app`, Share, Add to Home Screen | Free | Full screen with its own icon, always the latest version. No notifications and no sharing into the app |
| The iPhone file through [AltStore](https://altstore.io) or [Sideloadly](https://sideloadly.io), with a computer and an Apple ID | Free | The real app. Apple ends a free signature after 7 days, so it has to be refreshed every week |
| TestFlight or the App Store | Apple Developer Program, $99 a year | The real app from a link, with updates. Not set up: it needs the owner's go (the money rule in `CLAUDE.md`) |

## The Android signing key

Android installs an update only when it is signed with the same key as the installed app. The key is in no file of this
repository. The workflow reads it from two repository secrets (Settings, Secrets and variables, Actions):

- `ANDROID_KEYSTORE_BASE64`: the PKCS12 keystore in base64, key alias `fitcheck`
- `ANDROID_KEYSTORE_PASSWORD`: its password

Without them the workflow still builds a test APK as an artifact of the run, but leaves the released one alone. If the
key is lost, a new one works after uninstalling the app once; the wardrobe is on the server, so nothing in it is lost.
