# Google sign-in

Google sign-in is optional. Without it, the Google buttons show "not configured" and email
sign-in and the demo still work.

The clients get a Google **ID token** and post it to `POST /auth/google`. The API verifies
it with `google-auth-library` against every client ID in `GOOGLE_CLIENT_IDS`, then signs the
person in. If no account exists, one is created; if the email already has a password account,
the two are linked.

## Quick start: the live website

Everything the website needs is one **Web application** OAuth client and one setting on
the API. The client ID isn't a secret (it's visible in the page); there's no client secret
to handle.

1. **Create a Google Cloud project.** [console.cloud.google.com](https://console.cloud.google.com)
   → project picker at the top → **New project** → name it `TaskFlow` → **Create**, and
   make sure it's selected.
2. **Set up the consent screen** (what people see when they choose Google). Menu →
   **Google Auth Platform** (older consoles: APIs & Services → OAuth consent screen) →
   **Get started**:
   - App name `TaskFlow`, user support email: yours
   - Audience: **External**
   - Contact email: yours → agree → **Create**

   Skip the logo: uploading one makes Google review the app before it goes live.
3. **Let everyone sign in.** Google Auth Platform → **Audience** → **Publish app** →
   confirm. Status becomes *In production*. TaskFlow only asks for name, email and photo,
   so Google doesn't need to review it. (While it stays *Testing*, only the addresses you
   add under **Test users** can sign in.)
4. **Create the client.** Google Auth Platform → **Clients** → **Create client**:
   - Application type: **Web application**, name `TaskFlow web`
   - **Authorized JavaScript origins** → add both:
     - `https://taskflow-ramzan.vercel.app`
     - `http://localhost:3000` (local development)
   - **Authorized redirect URIs**: leave empty (the sign-in button uses a popup)
   - **Create**, then copy the **Client ID** (ends in `.apps.googleusercontent.com`).
     Ignore the client secret.
5. **Give it to the API.** Render → `taskflow-api` → **Environment** → add
   `GOOGLE_WEB_CLIENT_ID` = the client ID → save and redeploy. That's the only setting the
   website needs; Vercel needs nothing.
6. **Try it.** Open the site's sign-in page: the real Google button replaces the greyed-out
   one. New origins can take a few minutes to start working at Google.

Origins must match exactly: `https://`, no trailing slash, no path. When you add a custom
domain, add it as another origin.

## Full setup (web, iOS and Android)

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
# Every client ID whose tokens the API accepts, comma separated (the web one is added automatically)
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
