import { ticketRef, type TaskDTO } from "@taskflow/shared";
import { Pressable, StyleSheet, Text, View, type PressableProps, type TextStyle, type ViewStyle } from "react-native";
import { C, caps, F, PRIORITY_EDGE } from "@/lib/theme";

export function Btn({
  label,
  variant = "plain",
  style,
  ...rest
}: PressableProps & { label: string; variant?: "plain" | "ink" | "signal" | "dashed"; style?: ViewStyle }) {
  const bg = variant === "ink" ? C.ink : variant === "signal" ? C.signal : variant === "dashed" ? "transparent" : C.card;
  const fg = variant === "ink" || variant === "signal" ? C.card : C.ink;
  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: bg, borderStyle: variant === "dashed" ? "dashed" : "solid" },
        pressed && { transform: [{ translateX: 1 }, { translateY: 1 }] },
        !pressed && variant !== "dashed" && s.btnShadow,
        rest.disabled && { opacity: 0.5 },
        style,
      ]}
    >
      <Text style={[caps, { color: fg, fontFamily: F.monoBold }]}>{label}</Text>
    </Pressable>
  );
}

export function Stamp({ text, live, dashed }: { text: string; live?: boolean; dashed?: boolean }) {
  return (
    <View style={[s.stamp, live && { backgroundColor: C.ink }, dashed && { borderStyle: "dashed" }]}>
      <Text style={{ fontFamily: F.monoBold, fontSize: 10, color: live ? C.paper : C.ink }}>{text}</Text>
      {live && <View style={s.liveDot} />}
    </View>
  );
}

export function Caps({ children, style }: { children: React.ReactNode; style?: TextStyle }) {
  return <Text style={[caps, style]}>{children}</Text>;
}

function due(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  const days = Math.ceil((d.getTime() - Date.now()) / 86_400_000);
  return { text: `Due ${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`, soon: days <= 2 };
}

export function TicketCard({
  task,
  wsKey,
  flash,
  onPress,
  onLongPress,
}: {
  task: TaskDTO;
  wsKey: string;
  flash?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  const d = due(task.dueDate);
  const edge = PRIORITY_EDGE[task.priority];
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={300}
      accessibilityRole="button"
      accessibilityLabel={`${ticketRef(wsKey, task.number)} ${task.title}`}
      accessibilityHint="Long-press to move to another column"
      style={({ pressed }) => [s.ticket, flash && { backgroundColor: C.mark }, pressed && s.ticketPressed]}
    >
      {edge > 0 && (
        <View style={[s.edge, { width: edge, backgroundColor: task.priority === "URGENT" ? C.signal : task.priority === "MEDIUM" ? C.ink3 : C.ink }]} />
      )}
      <View style={s.ticketTop}>
        <Caps style={{ color: C.ink2, fontSize: 10 }}>{ticketRef(wsKey, task.number)}</Caps>
        {(task.priority === "URGENT" || task.priority === "HIGH") && (
          <View style={[s.prio, task.priority === "URGENT" && { backgroundColor: C.signal }]}>
            <Text style={[caps, { fontSize: 9, color: task.priority === "URGENT" ? C.card : C.ink }]}>{task.priority}</Text>
          </View>
        )}
      </View>
      <Text style={s.title}>{task.title}</Text>
      <View style={s.foot}>
        <Text style={s.meta} numberOfLines={1}>
          {task.labels.map((l) => `#${l}`).join("  ")}
          {d ? <Text style={d.soon ? { color: C.signal, fontFamily: F.monoBold } : undefined}>{`  ${d.text}`}</Text> : null}
        </Text>
        {task.assignee ? <Stamp text={task.assignee.initials} /> : <Stamp text="·" dashed />}
      </View>
    </Pressable>
  );
}

export const s = StyleSheet.create({
  btn: { borderWidth: 1.5, borderColor: C.ink, paddingVertical: 12, paddingHorizontal: 16, alignItems: "center" },
  btnShadow: { boxShadow: `3px 3px 0px ${C.ink}` },
  stamp: { width: 28, height: 28, borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, alignItems: "center", justifyContent: "center" },
  liveDot: { position: "absolute", right: -4, top: -4, width: 8, height: 8, backgroundColor: C.signal, borderWidth: 1.5, borderColor: C.paper },
  ticket: { backgroundColor: C.card, borderWidth: 1.5, borderColor: C.ink, paddingVertical: 12, paddingRight: 12, paddingLeft: 18, overflow: "hidden" },
  ticketPressed: { transform: [{ rotate: "-1deg" }], boxShadow: `5px 5px 0px ${C.ink}` },
  edge: { position: "absolute", left: 0, top: 0, bottom: 0 },
  ticketTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  prio: { borderWidth: 1, borderColor: C.ink, paddingHorizontal: 5, paddingVertical: 1 },
  title: { fontFamily: F.serif, fontSize: 22, lineHeight: 25, color: C.ink, marginBottom: 10 },
  foot: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  meta: { flex: 1, fontFamily: F.mono, fontSize: 10, color: C.ink2 },
});
