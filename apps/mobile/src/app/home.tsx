import { hasOrgRole, WS, type MeDTO, type OrgDTO, type ProjectSummaryDTO } from "@taskflow/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, Btn, Caps, Field, Seg, Select, Sheet } from "@/components/ui";
import { api, getProviders, post, session, signOut } from "@/lib/api";
import { registerForPush } from "@/lib/push";
import { useSocket } from "@/lib/socket";
import { app, useApp } from "@/lib/store";
import { C, F, ROLE_COPY, shadow } from "@/lib/theme";

const NEW_ORG = "__new__";

export default function Home() {
  const insets = useSafeAreaInsets();
  const { orgId, orgs, unread } = useApp();
  const socket = useSocket();
  const [me, setMe] = useState<MeDTO | undefined>(session.get()?.user);
  const [projects, setProjects] = useState<ProjectSummaryDTO[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState<"project" | "org" | null>(null);
  const [push, setPush] = useState<string | null>(null);
  const [mailOn, setMailOn] = useState(false);
  useEffect(() => {
    void getProviders().then((p) => setMailOn(p.email));
  }, []);

  const load = useCallback(async () => {
    if (!session.get()) return router.replace("/login");
    const [orgList, fresh] = await Promise.all([api<OrgDTO[]>("/orgs"), api<MeDTO>("/auth/me")]);
    app.setOrgs(orgList);
    await session.setUser(fresh);
    setMe(fresh);
    const id = app.get().orgId;
    setProjects(id ? await api<ProjectSummaryDTO[]>(`/orgs/${id}/projects`) : []);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => !session.get() && router.replace("/login"));
    }, [load]),
  );
  useEffect(() => {
    if (!socket) return;
    const onAccess = () => void load();
    socket.on(WS.ACCESS_CHANGED, onAccess);
    return () => {
      socket.off(WS.ACCESS_CHANGED, onAccess);
    };
  }, [socket, load]);

  const org = orgs.find((o) => o.id === orgId);
  const isAdmin = !!org && hasOrgRole(org.role, "ADMIN");

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={[st.wrap, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40 }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load().finally(() => setRefreshing(false));
            }}
          />
        }
      >
        <View style={st.top}>
          <Text style={st.word}>
            Task<Text style={{ color: C.signal }}>flow.</Text>
          </Text>
          <Pressable onPress={() => router.push("/inbox")} style={st.bell} accessibilityRole="button" accessibilityLabel={`Inbox, ${unread} unread`}>
            <Text style={{ fontSize: 15 }}>🔔︎</Text>
            {unread > 0 && (
              <View style={st.badge}>
                <Text style={{ fontFamily: F.monoBold, fontSize: 9, color: C.card }}>{unread > 99 ? "99+" : unread}</Text>
              </View>
            )}
          </Pressable>
        </View>

        {mailOn && me && !me.emailVerified && !me.isDemo && (
          <Pressable onPress={() => router.push("/account")} style={st.verify} accessibilityRole="button">
            <Text style={{ fontFamily: F.mono, fontSize: 11.5, color: C.ink, lineHeight: 17 }}>
              <Text style={{ fontFamily: F.monoBold }}>Confirm {me.email}.</Text> Until then you can&apos;t invite people. Tap to resend the link.
            </Text>
          </Pressable>
        )}

        <Select
          title="Organisation"
          value={orgId ?? ""}
          options={[
            ...orgs.map((o) => ({
              value: o.id,
              label: o.name,
              hint: `${o.memberCount} people · ${o.role.toLowerCase()}`,
              left: (
                <View style={st.logo}>
                  <Text style={{ fontFamily: F.monoBold, fontSize: 9, color: C.paper }}>{o.name.slice(0, 2).toUpperCase()}</Text>
                </View>
              ),
            })),
            { value: NEW_ORG, label: "+ New organisation", hint: "You'll be its owner" },
          ]}
          onChange={(v) => {
            if (v === NEW_ORG) return setSheet("org");
            app.setOrg(v);
            setProjects(null);
            void load();
          }}
        />

        <View style={st.label}>
          <Caps>Projects · {projects?.length ?? "…"}</Caps>
          {isAdmin && (
            <Pressable onPress={() => setSheet("project")} hitSlop={10} accessibilityRole="button" accessibilityLabel="New project">
              <Text style={{ fontFamily: F.mono, fontSize: 20, color: C.ink }}>+</Text>
            </Pressable>
          )}
        </View>

        {projects?.map((p) => {
          const pct = p.taskCount ? Math.round((p.doneCount / p.taskCount) * 100) : 0;
          return (
            <Pressable
              key={p.id}
              onPress={() => router.push({ pathname: "/project/[id]", params: { id: p.id } })}
              style={({ pressed }) => [st.proj, pressed ? { transform: [{ translateX: 1 }, { translateY: 1 }] } : shadow(4)]}
              accessibilityRole="button"
              accessibilityLabel={`${p.name}, ${p.taskCount} tickets`}
            >
              <View style={[st.projEdge, { backgroundColor: p.color }]} />
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <Caps style={{ color: C.ink2 }}>{p.key}</Caps>
                {p.visibility === "PRIVATE" && <Text style={st.pill}>PRIVATE</Text>}
                {!p.access.canEdit && <Text style={st.pill}>READ-ONLY</Text>}
              </View>
              <Text style={st.projName}>{p.name}</Text>
              <View style={st.bar}>
                <View style={{ width: `${pct}%`, height: "100%", backgroundColor: p.color }} />
              </View>
              <Caps style={{ color: C.ink2, fontSize: 9.5 }}>
                {p.taskCount} tickets · {p.doneCount} done · {pct}%
              </Caps>
            </Pressable>
          );
        })}
        {projects?.length === 0 && <Text style={st.empty}>No projects you can see yet.{isAdmin ? " Tap + to create one." : ""}</Text>}

        <View style={{ flexDirection: "row", gap: 10 }}>
          <Btn label={isAdmin ? "People & invites" : "People"} onPress={() => router.push("/people")} style={{ flex: 1 }} />
          <Btn label="Account" onPress={() => router.push("/account")} style={{ flex: 1 }} />
        </View>

        {me && org && (
          <View style={st.role}>
            <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
              <Avatar user={me} size={36} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: F.monoBold, fontSize: 13, color: C.ink }}>{me.name}</Text>
                <Caps style={{ fontSize: 9, color: C.ink2 }}>
                  {org.role} in {org.name}
                </Caps>
              </View>
            </View>
            <Text style={{ fontFamily: F.mono, fontSize: 11, color: C.ink2 }}>{ROLE_COPY[org.role]}</Text>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <Btn small label="Push notifications" onPress={async () => setPush(await registerForPush().catch((e: Error) => e.message))} />
              <Btn
                small
                variant="ghost"
                label="Sign out"
                onPress={async () => {
                  await signOut();
                  router.replace("/login");
                }}
              />
            </View>
            {push && <Caps style={{ fontSize: 9.5, color: C.ink2 }}>Push: {push}</Caps>}
          </View>
        )}
      </ScrollView>

      {orgId && <NewProjectSheet visible={sheet === "project"} orgId={orgId} onClose={() => setSheet(null)} onCreated={(p) => router.push({ pathname: "/project/[id]", params: { id: p.id } })} />}
      <NewOrgSheet visible={sheet === "org"} onClose={() => setSheet(null)} onCreated={() => void load()} />
    </View>
  );
}

function NewProjectSheet({ visible, orgId, onClose, onCreated }: { visible: boolean; orgId: string; onClose: () => void; onCreated: (p: ProjectSummaryDTO) => void }) {
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<"ORG" | "PRIVATE">("ORG");
  const [err, setErr] = useState("");
  const words = name.replace(/[^A-Za-z ]/g, "").split(/\s+/).filter(Boolean);
  const raw = (words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? "").slice(0, 3)).toUpperCase().slice(0, 4);
  const key = raw.length < 2 ? (raw + "XX").slice(0, 2) : raw;
  return (
    <Sheet visible={visible} onClose={onClose} title="New project">
      <Field label="Name" value={name} onChangeText={setName} placeholder="Website redesign" autoFocus />
      <Caps style={{ color: C.ink2 }}>Ticket prefix: {key}</Caps>
      <Seg
        value={visibility}
        onChange={setVisibility}
        options={[
          { value: "ORG", label: "Whole org" },
          { value: "PRIVATE", label: "Private" },
        ]}
      />
      <Text style={{ fontFamily: F.mono, fontSize: 11, color: C.ink2 }}>
        {visibility === "ORG" ? "Members can edit, viewers can read." : "Only admins and people you add can see it."}
      </Text>
      {!!err && <Text style={{ fontFamily: F.monoBold, color: C.signal }}>{err}</Text>}
      <Btn
        label="Create project"
        variant="ink"
        disabled={!name.trim()}
        onPress={async () => {
          try {
            const p = await post<ProjectSummaryDTO>(`/orgs/${orgId}/projects`, { name: name.trim(), key, visibility });
            setName("");
            onClose();
            onCreated(p);
          } catch (e) {
            setErr((e as Error).message);
          }
        }}
      />
    </Sheet>
  );
}

function NewOrgSheet({ visible, onClose, onCreated }: { visible: boolean; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  return (
    <Sheet visible={visible} onClose={onClose} title="New organisation">
      <Field label="Name" value={name} onChangeText={setName} placeholder="Northwind Studio" autoFocus />
      <Btn
        label="Create organisation"
        variant="ink"
        disabled={!name.trim()}
        onPress={async () => {
          const o = await post<OrgDTO>("/orgs", { name: name.trim() });
          app.setOrg(o.id);
          setName("");
          onClose();
          onCreated();
        }}
      />
    </Sheet>
  );
}

const st = StyleSheet.create({
  wrap: { paddingHorizontal: 16, gap: 14 },
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  word: { fontFamily: F.serifItalic, fontSize: 38, color: C.ink },
  bell: { width: 42, height: 42, borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: -8, right: -8, minWidth: 18, paddingHorizontal: 3, backgroundColor: C.signal, borderWidth: 1.5, borderColor: C.ink, alignItems: "center" },
  logo: { width: 24, height: 24, backgroundColor: C.ink, alignItems: "center", justifyContent: "center" },
  label: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 1, borderColor: C.ink, paddingBottom: 4, marginTop: 6 },
  proj: { borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, padding: 14, paddingLeft: 20, gap: 8, overflow: "hidden" },
  projEdge: { position: "absolute", left: 0, top: 0, bottom: 0, width: 7 },
  projName: { fontFamily: F.serif, fontSize: 32, lineHeight: 34, color: C.ink },
  pill: { borderWidth: 1, borderColor: C.ink, paddingHorizontal: 4, fontFamily: F.mono, fontSize: 8.5, letterSpacing: 0.8, color: C.ink },
  bar: { height: 6, borderWidth: 1, borderColor: C.ink },
  empty: { borderWidth: 1.5, borderStyle: "dashed", borderColor: C.ink, padding: 18, fontFamily: F.mono, fontSize: 12, color: C.ink2, textAlign: "center" },
  verify: { borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.mark, padding: 10 },
  role: { borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, padding: 12, gap: 10, marginTop: 8 },
});
