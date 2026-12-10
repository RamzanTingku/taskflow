import { hasRole, WS, type ColumnDTO, type PresenceDTO, type TaskDTO, type UserDTO } from "@taskflow/shared";
import * as Haptics from "expo-haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActionSheetIOS,
  Alert,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Btn, Caps, Stamp, TicketCard } from "@/components/ui";
import { post, session } from "@/lib/api";
import { boardStore, useBoard } from "@/lib/boardStore";
import { C, F, ROMAN } from "@/lib/theme";
import { useSocket } from "@/lib/useSocket";

export default function BoardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { board, tasks, flashId } = useBoard();
  const [colIdx, setColIdx] = useState(0);
  const [online, setOnline] = useState<UserDTO[]>([]);
  const [live, setLive] = useState(false);
  const { width } = useWindowDimensions();
  const pager = useRef<FlatList<ColumnDTO>>(null);
  const socket = useSocket();
  const me = session.get()?.user.id;

  useEffect(() => {
    boardStore.load(id);
  }, [id]);

  useEffect(() => {
    if (!socket) return;
    const flash = (t: TaskDTO) => boardStore.upsert(t, true);
    const onConnect = () => {
      setLive(true);
      socket.emit(WS.JOIN_BOARD, id);
      boardStore.load(id);
    };
    socket.on("connect", onConnect);
    socket.on("disconnect", () => setLive(false));
    socket.on(WS.TASK_CREATED, flash);
    socket.on(WS.TASK_UPDATED, flash);
    socket.on(WS.TASK_MOVED, flash);
    socket.on(WS.TASK_DELETED, ({ id: tid }: { id: string }) => boardStore.remove(tid));
    socket.on(WS.COLUMN_CREATED, () => boardStore.load(id));
    socket.on(WS.PRESENCE, (p: PresenceDTO) => p.boardId === id && setOnline(p.users));
    if (socket.connected) onConnect();
    return () => {
      socket.emit(WS.LEAVE_BOARD, id);
      socket.removeAllListeners();
    };
  }, [socket, id]);

  const byColumn = useMemo(() => {
    const m = new Map<string, TaskDTO[]>();
    board?.columns.forEach((c) => m.set(c.id, []));
    tasks.forEach((t) => m.get(t.columnId)?.push(t));
    m.forEach((l) => l.sort((a, b) => a.position - b.position));
    return m;
  }, [board, tasks]);

  if (!board || board.id !== id) return <View style={{ flex: 1, backgroundColor: C.paper }} />;
  const canEdit = hasRole(board.workspace.role, "MEMBER");

  function goTo(i: number) {
    setColIdx(i);
    pager.current?.scrollToIndex({ index: i, animated: true });
  }

  /** Long-press → "Dispatch to…" sheet. The mobile stand-in for drag-and-drop. */
  function dispatch(task: TaskDTO) {
    if (!canEdit || !board) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const targets = board.columns.filter((c) => c.id !== task.columnId);
    const move = async (col: ColumnDTO) => {
      const list = byColumn.get(col.id) ?? [];
      const saved = await post<TaskDTO>(`/tasks/${task.id}/move`, {
        columnId: col.id,
        afterTaskId: list[list.length - 1]?.id ?? null,
      });
      boardStore.upsert(saved);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    };
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: `Dispatch ${task.title}`, options: [...targets.map((c) => `→ ${c.name}`), "Cancel"], cancelButtonIndex: targets.length },
        (i) => i < targets.length && move(targets[i]!),
      );
    } else if (Platform.OS === "web") {
      const name = globalThis.prompt?.(`Dispatch to: ${targets.map((c) => c.name).join(", ")}`);
      const col = targets.find((c) => c.name.toLowerCase() === name?.trim().toLowerCase());
      if (col) move(col);
    } else {
      Alert.alert("Dispatch to…", task.title, [
        ...targets.slice(0, 2).map((c) => ({ text: c.name, onPress: () => move(c) })),
        { text: "Cancel", style: "cancel" as const },
      ]);
    }
  }

  const done = byColumn.get(board.columns[board.columns.length - 1]?.id ?? "")?.length ?? 0;

  return (
    <>
      <Stack.Screen
        options={{
          title: board.workspace.name,
          headerRight: () => (
            <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              <Caps style={{ color: live ? C.ink : C.ink3, fontSize: 9 }}>{live ? "● Live" : "○ Off"}</Caps>
              {online.map((u) => (
                <Stamp key={u.id} text={u.initials} live={u.id !== me} />
              ))}
            </View>
          ),
        }}
      />
      <View style={st.head}>
        <Text style={st.h1} numberOfLines={2}>
          {board.name}
        </Text>
        <Caps style={{ color: C.ink2 }}>
          {tasks.length} tickets / {done} shipped{canEdit ? " / long-press to dispatch" : " / read-only"}
        </Caps>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.tabsWrap} contentContainerStyle={st.tabs}>
        {board.columns.map((c, i) => {
          const n = byColumn.get(c.id)?.length ?? 0;
          const over = c.wipLimit !== null && n > c.wipLimit;
          const on = i === colIdx;
          return (
            <Pressable key={c.id} onPress={() => goTo(i)} style={[st.tab, on && st.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[st.tabNum, on && { color: C.paper }]}>{ROMAN[i]}.</Text>
              <Caps style={{ color: on ? C.paper : C.ink, fontFamily: F.monoBold }}>{c.name}</Caps>
              <View style={[st.count, over && { backgroundColor: C.signal }]}>
                <Text style={[st.countText, (on || over) && { color: over ? C.card : C.paper }]}>
                  {String(n).padStart(2, "0")}
                  {c.wipLimit ? `/${String(c.wipLimit).padStart(2, "0")}` : ""}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      <FlatList
        ref={pager}
        data={board.columns}
        keyExtractor={(c) => c.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setColIdx(Math.round(e.nativeEvent.contentOffset.x / width))}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item: col }) => (
          <ColumnPage
            width={width}
            column={col}
            tasks={byColumn.get(col.id) ?? []}
            wsKey={board.workspace.key}
            flashId={flashId}
            canEdit={canEdit}
            onOpen={(t) => router.push({ pathname: "/ticket/[id]", params: { id: t.id, boardId: board.id } })}
            onDispatch={dispatch}
            onAdd={async (title) => {
              const t = await post<TaskDTO>(`/boards/${board.id}/tasks`, { columnId: col.id, title });
              boardStore.upsert(t);
            }}
          />
        )}
      />
    </>
  );
}

function ColumnPage(props: {
  width: number;
  column: ColumnDTO;
  tasks: TaskDTO[];
  wsKey: string;
  flashId: string | null;
  canEdit: boolean;
  onOpen: (t: TaskDTO) => void;
  onDispatch: (t: TaskDTO) => void;
  onAdd: (title: string) => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  return (
    <FlatList
      style={{ width: props.width }}
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 60 }}
      data={props.tasks}
      keyExtractor={(t) => t.id}
      ListEmptyComponent={<Caps style={{ color: C.ink3, textAlign: "center", padding: 30 }}>Nothing in {props.column.name}</Caps>}
      renderItem={({ item }) => (
        <TicketCard
          task={item}
          wsKey={props.wsKey}
          flash={props.flashId === item.id}
          onPress={() => props.onOpen(item)}
          onLongPress={() => props.onDispatch(item)}
        />
      )}
      ListFooterComponent={
        props.canEdit ? (
          adding ? (
            <TextInput
              autoFocus
              style={st.addInput}
              placeholder="Ticket title, then return"
              placeholderTextColor={C.ink3}
              value={title}
              onChangeText={setTitle}
              onBlur={() => !title && setAdding(false)}
              returnKeyType="done"
              onSubmitEditing={async () => {
                if (title.trim()) await props.onAdd(title.trim());
                setTitle("");
                setAdding(false);
              }}
            />
          ) : (
            <Btn label="+ Add ticket" variant="dashed" onPress={() => setAdding(true)} style={{ alignItems: "flex-start" }} />
          )
        ) : undefined
      }
    />
  );
}

const st = StyleSheet.create({
  head: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, gap: 6 },
  h1: { fontFamily: F.serif, fontSize: 48, lineHeight: 48, color: C.ink },
  tabsWrap: { flexGrow: 0, borderTopWidth: 3, borderBottomWidth: 1, borderColor: C.ink },
  tabs: { paddingHorizontal: 0 },
  tab: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 12, borderRightWidth: 1, borderColor: C.ink },
  tabOn: { backgroundColor: C.ink },
  tabNum: { fontFamily: F.serifItalic, fontSize: 18, color: C.ink3 },
  count: { paddingHorizontal: 4 },
  countText: { fontFamily: F.mono, fontSize: 10, color: C.ink2 },
  addInput: { borderBottomWidth: 1.5, borderStyle: "dashed", borderColor: C.ink, paddingVertical: 10, fontFamily: F.mono, fontSize: 14, color: C.ink },
});
