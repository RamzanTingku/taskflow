import type { AuthTokens, UserDTO } from "@taskflow/shared";
import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Btn, Caps } from "@/components/ui";
import { post, session } from "@/lib/api";
import { C, F } from "@/lib/theme";

export default function Login() {
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await post<AuthTokens & { user: UserDTO }>(path, body);
      await session.set(res);
      router.replace("/boards");
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg.includes("Network") || msg.includes("fetch") ? "Can't reach the server. It may be waking up; try again in 30 s." : msg);
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={[st.wrap, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <Caps style={{ color: C.ink2 }}>Vol. 1 — Team dispatch ledger</Caps>
        <Text style={st.hero}>
          Work,{"\n"}in <Text style={{ color: C.signal, fontFamily: F.serifItalic }}>order.</Text>
        </Text>

        <View style={st.slip}>
          <View style={st.slipTag}>
            <Caps>Visitor pass</Caps>
          </View>
          <Text style={{ fontFamily: F.serif, fontSize: 24, color: C.ink }}>Just looking around?</Text>
          <Text style={st.body}>Enter a seeded workspace as an admin. Long-press a ticket to dispatch it to another column.</Text>
          <Btn label="Enter the demo →" variant="signal" disabled={busy} onPress={() => go("/auth/demo")} />
        </View>

        <View style={st.rule} />
        <Caps>Sign in</Caps>
        <View style={{ gap: 18 }}>
          <View>
            <Caps style={{ color: C.ink2, fontSize: 9 }}>Email</Caps>
            <TextInput
              style={st.input}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              textContentType="emailAddress"
            />
          </View>
          <View>
            <Caps style={{ color: C.ink2, fontSize: 9 }}>Password</Caps>
            <TextInput
              style={st.input}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              onSubmitEditing={() => go("/auth/login", { email, password })}
            />
          </View>
          {error && <Text style={[st.body, { color: C.signal, fontFamily: F.monoBold }]}>✕ {error}</Text>}
          <Btn label="Sign in →" variant="ink" disabled={busy || !email || !password} onPress={() => go("/auth/login", { email, password })} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  wrap: { paddingHorizontal: 24, gap: 22, maxWidth: 560, width: "100%", alignSelf: "center" },
  hero: { fontFamily: F.serif, fontSize: 84, lineHeight: 80, color: C.ink, letterSpacing: -2 },
  slip: { borderWidth: 1.5, borderStyle: "dashed", borderColor: C.ink, backgroundColor: C.card, padding: 16, paddingTop: 20, gap: 12 },
  slipTag: { position: "absolute", top: -8, left: 12, backgroundColor: C.paper, paddingHorizontal: 6 },
  body: { fontFamily: F.mono, fontSize: 12, lineHeight: 18, color: C.ink2 },
  rule: { height: 3, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.ink, marginTop: 8 },
  input: { borderBottomWidth: 1.5, borderColor: C.ink, paddingVertical: 10, fontFamily: F.mono, fontSize: 15, color: C.ink },
});
