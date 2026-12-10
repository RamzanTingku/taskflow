import type { MeDTO, SessionDTO } from "@taskflow/shared";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, Btn, Caps, Field, timeAgo } from "@/components/ui";
import { ApiError, api, del, getProviders, patch, post, session, signOut } from "@/lib/api";
import { app } from "@/lib/store";
import { C, F } from "@/lib/theme";

type Note = { ok?: string; err?: string };

export default function Account() {
  const insets = useSafeAreaInsets();
  const [me, setMe] = useState<MeDTO | null>(session.get()?.user ?? null);
  const [sessions, setSessions] = useState<SessionDTO[]>([]);
  const [name, setName] = useState(me?.name ?? "");
  const [pw, setPw] = useState({ current: "", next: "", again: "" });
  const [del_, setDel] = useState({ email: "", password: "" });
  const [notes, setNotes] = useState<Record<string, Note>>({});
  const note = (k: string, n: Note) => setNotes((x) => ({ ...x, [k]: n }));
  const fail = (k: string) => (e: unknown) => note(k, { err: (e as Error).message });

  const [mailOn, setMailOn] = useState(false);
  useEffect(() => {
    void getProviders().then((p) => setMailOn(p.email));
  }, []);

  const load = useCallback(async () => {
    const [m, s] = await Promise.all([api<MeDTO>("/auth/me"), api<SessionDTO[]>("/auth/sessions")]);
    await session.setUser(m);
    setMe(m);
    setName(m.name);
    setSessions(s);
  }, []);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  if (!me) return null;
  const demo = me.isDemo;

  const msg = (k: string) =>
    notes[k]?.ok ? <Text style={st.ok}>{notes[k]!.ok}</Text> : notes[k]?.err ? <Text style={st.err}>{notes[k]!.err}</Text> : null;

  const confirmDanger = (title: string, msg: string, action: string, go: () => void) =>
    Platform.OS === "web"
      ? globalThis.confirm?.(msg) && go()
      : Alert.alert(title, msg, [
          { text: "Cancel", style: "cancel" },
          { text: action, style: "destructive", onPress: go },
        ]);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: insets.bottom + 50, gap: 16 }} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))} hitSlop={10} accessibilityRole="button">
          <Caps style={{ color: C.ink2 }}>← Back</Caps>
        </Pressable>
        <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Avatar user={me} size={44} />
          <Text style={st.h1}>Account</Text>
        </View>
        {demo && (
          <View style={st.slip}>
            <Text style={st.slipTag}>DEMO</Text>
            <Text style={st.body}>This is the shared demo account, so these controls are off. Create your own account to try them.</Text>
          </View>
        )}

        {/* ---- Profile ---- */}
        <Text style={st.label}>PROFILE</Text>
        <Field label="Name" value={name} onChangeText={setName} editable={!demo} maxLength={80} />
        <Btn
          small
          label="Save name"
          disabled={demo || !name.trim() || name.trim() === me.name}
          style={{ alignSelf: "flex-start" }}
          onPress={() =>
            patch<MeDTO>("/auth/me", { name: name.trim() }).then(async (m) => {
              await session.setUser(m);
              setMe(m);
              note("profile", { ok: "Saved" });
            }, fail("profile"))
          }
        />
        {msg("profile")}
        <View style={{ gap: 6 }}>
          <Caps style={{ color: C.ink2, fontSize: 9.5 }}>Email</Caps>
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Text style={{ fontFamily: F.monoBold, fontSize: 13, color: C.ink }}>{me.email}</Text>
            {(me.emailVerified || mailOn) && (
              <Text style={[st.pill, !me.emailVerified && { backgroundColor: C.mark }]}>{me.emailVerified ? "VERIFIED" : "NOT VERIFIED"}</Text>
            )}
          </View>
          {mailOn && !me.emailVerified && !demo && (
            <>
              <Text style={st.hint}>Confirm it to invite people and to join organisations that invited this address.</Text>
              <Btn small label="Send link again" style={{ alignSelf: "flex-start" }} onPress={() => post("/auth/verify-email/send").then(() => note("email", { ok: `Link sent to ${me.email}` }), fail("email"))} />
            </>
          )}
          {msg("email")}
        </View>

        {/* ---- Password ---- */}
        <Text style={st.label}>SIGN-IN METHODS</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Text style={st.pill}>{me.hasPassword ? "✓ PASSWORD" : "NO PASSWORD"}</Text>
          <Text style={st.pill}>{me.hasGoogle ? "✓ GOOGLE" : "GOOGLE NOT LINKED"}</Text>
        </View>
        {me.hasPassword && <Field label="Current password" value={pw.current} onChangeText={(v) => setPw({ ...pw, current: v })} secureTextEntry autoComplete="current-password" editable={!demo} />}
        <Field label={me.hasPassword ? "New password" : "Add a password"} value={pw.next} onChangeText={(v) => setPw({ ...pw, next: v })} secureTextEntry autoComplete="new-password" textContentType="newPassword" editable={!demo} />
        <Field label="Again" value={pw.again} onChangeText={(v) => setPw({ ...pw, again: v })} secureTextEntry autoComplete="new-password" editable={!demo} />
        <Btn
          small
          variant="ink"
          label={me.hasPassword ? "Change password" : "Add password"}
          disabled={demo || pw.next.length < 8}
          style={{ alignSelf: "flex-start" }}
          onPress={async () => {
            if (pw.next !== pw.again) return note("password", { err: "The new passwords don't match" });
            try {
              await post("/auth/password", { currentPassword: pw.current || undefined, newPassword: pw.next });
              setPw({ current: "", next: "", again: "" });
              note("password", { ok: me.hasPassword ? "Changed. Your other devices were signed out." : "Password added" });
              await load();
            } catch (e) {
              fail("password")(e);
            }
          }}
        />
        {msg("password")}

        {/* ---- Sessions ---- */}
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={st.label}>SIGNED IN · {sessions.length}</Text>
          {sessions.length > 1 && !demo && (
            <Btn
              small
              variant="ghost"
              label="Sign out others"
              onPress={() =>
                post("/auth/sessions/revoke-others").then(() => {
                  setSessions((l) => l.filter((s) => s.current));
                  note("sessions", { ok: "Signed out everywhere else" });
                }, fail("sessions"))
              }
            />
          )}
        </View>
        {sessions.map((s) => (
          <View key={s.id} style={st.sess}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: F.monoBold, fontSize: 12.5, color: C.ink }}>
                {s.device}
                {s.current ? "  · this device" : ""}
              </Text>
              <Text style={st.hint}>
                Signed in {timeAgo(s.startedAt)} ago · active {timeAgo(s.lastActiveAt)} ago
              </Text>
            </View>
            {s.current ? (
              <Btn
                small
                label="Sign out"
                onPress={async () => {
                  await signOut();
                  router.replace("/login");
                }}
              />
            ) : (
              <Btn small variant="ghost" label="Sign out" disabled={demo} onPress={() => del(`/auth/sessions/${s.id}`).then(() => setSessions((l) => l.filter((x) => x.id !== s.id)), fail("sessions"))} />
            )}
          </View>
        ))}
        {msg("sessions")}

        {/* ---- Delete ---- */}
        <View style={st.danger}>
          <Text style={[st.label, { color: C.signal, borderColor: C.signal }]}>DELETE ACCOUNT</Text>
          <Text style={st.hint}>
            Removes you from every organisation with your comments, uploads and notifications. Tickets stay with the team. If you&apos;re the last owner of a team, make
            someone else an owner first.
          </Text>
          <Field label={`Type ${me.email}`} value={del_.email} onChangeText={(v) => setDel({ ...del_, email: v })} autoCapitalize="none" keyboardType="email-address" editable={!demo} />
          {me.hasPassword && <Field label="Password" value={del_.password} onChangeText={(v) => setDel({ ...del_, password: v })} secureTextEntry editable={!demo} />}
          <Btn
            small
            variant="signal"
            label="Delete account"
            disabled={demo || del_.email.trim().toLowerCase() !== me.email}
            style={{ alignSelf: "flex-start" }}
            onPress={() =>
              confirmDanger("Delete account?", "This can't be undone.", "Delete", async () => {
                try {
                  await del("/auth/me", { confirmEmail: del_.email.trim(), password: del_.password || undefined });
                  await session.set(null);
                  app.setOrgs([]);
                  router.replace({ pathname: "/login", params: { deleted: "1" } });
                } catch (e) {
                  note("delete", { err: e instanceof ApiError && e.status === 409 ? `${(e as Error).message}. Change roles on the People screen.` : (e as Error).message });
                }
              })
            }
          />
          {msg("delete")}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  h1: { fontFamily: F.serif, fontSize: 50, lineHeight: 52, color: C.ink },
  label: { fontFamily: F.mono, fontSize: 10, letterSpacing: 1, color: C.ink, borderBottomWidth: 1, borderColor: C.ink, paddingBottom: 4, marginTop: 8 },
  hint: { fontFamily: F.mono, fontSize: 11, color: C.ink2 },
  pill: { borderWidth: 1, borderColor: C.ink, paddingHorizontal: 5, paddingVertical: 1, fontFamily: F.mono, fontSize: 9, letterSpacing: 0.8, color: C.ink },
  ok: { fontFamily: F.monoBold, fontSize: 12, color: C.ok },
  err: { fontFamily: F.monoBold, fontSize: 12, color: C.signal },
  sess: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderStyle: "dashed", borderColor: C.hair },
  danger: { borderWidth: 1.5, borderColor: C.signal, backgroundColor: C.card, padding: 14, gap: 12, marginTop: 10 },
  slip: { borderWidth: 1.5, borderStyle: "dashed", borderColor: C.ink, padding: 14, paddingTop: 16, backgroundColor: C.card },
  slipTag: { position: "absolute", top: -8, left: 10, backgroundColor: C.paper, paddingHorizontal: 5, fontFamily: F.mono, fontSize: 9, letterSpacing: 1.2, color: C.ink },
  body: { fontFamily: F.mono, fontSize: 12, lineHeight: 18, color: C.ink },
});
