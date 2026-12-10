import type { AuthResponse } from "@taskflow/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { type HostInstance, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Btn, Caps, Field } from "@/components/ui";
import { api, post, session } from "@/lib/api";
import { googleIdToken, googleStatus } from "@/lib/google";
import { C, F, shadow } from "@/lib/theme";

type Mode = "login" | "register";

export default function Login() {
  const params = useLocalSearchParams<{ invite?: string; email?: string; tab?: string; ended?: string; deleted?: string }>();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<Mode>(params.tab === "register" ? "register" : "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(params.email ?? "");
  const [password, setPassword] = useState("");
  const [orgName, setOrgName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      await session.set(await post<AuthResponse>(path, body));
      router.replace("/home");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function submit() {
    if (mode === "login") void go("/auth/login", { email: email.trim(), password });
    else void go("/auth/register", { name: name.trim(), email: email.trim(), password, orgName: orgName.trim() || undefined, inviteToken: params.invite });
  }

  async function google() {
    try {
      const idToken = await googleIdToken();
      if (idToken) await go("/auth/google", { idToken, inviteToken: params.invite });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={[st.wrap, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 30 }]} keyboardShouldPersistTaps="handled">
        <Caps style={{ color: C.ink2 }}>Vol. 2 · Team dispatch ledger</Caps>
        <Text style={st.h1}>
          Work,{"\n"}in <Text style={{ color: C.signal, fontFamily: F.serifItalic }}>order.</Text>
        </Text>

        {params.invite ? (
          <View style={st.slip}>
            <Text style={st.slipTag}>INVITATION</Text>
            <Text style={st.body}>
              You&apos;ve been invited. {mode === "register" ? "Create an account" : "Sign in"} with {email || "the invited email"} to join.
            </Text>
          </View>
        ) : (
          <Pressable onPress={() => void go("/auth/demo")} disabled={busy} style={({ pressed }) => [st.slip, pressed && { backgroundColor: C.mark }]} accessibilityRole="button">
            <Text style={st.slipTag}>DEMO</Text>
            <Text style={{ fontFamily: F.serif, fontSize: 22, color: C.ink }}>Just looking around?</Text>
            <Text style={st.body}>Open the seeded Atlas Labs organisation as an admin →</Text>
          </Pressable>
        )}

        {(params.ended || params.deleted) && (
          <View style={st.slip} accessibilityRole="alert">
            <Text style={st.slipTag}>SIGNED OUT</Text>
            <Text style={st.body}>
              {params.deleted ? "Your account was deleted." : "This session was ended from another device or your password changed."}
            </Text>
          </View>
        )}

        <View style={st.tabs} accessibilityRole="tablist">
          {(["login", "register"] as const).map((m) => (
            <Pressable key={m} onPress={() => setMode(m)} accessibilityRole="tab" accessibilityState={{ selected: mode === m }} style={{ paddingVertical: 8, marginRight: 18 }}>
              <Caps style={{ fontSize: 11, color: mode === m ? C.ink : C.ink3, textDecorationLine: mode === m ? "underline" : "none", textDecorationColor: C.signal }}>
                {m === "login" ? "Sign in" : "Create account"}
              </Caps>
            </Pressable>
          ))}
        </View>

        <GoogleButton onNative={google} onWebToken={(idToken) => void go("/auth/google", { idToken, inviteToken: params.invite })} />
        <View style={st.or}>
          <View style={st.rule} />
          <Caps style={{ color: C.ink3, fontSize: 9.5 }}>or with email</Caps>
          <View style={st.rule} />
        </View>

        {mode === "register" && <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" />}
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          textContentType={mode === "login" ? "password" : "newPassword"}
          onSubmitEditing={submit}
        />
        {mode === "register" && !params.invite && (
          <Field label="Organisation (optional)" value={orgName} onChangeText={setOrgName} placeholder="Leave empty if a teammate invited you" />
        )}
        {error && <Text style={{ fontFamily: F.monoBold, color: C.signal }}>{error}</Text>}
        <Btn label={busy ? "One moment…" : mode === "login" ? "Sign in" : "Create account"} variant="signal" onPress={submit} disabled={busy} />
        {mode === "login" ? (
          <Btn small variant="ghost" label="Forgot password?" onPress={() => router.push({ pathname: "/forgot", params: { email } })} style={{ alignSelf: "flex-start" }} />
        ) : (
          !params.invite && <Text style={{ fontFamily: F.mono, fontSize: 11, color: C.ink2 }}>We&apos;ll email a link to confirm your address.</Text>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Native: @react-native-google-signin (dev build). Web preview: Google Identity Services button. */
function GoogleButton({ onNative, onWebToken }: { onNative: () => void; onWebToken: (t: string) => void }) {
  const status = googleStatus();
  const webRef = useRef<HostInstance>(null);
  const [web, setWeb] = useState<"loading" | "on" | "off">("loading");

  useEffect(() => {
    if (Platform.OS !== "web") return;
    api<{ google: boolean; googleWebClientId: string | null }>("/auth/providers")
      .then((p) => {
        if (!p.google || !p.googleWebClientId) return setWeb("off");
        setWeb("on");
        const init = () => {
          const g = (globalThis as { google?: { accounts: { id: { initialize: (o: object) => void; renderButton: (el: unknown, o: object) => void } } } }).google;
          if (!g || !webRef.current) return;
          g.accounts.id.initialize({ client_id: p.googleWebClientId, callback: (r: { credential: string }) => onWebToken(r.credential) });
          g.accounts.id.renderButton(webRef.current, { theme: "outline", size: "large", shape: "rectangular", text: "continue_with", width: 320 });
        };
        const s = document.createElement("script");
        s.src = "https://accounts.google.com/gsi/client";
        s.async = true;
        s.onload = init;
        document.head.appendChild(s);
      })
      .catch(() => setWeb("off"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (Platform.OS === "web" && web === "on") return <View ref={webRef} style={{ minHeight: 44 }} />;
  const reason = Platform.OS === "web" ? "Not configured on the server" : status.ok ? null : status.reason;
  return (
    <View style={{ gap: 4 }}>
      <Pressable
        disabled={!!reason}
        onPress={onNative}
        accessibilityRole="button"
        accessibilityLabel="Continue with Google"
        style={({ pressed }) => [st.gbtn, !reason && shadow(), pressed && { transform: [{ translateX: 1 }, { translateY: 1 }] }, !!reason && { opacity: 0.5 }]}
      >
        <Text style={{ fontSize: 17, fontWeight: "700", color: "#4285F4" }}>G</Text>
        <Text style={{ fontFamily: F.monoBold, fontSize: 13, color: C.ink }}>Continue with Google</Text>
      </Pressable>
      {reason && <Caps style={{ fontSize: 9, color: C.ink3 }}>{reason}</Caps>}
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { paddingHorizontal: 22, gap: 16 },
  h1: { fontFamily: F.serif, fontSize: 76, lineHeight: 70, color: C.ink, letterSpacing: -1.5, marginBottom: 6 },
  slip: { borderWidth: 1.5, borderStyle: "dashed", borderColor: C.ink, backgroundColor: C.card, padding: 14, gap: 6, marginTop: 6 },
  slipTag: { position: "absolute", top: -9, left: 12, backgroundColor: C.paper, paddingHorizontal: 6, fontFamily: F.mono, fontSize: 9.5, letterSpacing: 1.2, color: C.ink },
  body: { fontFamily: F.mono, fontSize: 12, color: C.ink2, lineHeight: 18 },
  tabs: { flexDirection: "row", borderBottomWidth: 1.5, borderColor: C.ink, marginTop: 6 },
  gbtn: { flexDirection: "row", gap: 10, alignItems: "center", justifyContent: "center", minHeight: 46, borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card },
  or: { flexDirection: "row", alignItems: "center", gap: 10 },
  rule: { flex: 1, height: 1, backgroundColor: C.hair },
});
