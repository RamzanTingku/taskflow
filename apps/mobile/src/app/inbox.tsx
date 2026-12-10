import { WS, type NotificationDTO } from "@taskflow/shared";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, Btn, Caps, timeAgo } from "@/components/ui";
import { api, post } from "@/lib/api";
import { openFromData, registerForPush } from "@/lib/push";
import { useSocket } from "@/lib/socket";
import { app, useApp } from "@/lib/store";
import { C, F } from "@/lib/theme";

export default function Inbox() {
  const insets = useSafeAreaInsets();
  const socket = useSocket();
  const { unread } = useApp();
  const [items, setItems] = useState<NotificationDTO[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [push, setPush] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await api<{ unread: number; items: NotificationDTO[] }>("/notifications");
    setItems(r.items);
    app.setUnread(r.unread);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!socket) return;
    const onNote = (n: NotificationDTO) => setItems((l) => [n, ...l.filter((x) => x.id !== n.id)]);
    socket.on(WS.NOTIFICATION, onNote);
    return () => {
      socket.off(WS.NOTIFICATION, onNote);
    };
  }, [socket]);

  function open(n: NotificationDTO) {
    if (!n.readAt) {
      void post(`/notifications/${n.id}/read`);
      setItems((l) => l.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
      app.setUnread(Math.max(0, app.get().unread - 1));
    }
    openFromData(n);
  }

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={st.head}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))} hitSlop={10} accessibilityRole="button">
          <Caps style={{ color: C.ink2 }}>← Back</Caps>
        </Pressable>
        <Text style={st.h1}>Inbox</Text>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Caps style={{ color: C.ink2 }}>{unread} unread</Caps>
          {unread > 0 && (
            <Btn
              small
              variant="ghost"
              label="Mark all read"
              onPress={async () => {
                await post("/notifications/read");
                app.setUnread(0);
                setItems((l) => l.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
              }}
            />
          )}
        </View>
      </View>
      <FlatList
        data={items}
        keyExtractor={(n) => n.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load().finally(() => setRefreshing(false));
            }}
          />
        }
        ListEmptyComponent={<Text style={st.empty}>Nothing yet. Assignments, mentions, comments and moves land here.</Text>}
        renderItem={({ item: n }) => (
          <Pressable onPress={() => open(n)} style={({ pressed }) => [st.row, !n.readAt && { backgroundColor: "#fbf6dd" }, pressed && { backgroundColor: C.mark }]} accessibilityRole="button">
            <Avatar user={n.actor} size={30} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: F.monoBold, fontSize: 13, color: C.ink }}>
                {!n.readAt && <Text style={{ color: C.signal }}>● </Text>}
                {n.title}
              </Text>
              <Text style={{ fontFamily: F.mono, fontSize: 11.5, color: C.ink2 }} numberOfLines={2}>
                {n.body}
              </Text>
            </View>
            <Caps style={{ color: C.ink3, fontSize: 9 }}>{timeAgo(n.createdAt)}</Caps>
          </Pressable>
        )}
        ListFooterComponent={
          <View style={st.push}>
            <Caps>Push to this device</Caps>
            <Text style={{ fontFamily: F.mono, fontSize: 11.5, color: C.ink2 }}>
              Get assignments and mentions on your lock screen. Needs a development build on a real device.
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Btn small label="Turn on" onPress={async () => setPush(await registerForPush().catch((e: Error) => e.message))} />
              <Btn small variant="ghost" label="Send a test" onPress={() => void post("/push/test")} />
            </View>
            {push && <Caps style={{ fontSize: 9.5, color: C.ink2 }}>{push}</Caps>}
          </View>
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}
      />
    </View>
  );
}

const st = StyleSheet.create({
  head: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 6, borderBottomWidth: 3, borderColor: C.ink },
  h1: { fontFamily: F.serif, fontSize: 52, lineHeight: 54, color: C.ink },
  row: { flexDirection: "row", gap: 12, alignItems: "flex-start", paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderStyle: "dashed", borderColor: C.hair },
  empty: { margin: 16, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.ink, padding: 18, fontFamily: F.mono, fontSize: 12, color: C.ink2, textAlign: "center" },
  push: { margin: 16, borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, padding: 12, gap: 10 },
});
