import { hasOrgRole, type InviteDTO, type MemberDTO, type OrgRole } from "@taskflow/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, Btn, Caps, Field, Select, timeAgo } from "@/components/ui";
import { api, del, patch, post, session } from "@/lib/api";
import { app, useApp } from "@/lib/store";
import { C, F, ROLE_COPY } from "@/lib/theme";

const roleOpts = (roles: OrgRole[]) => roles.map((r) => ({ value: r, label: r.charAt(0) + r.slice(1).toLowerCase(), hint: ROLE_COPY[r] }));

export default function People() {
  const insets = useSafeAreaInsets();
  const { orgId, orgs } = useApp();
  const org = orgs.find((o) => o.id === orgId);
  const me = session.get()?.user;
  const [members, setMembers] = useState<MemberDTO[]>([]);
  const [invites, setInvites] = useState<InviteDTO[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("MEMBER");
  const isAdmin = !!org && hasOrgRole(org.role, "ADMIN");
  const isOwner = org?.role === "OWNER";

  const [rev, setRev] = useState(0);
  const load = async () => setRev((r) => r + 1);
  useEffect(() => {
    if (!orgId) return;
    api<MemberDTO[]>(`/orgs/${orgId}/members`).then(setMembers, () => {});
    if (isAdmin) api<InviteDTO[]>(`/orgs/${orgId}/invites`).then(setInvites, () => {});
  }, [orgId, isAdmin, rev]);

  if (!org) return null;

  async function invite() {
    try {
      const i = await post<InviteDTO>(`/orgs/${orgId}/invites`, { email: email.trim(), role });
      setEmail("");
      await load();
      app.toast(`Invite emailed to ${i.email}`);
      if (i.link) await Share.share({ message: `Join ${org!.name} on TaskFlow: ${i.link}` }).catch(() => {});
    } catch (e) {
      app.toast((e as Error).message, { err: true });
    }
  }

  async function changeRole(m: MemberDTO, r: OrgRole) {
    try {
      await patch(`/orgs/${orgId}/members/${m.user.id}`, { role: r });
      app.toast(`${m.user.name} is now ${r.toLowerCase()}`);
      await load();
    } catch (e) {
      app.toast((e as Error).message, { err: true });
    }
  }

  function remove(m: MemberDTO) {
    const self = m.user.id === me?.id;
    const go = async () => {
      try {
        await del(`/orgs/${orgId}/members/${m.user.id}`);
        if (self) router.replace("/home");
        else await load();
      } catch (e) {
        app.toast((e as Error).message, { err: true });
      }
    };
    const msg = self ? `Leave ${org!.name}? You lose access straight away.` : `Remove ${m.user.name}? They lose access immediately.`;
    if (Platform.OS === "web") globalThis.confirm?.(msg) && void go();
    else Alert.alert(self ? "Leave organisation" : "Remove member", msg, [{ text: "Cancel", style: "cancel" }, { text: self ? "Leave" : "Remove", style: "destructive", onPress: () => void go() }]);
  }

  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: insets.bottom + 40, gap: 14 }} keyboardShouldPersistTaps="handled">
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))} hitSlop={10} accessibilityRole="button">
        <Caps style={{ color: C.ink2 }}>← {org.name}</Caps>
      </Pressable>
      <Text style={st.h1}>People</Text>

      {isAdmin && (
        <View style={st.box}>
          <Caps>Invite someone</Caps>
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="name@company.com" />
          <Select label="As" value={role} onChange={setRole} options={roleOpts(isOwner ? ["ADMIN", "MEMBER", "VIEWER"] : ["MEMBER", "VIEWER"])} />
          <Btn label="Send invite" variant="ink" disabled={!email.includes("@")} onPress={() => void invite()} />
          <Text style={{ fontFamily: F.mono, fontSize: 10.5, color: C.ink2 }}>They get an email (valid 7 days), plus a notification if they already use TaskFlow. You can share the link too.</Text>
        </View>
      )}

      <View style={st.label}>
        <Caps>Members · {members.length}</Caps>
      </View>
      {members.map((m) => {
        const self = m.user.id === me?.id;
        const editable = isAdmin && !self && (isOwner || m.role !== "OWNER");
        return (
          <View key={m.user.id} style={st.row}>
            <Avatar user={m.user} size={34} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: F.monoBold, fontSize: 13, color: C.ink }}>
                {m.user.name}
                {self ? "  (you)" : ""}
              </Text>
              <Text style={{ fontFamily: F.mono, fontSize: 10.5, color: C.ink2 }} numberOfLines={1}>
                {m.user.email}
              </Text>
            </View>
            {editable ? (
              <Select compact title={`Role for ${m.user.name}`} value={m.role} onChange={(r) => void changeRole(m, r)} options={roleOpts(isOwner ? ["OWNER", "ADMIN", "MEMBER", "VIEWER"] : ["ADMIN", "MEMBER", "VIEWER"])} />
            ) : (
              <Text style={[st.pill, m.role === "OWNER" && { backgroundColor: C.ink, color: C.card }]}>{m.role}</Text>
            )}
            {(editable || self) && (
              <Pressable onPress={() => remove(m)} hitSlop={8} accessibilityRole="button" accessibilityLabel={self ? "Leave organisation" : `Remove ${m.user.name}`}>
                <Text style={{ fontFamily: F.mono, fontSize: 14, color: C.signal }}>✕</Text>
              </Pressable>
            )}
          </View>
        );
      })}

      {isAdmin && (
        <>
          <View style={st.label}>
            <Caps>Pending invites · {invites.length}</Caps>
          </View>
          {invites.length === 0 && <Text style={{ fontFamily: F.mono, fontSize: 12, color: C.ink3 }}>No open invites.</Text>}
          {invites.map((i) => (
            <View key={i.id} style={st.row}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: F.monoBold, fontSize: 12.5, color: C.ink }}>{i.email}</Text>
                <Text style={{ fontFamily: F.mono, fontSize: 10.5, color: C.ink2 }}>
                  {i.role.toLowerCase()} · by {i.invitedBy}, {timeAgo(i.createdAt)} ago
                </Text>
              </View>
              <Btn small variant="ghost" label="Revoke" onPress={async () => (await del(`/orgs/${orgId}/invites/${i.id}`), load())} />
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  h1: { fontFamily: F.serif, fontSize: 52, lineHeight: 54, color: C.ink },
  box: { borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, padding: 14, gap: 12 },
  label: { borderBottomWidth: 3, borderColor: C.ink, paddingBottom: 4, marginTop: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderColor: C.hair },
  pill: { borderWidth: 1, borderColor: C.ink, paddingHorizontal: 6, paddingVertical: 2, fontFamily: F.mono, fontSize: 9.5, letterSpacing: 0.8, color: C.ink },
});
