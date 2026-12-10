# Google sign-in

Google sign-in is optional. Without it, the Google buttons show "not configured" and email
sign-in and the demo still work.

The clients get a Google **ID token** and post it to `POST /auth/google`. The API verifies
it with `google-auth-library` against every client ID in `GOOGLE_CLIENT_IDS`, then signs the
person in. If no account exists, one is created; if the email already has a password account,
the two are linked.

## 1. Create OAuth clients

In Google Cloud Console → APIs & Services → Credentials, create:

| Client type | Used by | Settings |
| --- | --- | --- |
| Web application | Next.js web, Expo web, and as `webClientId` on Android | Authorized JavaScript origins: `http://localhost:3000`, `http://localhost:8081` and your deployed origins |
| iOS | Native iOS app | Bundle ID from `app.json` (`ios.bundleIdentifier`) |
| Android | Native Android app | Package name and the SHA-1 of your signing key (`eas credentials`) |

Configure the OAuth consent screen first (External, add test users while in testing).

## 2. Environment

**API** (`apps/api/.env`)

```bash
# Every client ID whose tokens the API accepts, comma separated
GOOGLE_CLIENT_IDS=<web-id>.apps.googleusercontent.com,<ios-id>.apps.googleusercontent.com,<android-id>.apps.googleusercontent.com
# Served to the web app by GET /auth/providers for the Google button
GOOGLE_WEB_CLIENT_ID=<web-id>.apps.googleusercontent.com
```

**Mobile** (`apps/mobile/.env`)

```bash
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<web-id>.apps.googleusercontent.com
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=<ios-id>.apps.googleusercontent.com
# The iOS client's "iOS URL scheme" (reversed client ID). Turns on the native config plugin.
GOOGLE_IOS_URL_SCHEME=com.googleusercontent.apps.<ios-id>
```

## 3. Native builds

The native module (`@react-native-google-signin/google-signin`) is not in Expo Go, so make a
development build after setting the variables:

```bash
cd apps/mobile
npx expo run:ios          # or: npx eas-cli@latest build --profile development
```

`app.config.ts` adds the config plugin only when `GOOGLE_IOS_URL_SCHEME` is set, so builds
without Google keep working. On Expo web, the app uses Google Identity Services instead of
the native module.
