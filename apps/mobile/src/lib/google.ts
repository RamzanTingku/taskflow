import Constants from "expo-constants";
import { Platform } from "react-native";

/**
 * Native Google sign-in. The library needs a development build: in Expo Go (or without
 * client IDs) this reports why it's unavailable instead of crashing.
 */
type Mod = typeof import("@react-native-google-signin/google-signin");
let mod: Mod | null = null;
let configured = false;

export function googleStatus(): { ok: true } | { ok: false; reason: string } {
  if (Platform.OS === "web") return { ok: false, reason: "web" };
  const extra = Constants.expoConfig?.extra ?? {};
  if (!extra.googleWebClientId) return { ok: false, reason: "Not configured: set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID" };
  try {
    mod ??= require("@react-native-google-signin/google-signin") as Mod;
  } catch {
    return { ok: false, reason: "Needs a development build (not Expo Go)" };
  }
  if (!configured) {
    mod.GoogleSignin.configure({ webClientId: extra.googleWebClientId, iosClientId: extra.googleIosClientId ?? undefined });
    configured = true;
  }
  return { ok: true };
}

/** Returns a Google ID token for the API's /auth/google, or null if the person cancelled. */
export async function googleIdToken(): Promise<string | null> {
  const st = googleStatus();
  if (!st.ok || !mod) throw new Error(st.ok ? "Google sign-in unavailable" : st.reason);
  await mod.GoogleSignin.hasPlayServices();
  const res = await mod.GoogleSignin.signIn();
  if (!mod.isSuccessResponse(res)) return null;
  return res.data.idToken ?? null;
}
