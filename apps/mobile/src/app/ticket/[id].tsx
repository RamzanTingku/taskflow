import { PRIORITIES, ticketRef, type Priority, type TaskDTO, type UpdateTaskInput } from "@taskflow/shared";
import * as Haptics from "expo-haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Btn, Caps, Stamp } from "@/components/ui";
import { api, patch, post } from "@/lib/api";
import { boardStore, useBoard } from "@/lib/boardStore";
import { C, F, ROMAN } from "@/lib/theme";
import { hasRole } from "@taskflow/shared";

export default function TicketScreen() {
  const { id, boardId } = useLocalSearchParams<{ id: string; boardId: string }>();
  const { board, tasks } = useBoard();
  const task = tasks.find((t) => t.id === id);
  const [title, setTitle] = useState(task?.title ?? "");
  const [notes, setNotes] = useState(task?.description ?? "");

  useEffect(() => {
    if (!board || board.id !== boardId) boardStore.load(boardId);
  }, [board, boardId]);
  useEffect(() => {
    if (task) {
      setTitle(task.title);
      setNotes(task.description);
    }
  }, [task?.title, task?.description]);

  if (!board || !task) return <View style={{ flex: 1, backgroundColor: C.paper }} />;
  const canEdit = hasRole(board.workspace.role, "MEMBER");

  async function save(p: UpdateTaskInput) {
    if (!canEdit) return;
    boardStore.upsert(await patch<TaskDTO>(`/tasks/${id}`, p));
  }
  async function moveTo(columnId: string) {
    const list = tasks.filter((t) => t.columnId === columnId).sort((a, b) => a.position - b.position);
    boardStore.upsert(await post<TaskDTO>(`/tasks/${id}/move`, { columnId, afterTaskId: list[list.length - 1]?.id ?? null }));
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }
  async function remove() {
    const doIt = async () => {
      await api(`/tasks/${id}`, { method: "DELETE" });
      boardStore.remove(id);
      router.back();
    };
    if (Platform.OS === "web") {
      if (globalThis.confirm?.("Delete this ticket? This can't be undone.")) doIt();
    } else {
      Alert.alert("Delete ticket?", "This can't be undone.", [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: doIt },
      ]);
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: ticketRef(board.workspace.key, task.number) }} />
      <ScrollView contentContainerStyle={st.wrap} keyboardShouldPersistTaps="handled">
        <TextInput
          style={st.title}
          value={title}
          multiline
          editable={canEdit}
          onChangeText={setTitle}
          onBlur={() => title.trim() && title !== task.title && save({ title: title.trim() })}
        />

        <View style={st.section}>
          <Caps style={st.label}>Column</Caps>
          <View style={st.colList}>
          {board.columns.map((c, i) => {
            const on = c.id === task.columnId;
            return (
              <Pressable
                key={c.id}
                disabled={!canEdit || on}
                onPress={() => moveTo(c.id)}
                style={({ pressed }) => [st.colRow, i === board.columns.length - 1 && { borderBottomWidth: 0 }, on && { backgroundColor: C.ink }, pressed && { backgroundColor: C.mark }]}
              >
                <Text style={[st.colNum, on && { color: C.paper }]}>{ROMAN[i]}.</Text>
                <Caps style={{ flex: 1, color: on ? C.paper : C.ink, fontFamily: F.monoBold }}>{c.name}</Caps>
                <Caps style={{ color: on ? C.paper : C.ink3 }}>{on ? "here" : "move →"}</Caps>
              </Pressable>
            );
          })}
          </View>
        </View>

        <View style={st.section}>
          <Caps style={st.label}>Priority</Caps>
          <View style={st.prioRow}>
            {PRIORITIES.map((p) => {
              const on = task.priority === p;
              return (
                <Pressable
                  key={p}
                  disabled={!canEdit}
                  onPress={() => save({ priority: p as Priority })}
                  style={[st.prio, on && { backgroundColor: p === "URGENT" ? C.signal : C.ink }]}
                  accessibilityState={{ selected: on }}
                >
                  <Caps style={{ fontSize: 9, color: on ? C.paper : C.ink }}>{p}</Caps>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={st.section}>
          <Caps style={st.label}>Assignee</Caps>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {[null, ...board.members.map((m) => m.user)].map((u) => {
              const on = (task.assignee?.id ?? null) === (u?.id ?? null);
              return (
                <Pressable
                  key={u?.id ?? "none"}
                  disabled={!canEdit}
                  onPress={() => save({ assigneeId: u?.id ?? null })}
                  style={[st.person, on && { backgroundColor: C.mark }]}
                >
                  <Stamp text={u?.initials ?? "·"} dashed={!u} />
                  <Caps style={{ fontSize: 9 }}>{u ? u.name.split(" ")[0] : "Nobody"}</Caps>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <View style={st.section}>
          <Caps style={st.label}>Notes</Caps>
          <TextInput
            style={st.notes}
            value={notes}
            multiline
            editable={canEdit}
            onChangeText={setNotes}
            onBlur={() => notes !== task.description && save({ description: notes })}
          />
        </View>

        <Caps style={{ color: C.ink3 }}>
          {task.labels.map((l) => `#${l}`).join("  ")}
          {"\n"}Last edit {new Date(task.updatedAt).toLocaleString()}
        </Caps>
        {canEdit && <Btn label="Delete ticket" onPress={remove} />}
      </ScrollView>
    </>
  );
}

const st = StyleSheet.create({
  wrap: { padding: 20, gap: 24, paddingBottom: 60 },
  title: { fontFamily: F.serif, fontSize: 36, lineHeight: 38, color: C.ink, padding: 0 },
  section: { gap: 8 },
  label: { color: C.ink2, fontSize: 9 },
  colList: { borderWidth: 1.5, borderColor: C.ink },
  colRow: { flexDirection: "row", alignItems: "center", gap: 10, borderBottomWidth: 1, borderColor: C.ink, paddingHorizontal: 12, paddingVertical: 12 },
  colNum: { fontFamily: F.serifItalic, fontSize: 18, color: C.ink3, width: 34 },
  prioRow: { flexDirection: "row", borderWidth: 1.5, borderColor: C.ink },
  prio: { flex: 1, paddingVertical: 10, alignItems: "center", borderRightWidth: 1, borderColor: C.ink },
  person: { alignItems: "center", gap: 4, padding: 6, borderWidth: 1, borderColor: C.hair },
  notes: { borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, padding: 12, minHeight: 120, fontFamily: F.mono, fontSize: 13, color: C.ink, textAlignVertical: "top" },
});
