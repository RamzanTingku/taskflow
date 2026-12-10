import { ticketRef, type TaskDTO } from "@taskflow/shared";
import { StyleSheet, Text, View, type ViewStyle } from "react-native";
import { C, caps, F, PRIORITY_EDGE, PRIO_LABEL, shadow } from "@/lib/theme";
import { Avatar } from "./ui";

function due(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  const days = Math.ceil((d.getTime() - Date.now()) / 86_400_000);
  return { text: `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}${days < 0 ? " late" : ""}`, soon: days <= 2 };
}

/** Ticket card, Profile A: priority edge, serif title, chips, counts and assignee stamp. */
export function TicketCard({ task, projectKey, flash, ghost, lifted, style }: { task: TaskDTO; projectKey: string; flash?: boolean; ghost?: boolean; lifted?: boolean; style?: ViewStyle }) {
  const d = due(task.dueDate);
  const edge = PRIORITY_EDGE[task.priority];
  const strong = task.priority === "URGENT" || task.priority === "HIGH";
  return (
    <View
      style={[
        st.card,
        flash && { backgroundColor: C.mark },
        ghost && { opacity: 0.35, borderStyle: "dashed" },
        lifted && [shadow(7), { transform: [{ rotate: "-2deg" }, { scale: 1.02 }] }],
        style,
      ]}
    >
      {edge > 0 && <View style={[st.edge, { width: edge, backgroundColor: task.priority === "URGENT" ? C.signal : task.priority === "MEDIUM" ? C.ink3 : C.ink }]} />}
      <View style={st.top}>
        <Text style={[caps, { color: C.ink2, fontSize: 10 }]}>{ticketRef(projectKey, task.number)}</Text>
        <View style={[st.prio, strong && { backgroundColor: task.priority === "URGENT" ? C.signal : C.ink }]}>
          <Text style={[caps, { fontSize: 8.5, color: strong ? C.card : C.ink }]}>{PRIO_LABEL[task.priority]}</Text>
        </View>
      </View>
      <Text style={st.title}>{task.title}</Text>
      <View style={st.foot}>
        <Text style={st.meta} numberOfLines={1}>
          {task.labels.slice(0, 3).map((l) => `#${l}`).join("  ")}
          {d ? <Text style={d.soon ? { color: C.signal, fontFamily: F.monoBold } : undefined}>{`  ⏱ ${d.text}`}</Text> : null}
        </Text>
        {task.attachmentCount > 0 && <Text style={st.count}>⎘ {task.attachmentCount}</Text>}
        {task.commentCount > 0 && <Text style={st.count}>¶ {task.commentCount}</Text>}
        <Avatar user={task.assignee} size={26} />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: C.card, borderWidth: 1.5, borderColor: C.ink, paddingVertical: 12, paddingRight: 12, paddingLeft: 18, overflow: "hidden" },
  edge: { position: "absolute", left: 0, top: 0, bottom: 0 },
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  prio: { borderWidth: 1, borderColor: C.ink, paddingHorizontal: 5, paddingVertical: 1 },
  title: { fontFamily: F.serif, fontSize: 22, lineHeight: 25, color: C.ink, marginBottom: 10 },
  foot: { flexDirection: "row", alignItems: "center", gap: 8 },
  meta: { flex: 1, fontFamily: F.mono, fontSize: 10, color: C.ink2 },
  count: { fontFamily: F.mono, fontSize: 10, color: C.ink2 },
});
