import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Btn, Caps, Field } from "@/components/ui";
import { getProviders, post } from "@/lib/api";
import { C, F, shadow } from "@/lib/theme";

/** Requests a reset link. The link opens the web app, which works on any device. */
export default function Forgot() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? "");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [mailOn, setMailOn] = useState(true);
  useEffect(() => {
    void getProviders().then((p) => setMailOn(p.email));
  }, []);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ padding: 18, paddingTop: insets.top + 24, gap: 16 }} keyboardShouldPersistTaps="handled">
        <Btn small variant="ghost" label="← Back to sign in" onPress={() => (router.canGoBack() ? router.back() : router.replace("/login"))} style={{ alignSelf: "flex-start" }} />
        <View style={{ borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, padding: 18, gap: 14, ...shadow(6) }}>
          <Caps style={{ color: C.ink2 }}>Password</Caps>
          <Text style={{ fontFamily: F.serif, fontSize: 40, lineHeight: 42, color: C.ink }}>{sent ? "Check your inbox" : "Forgot it?"}</Text>
          {!mailOn ? (
            <Text style={{ fontFamily: F.mono, fontSize: 13, lineHeight: 19, color: C.ink }}>
              This server doesn&apos;t send email, so passwords can&apos;t be reset by link. If you signed up with Google, use Continue with Google.
            </Text>
          ) : sent ? (
            <Text style={{ fontFamily: F.mono, fontSize: 13, lineHeight: 19, color: C.ink }}>
              If {email.trim()} has a TaskFlow account, a reset link is on its way. Open it on this phone or any computer. It works for an hour, once.
            </Text>
          ) : (
            <>
              <Text style={{ fontFamily: F.mono, fontSize: 12, color: C.ink2 }}>We&apos;ll email a link to set a new password. Google-only accounts can use it to add one.</Text>
              <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" autoFocus />
              {!!err && <Text style={{ fontFamily: F.monoBold, color: C.signal }}>{err}</Text>}
              <Btn
                label={busy ? "Sending…" : "Send reset link"}
                variant="signal"
                disabled={busy || !email.includes("@")}
                onPress={async () => {
                  setBusy(true);
                  setErr("");
                  try {
                    await post("/auth/forgot-password", { email: email.trim() });
                    setSent(true);
                  } catch (e) {
                    setErr((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
