import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Extends app.json. Native Google sign-in needs the iOS client's reversed ID as a URL
 * scheme, so its config plugin is only added when GOOGLE_IOS_URL_SCHEME is set
 * (see docs/google-sign-in.md). Client IDs reach the app through `extra`.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const iosUrlScheme = process.env.GOOGLE_IOS_URL_SCHEME;
  return {
    ...(config as ExpoConfig),
    plugins: [...(config.plugins ?? []), ...(iosUrlScheme ? [["@react-native-google-signin/google-signin", { iosUrlScheme }] as [string, unknown]] : [])],
    extra: {
      ...config.extra,
      googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? null,
      googleIosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? null,
      eas: { ...(config.extra?.eas ?? {}), ...(process.env.EAS_PROJECT_ID ? { projectId: process.env.EAS_PROJECT_ID } : {}) },
    },
  };
};
