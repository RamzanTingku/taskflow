import type { BoardSummaryDTO, WorkspaceDTO } from "@taskflow/shared";
import { router, Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Caps, Stamp } from "@/components/ui";
import { api, post, session } from "@/lib/api";
import { registerForPush } from "@/lib/push";
import { C, F, ROMAN } from "@/lib/theme";

export default function Boards() {
  const [workspaces, setWorkspaces] = useState<WorkspaceDTO[]>([]);
  const [wsId, setWsId] = useState<string | null>(null);
  const [boards, setBoards] = useState<BoardSummaryDTO[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pushStatus, setPushStatus] = useState<string>("…");
  const me = session.get()?.user;

  const load = useCallback(async () => {
    const ws = await api<WorkspaceDTO[]>("/workspaces");
    setWorkspaces(ws);
    const id = wsId ?? ws.find((w) => w.name === "Atlas")?.id ?? ws[0]?.id ?? null;
    setWsId(id);
    if (id) setBoards(await api<BoardSummaryDTO[]>(`/workspaces/${id}/boards`));
  }, [wsId]);

  useEffect(() => {
    load().catch(() => router.replace("/login"));
  }, [load]);
  useEffect(() => {
    registerForPush().then(setPushStatus, (e) => setPushStatus(`error: ${(e as Error).message}`));
  }, []);

  async function signOut() {
    const rt = session.get()?.refreshToken;
    if (rt) post("/auth/logout", { refreshToken: rt }).catch(() => {});
    await session.set(null);
    router.replace("/login");
  }

  const ws = workspaces.find((w) => w.id === wsId);

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={signOut} accessibilityLabel="Sign out" hitSlop={10}>
              {me && <Stamp text={me.initials} />}
            </Pressable>
          ),
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={C.ink}
            onRefresh={async () => {
              setRefreshing(true);
              await load().finally(() => setRefreshing(false));
            }}
          />
        }
      >
        <View style={st.head}>
          <Text style={st.h1}>Boards</Text>
          <Caps style={{ color: C.ink2 }}>
            {ws ? `${ws.name} / ${ws.key} / ${ws.role}` : "Loading"}
          </Caps>
        </View>

        {workspaces.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.wsRow}>
            {workspaces.map((w) => (
              <Pressable key={w.id} onPress={() => setWsId(w.id)} style={[st.wsChip, w.id === wsId && st.wsChipOn]}>
                <Caps style={{ color: w.id === wsId ? C.paper : C.ink }}>{w.name}</Caps>
              </Pressable>
            ))}
          </ScrollView>
        )}

        <View style={st.ledger}>
          {boards?.map((b, i) => {
            const pct = b.taskCount ? b.doneCount / b.taskCount : 0;
            return (
              <Pressable
                key={b.id}
                onPress={() => router.push({ pathname: "/board/[id]", params: { id: b.id } })}
                style={({ pressed }) => [st.row, pressed && { backgroundColor: C.mark }]}
                accessibilityRole="button"
              >
                <Text style={st.roman}>{ROMAN[i] ?? i + 1}.</Text>
                <View style={{ flex: 1, gap: 8 }}>
                  <Text style={st.boardName}>{b.name}</Text>
                  <View style={st.progress}>
                    <View style={[st.progressFill, { width: `${Math.round(pct * 100)}%` }]} />
                  </View>
                  <Caps style={{ color: C.ink2 }}>
                    {b.doneCount}/{b.taskCount} shipped
                  </Caps>
                </View>
                <Text style={st.arrow}>→</Text>
              </Pressable>
            );
          })}
        </View>
        {Platform.OS !== "web" && <Caps style={{ color: C.ink3, padding: 20 }}>Push: {pushStatus}</Caps>}
      </ScrollView>
    </>
  );
}

const st = StyleSheet.create({
  head: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 14, gap: 6 },
  h1: { fontFamily: F.serif, fontSize: 56, lineHeight: 58, color: C.ink },
  wsRow: { paddingHorizontal: 20, gap: 8, paddingBottom: 14 },
  wsChip: { borderWidth: 1.5, borderColor: C.ink, paddingHorizontal: 10, paddingVertical: 6 },
  wsChipOn: { backgroundColor: C.ink },
  ledger: { marginHorizontal: 20, borderTopWidth: 3, borderTopColor: C.ink },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: C.ink },
  roman: { fontFamily: F.serifItalic, fontSize: 26, color: C.ink3, width: 40 },
  boardName: { fontFamily: F.serif, fontSize: 30, lineHeight: 32, color: C.ink },
  progress: { height: 10, borderWidth: 1.5, borderColor: C.ink },
  progressFill: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: C.ink },
  arrow: { fontFamily: F.serif, fontSize: 28, color: C.ink },
});
