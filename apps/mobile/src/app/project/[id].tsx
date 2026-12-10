import {
  positionBetween,
  PRIORITIES,
  WS,
  type ColumnDTO,
  type Priority,
  type PresenceDTO,
  type ProjectDTO,
  type ProjectSummaryDTO,
  type TaskDTO,
  type UserDTO,
} from "@taskflow/shared";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, type HostInstance, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TicketCard } from "@/components/Card";
import { Avatar, Btn, Caps, Field, Seg, Select, Sheet } from "@/components/ui";
import { ApiError, api, post, session } from "@/lib/api";
import { projectCache } from "@/lib/projectCache";
import { useSocket } from "@/lib/socket";
import { app, useApp } from "@/lib/store";
import { C, F, PRIO_LABEL, ROMAN, shadow } from "@/lib/theme";

type Rect = { x: number; y: number; w: number; h: number };
type Hover = { kind: "tab"; index: number } | { kind: "list"; index: number } | null;
const byPos = (a: TaskDTO, b: TaskDTO) => a.position - b.position;
const inside = (r: Rect | undefined, x: number, y: number) => !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const tick = () => Platform.OS !== "web" && void Haptics.selectionAsync();

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { unread, orgId } = useApp();
  const socket = useSocket();
  const me = session.get()?.user;
  const [project, setProject] = useState<ProjectDTO | null>(projectCache.get(id) ?? null);
  const [tasks, setTasks] = useState<TaskDTO[]>(project?.tasks ?? []);
  const [siblings, setSiblings] = useState<ProjectSummaryDTO[]>([]);
  const [colIdx, setColIdxState] = useState(0);
  // Drag callbacks read the visible column between renders, so keep a ref in step.
  const colIdxRef = useRef(0);
  const setColIdx = (i: number) => {
    colIdxRef.current = i;
    setColIdxState(i);
  };
  const [online, setOnline] = useState<UserDTO[]>([]);
  const [live, setLive] = useState(false);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [mine, setMine] = useState<"all" | "me">("all");
  const [creating, setCreating] = useState(false);
  const pager = useRef<FlatList<ColumnDTO>>(null);

  const load = useCallback(async () => {
    try {
      const p = await api<ProjectDTO>(`/projects/${id}`);
      projectCache.set(id, p);
      setProject(p);
      setTasks(p.tasks);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        app.toast("You no longer have access to that project", { err: true });
        router.replace("/home");
      }
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (project) api<ProjectSummaryDTO[]>(`/orgs/${project.orgId}/projects`).then(setSiblings, () => {});
  }, [project?.orgId, orgId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the shared cache current for the ticket screen.
  useEffect(() => {
    if (project) projectCache.set(id, { ...project, tasks });
  }, [project, tasks, id]);

  // ---- Real-time ----
  useEffect(() => {
    if (!socket) return;
    const upsert = (t: TaskDTO) => {
      setTasks((ts) => (ts.some((x) => x.id === t.id) ? ts.map((x) => (x.id === t.id ? t : x)) : [...ts, t]));
      setFlashId(t.id);
      setTimeout(() => setFlashId((f) => (f === t.id ? null : f)), 900);
    };
    const onDeleted = ({ id: tid }: { id: string }) => setTasks((ts) => ts.filter((t) => t.id !== tid));
    const onColumn = (c: ColumnDTO) => setProject((p) => (p && !p.columns.some((x) => x.id === c.id) ? { ...p, columns: [...p.columns, c] } : p));
    const onPresence = (p: PresenceDTO) => p.projectId === id && setOnline(p.users);
    const onAccess = (a: { projectId?: string }) => (!a.projectId || a.projectId === id) && void load();
    const onConnect = () => {
      setLive(true);
      socket.emit(WS.JOIN_PROJECT, id);
      void load();
    };
    const onDisconnect = () => setLive(false);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on(WS.TASK_CREATED, upsert);
    socket.on(WS.TASK_UPDATED, upsert);
    socket.on(WS.TASK_MOVED, upsert);
    socket.on(WS.TASK_DELETED, onDeleted);
    socket.on(WS.COLUMN_CREATED, onColumn);
    socket.on(WS.PRESENCE, onPresence);
    socket.on(WS.ACCESS_CHANGED, onAccess);
    if (socket.connected) onConnect();
    return () => {
      socket.emit(WS.LEAVE_PROJECT, id);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off(WS.TASK_CREATED, upsert);
      socket.off(WS.TASK_UPDATED, upsert);
      socket.off(WS.TASK_MOVED, upsert);
      socket.off(WS.TASK_DELETED, onDeleted);
      socket.off(WS.COLUMN_CREATED, onColumn);
      socket.off(WS.PRESENCE, onPresence);
      socket.off(WS.ACCESS_CHANGED, onAccess);
    };
  }, [socket, id, load]);

  const byColumn = useMemo(() => {
    const m = new Map<string, TaskDTO[]>();
    project?.columns.forEach((c) => m.set(c.id, []));
    tasks.filter((t) => mine === "all" || t.assignee?.id === me?.id).forEach((t) => m.get(t.columnId)?.push(t));
    m.forEach((l) => l.sort(byPos));
    return m;
  }, [project?.columns, tasks, mine, me?.id]);

  const goTo = useCallback((i: number) => {
    setColIdx(i);
    pager.current?.scrollToIndex({ index: i, animated: true });
  }, []);

  async function move(tid: string, columnId: string, afterTaskId: string | null) {
    const all = tasks.filter((t) => t.columnId === columnId && t.id !== tid).sort(byPos);
    const ai = afterTaskId ? all.findIndex((t) => t.id === afterTaskId) : -1;
    const position = positionBetween(all[ai]?.position ?? null, all[ai + 1]?.position ?? null);
    const before = tasks;
    setTasks((ts) => ts.map((t) => (t.id === tid ? { ...t, columnId, position } : t)));
    try {
      const saved = await post<TaskDTO>(`/tasks/${tid}/move`, { columnId, afterTaskId });
      setTasks((ts) => ts.map((t) => (t.id === tid ? saved : t)));
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setTasks(before);
      app.toast((e as Error).message, { err: true });
    }
  }

  // ---------- Drag and drop ----------
  const root = useRef<HostInstance>(null);
  const rootOffset = useRef({ x: 0, y: 0 });
  const tabRefs = useRef<(HostInstance | null)[]>([]);
  const tabRects = useRef<Rect[]>([]);
  const cardRefs = useRef(new Map<string, HostInstance>());
  const cardRects = useRef(new Map<string, Rect>());
  const grab = useRef({ dx: 0, dy: 0, w: 0 });
  const spring = useRef<{ index: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const hoverRef = useRef<Hover>(null);
  const [drag, setDragState] = useState<{ task: TaskDTO; w: number } | null>(null);
  // Gesture callbacks can outlive a render, so the live drag also sits in a ref.
  const dragRef = useRef<{ task: TaskDTO; w: number } | null>(null);
  const setDrag = (d: { task: TaskDTO; w: number } | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const [hover, setHoverState] = useState<Hover>(null);
  const ox = useSharedValue(0);
  const oy = useSharedValue(0);
  const overlay = useAnimatedStyle(() => ({ transform: [{ translateX: ox.value }, { translateY: oy.value }] }));

  const setHover = (h: Hover) => {
    const prev = hoverRef.current;
    if (prev?.kind !== h?.kind || prev?.index !== h?.index) {
      hoverRef.current = h;
      setHoverState(h);
      if (h) tick();
    }
  };

  const measure = (v: HostInstance | null | undefined) =>
    new Promise<Rect | undefined>((res) => (v ? v.measureInWindow((x, y, w, h) => res({ x, y, w, h })) : res(undefined)));

  const measureCards = useCallback(async () => {
    const col = project?.columns[colIdxRef.current];
    if (!col) return;
    cardRects.current.clear();
    for (const t of byColumn.get(col.id) ?? []) {
      const r = await measure(cardRefs.current.get(t.id));
      if (r) cardRects.current.set(t.id, r);
    }
  }, [project?.columns, byColumn]);

  async function startDrag(task: TaskDTO, x: number, y: number) {
    if (!project?.access.canEdit) return;
    const [rootR, cardR] = await Promise.all([measure(root.current), measure(cardRefs.current.get(task.id))]);
    rootOffset.current = { x: rootR?.x ?? 0, y: rootR?.y ?? 0 };
    grab.current = { dx: x - (cardR?.x ?? x - 40), dy: y - (cardR?.y ?? y - 30), w: cardR?.w ?? width - 32 };
    tabRects.current = (await Promise.all(tabRefs.current.map(measure))).map((r) => r ?? { x: 0, y: 0, w: 0, h: 0 });
    await measureCards();
    ox.set(x - grab.current.dx - rootOffset.current.x);
    oy.set(y - grab.current.dy - rootOffset.current.y);
    setDrag({ task, w: grab.current.w });
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }

  function moveDrag(x: number, y: number) {
    const drag = dragRef.current;
    if (!drag || !project) return;
    ox.set(x - grab.current.dx - rootOffset.current.x);
    oy.set(y - grab.current.dy - rootOffset.current.y);
    const tab = tabRects.current.findIndex((r) => inside(r, x, y));
    if (tab !== -1) {
      setHover({ kind: "tab", index: tab });
      // Spring-loaded tabs: hover a column tab to open it, then place the card exactly.
      if (tab !== colIdxRef.current && spring.current?.index !== tab) {
        if (spring.current) clearTimeout(spring.current.timer);
        spring.current = {
          index: tab,
          timer: setTimeout(() => {
            goTo(tab);
            setTimeout(() => void measureCards(), 380);
          }, 550),
        };
      }
      return;
    }
    if (spring.current) {
      clearTimeout(spring.current.timer);
      spring.current = null;
    }
    const col = project.columns[colIdxRef.current]!;
    const list = (byColumn.get(col.id) ?? []).filter((t) => t.id !== drag.task.id);
    let index = list.length;
    for (let i = 0; i < list.length; i++) {
      const r = cardRects.current.get(list[i]!.id);
      if (r && y < r.y + r.h / 2) {
        index = i;
        break;
      }
    }
    setHover({ kind: "list", index });
  }

  function endDrag() {
    if (spring.current) clearTimeout(spring.current.timer);
    spring.current = null;
    const h = hoverRef.current;
    const d = dragRef.current;
    setDrag(null);
    setHover(null);
    if (!d || !h || !project) return;
    if (h.kind === "tab") {
      const col = project.columns[h.index]!;
      if (col.id === d.task.columnId) return;
      const last = tasks.filter((t) => t.columnId === col.id && t.id !== d.task.id).sort(byPos).at(-1);
      void move(d.task.id, col.id, last?.id ?? null);
    } else {
      const col = project.columns[colIdxRef.current]!;
      const list = (byColumn.get(col.id) ?? []).filter((t) => t.id !== d.task.id);
      const after = h.index > 0 ? list[h.index - 1]!.id : null;
      const curList = byColumn.get(col.id) ?? [];
      const unchanged = col.id === d.task.columnId && curList.findIndex((t) => t.id === d.task.id) === h.index;
      if (!unchanged) void move(d.task.id, col.id, after);
    }
  }

  if (!project) return <View style={{ flex: 1, backgroundColor: C.paper }} />;
  const canEdit = project.access.canEdit;
  const openTicket = (t: TaskDTO) => router.push({ pathname: "/ticket/[id]", params: { id: t.id, projectId: id } });

  return (
    <View ref={root} style={{ flex: 1, paddingTop: insets.top }}>
      {/* ---- Header: org label over a serif project dropdown ---- */}
      <View style={st.head}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Pressable onPress={() => router.navigate("/home")} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back to projects">
            <Caps style={{ color: C.ink2 }}>
              ← {project.org.name} {project.visibility === "PRIVATE" ? "· private" : ""}
            </Caps>
          </Pressable>
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <View style={[st.dot, !live && { backgroundColor: C.hair }]} />
            {online.slice(0, 4).map((u) => (
              <Avatar key={u.id} user={u} size={24} />
            ))}
            <Pressable onPress={() => router.push("/inbox")} style={st.bell} accessibilityRole="button" accessibilityLabel={`Inbox, ${unread} unread`}>
              <Text style={{ fontSize: 13 }}>🔔︎</Text>
              {unread > 0 && (
                <View style={st.badge}>
                  <Text style={{ fontFamily: F.monoBold, fontSize: 8.5, color: C.card }}>{unread}</Text>
                </View>
              )}
            </Pressable>
          </View>
        </View>
        <ProjectSwitch project={project} siblings={siblings} />
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <Seg
            value={mine}
            onChange={setMine}
            options={[
              { value: "all", label: "All" },
              { value: "me", label: "Mine" },
            ]}
          />
          <Caps style={{ color: C.ink2, fontSize: 9, flex: 1, textAlign: "right" }}>{canEdit ? "Hold a ticket to drag" : "Read-only"}</Caps>
        </View>
      </View>

      {/* ---- Column tabs: also the drop targets ---- */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.tabsWrap} scrollEnabled={!drag}>
        {project.columns.map((c, i) => {
          const n = byColumn.get(c.id)?.length ?? 0;
          const over = c.wipLimit !== null && n > c.wipLimit;
          const on = i === colIdx;
          const target = hover?.kind === "tab" && hover.index === i;
          return (
            <Pressable
              key={c.id}
              ref={(v) => {
                tabRefs.current[i] = v;
              }}
              onPress={() => goTo(i)}
              style={[st.tab, on && st.tabOn, target && st.tabTarget]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
            >
              <Text style={[st.tabNum, on && !target && { color: C.paper }]}>{ROMAN[i] ?? i + 1}.</Text>
              <Caps style={{ color: on && !target ? C.paper : C.ink, fontFamily: F.monoBold }}>{c.name}</Caps>
              <View style={[st.count, over && { backgroundColor: C.signal }]}>
                <Text style={[st.countText, ((on && !target) || over) && { color: over ? C.card : C.paper }]}>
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
        data={project.columns}
        keyExtractor={(c) => c.id}
        horizontal
        pagingEnabled
        scrollEnabled={!drag}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setColIdx(Math.round(e.nativeEvent.contentOffset.x / width))}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item: col, index }) => (
          <FlatList
            style={{ width }}
            scrollEnabled={!drag}
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 120 }}
            data={byColumn.get(col.id) ?? []}
            keyExtractor={(t) => t.id}
            ListEmptyComponent={
              <View style={[st.empty, hover?.kind === "list" && index === colIdx && { backgroundColor: "rgba(241,220,74,.35)" }]}>
                <Caps style={{ color: C.ink3 }}>{drag ? `Drop in ${col.name}` : `Nothing in ${col.name}`}</Caps>
              </View>
            }
            renderItem={({ item, index: i }) => {
              const list = (byColumn.get(col.id) ?? []).filter((t) => t.id !== drag?.task.id);
              const listIdx = list.findIndex((t) => t.id === item.id);
              const showLine = drag && index === colIdx && hover?.kind === "list" && hover.index === listIdx && item.id !== drag.task.id;
              return (
                <View>
                  {showLine && <View style={st.line} />}
                  <DraggableTicket
                    task={item}
                    projectKey={project.key}
                    flash={flashId === item.id}
                    ghost={drag?.task.id === item.id}
                    enabled={canEdit}
                    register={(v) => (v ? cardRefs.current.set(item.id, v) : cardRefs.current.delete(item.id))}
                    onTap={() => openTicket(item)}
                    onStart={(x, y) => void startDrag(item, x, y)}
                    onMove={moveDrag}
                    onEnd={endDrag}
                  />
                  {drag && index === colIdx && hover?.kind === "list" && hover.index === list.length && i === (byColumn.get(col.id)?.length ?? 0) - 1 && (
                    <View style={[st.line, { marginTop: 6 }]} />
                  )}
                </View>
              );
            }}
            ListFooterComponent={canEdit && !drag ? <QuickAdd column={col} projectId={id} onAdded={(t) => setTasks((ts) => (ts.some((x) => x.id === t.id) ? ts : [...ts, t]))} /> : undefined}
          />
        )}
      />

      {drag && (
        <Animated.View pointerEvents="none" style={[st.overlay, { width: drag.w }, overlay]}>
          <TicketCard task={drag.task} projectKey={project.key} lifted />
        </Animated.View>
      )}

      {canEdit && !drag && (
        <Pressable onPress={() => setCreating(true)} style={({ pressed }) => [st.fab, { bottom: insets.bottom + 22 }, pressed ? { transform: [{ translateX: 2 }, { translateY: 2 }] } : shadow(5)]} accessibilityRole="button" accessibilityLabel="New ticket">
          <Text style={{ fontFamily: F.mono, fontSize: 28, color: C.card, marginTop: -2 }}>+</Text>
        </Pressable>
      )}

      <NewTicketSheet
        visible={creating}
        project={project}
        columnId={project.columns[colIdx]?.id ?? project.columns[0]!.id}
        onClose={() => setCreating(false)}
        onCreated={(t) => {
          setTasks((ts) => (ts.some((x) => x.id === t.id) ? ts : [...ts, t]));
          const ci = project.columns.findIndex((c) => c.id === t.columnId);
          if (ci !== -1 && ci !== colIdx) goTo(ci);
        }}
      />
    </View>
  );
}

/** Tap opens; hold (~0.3 s) lifts the card and drags it. */
function DraggableTicket({ task, projectKey, flash, ghost, enabled, register, onTap, onStart, onMove, onEnd }: {
  task: TaskDTO;
  projectKey: string;
  flash: boolean;
  ghost: boolean;
  enabled: boolean;
  register: (v: HostInstance | null) => void;
  onTap: () => void;
  onStart: (x: number, y: number) => void;
  onMove: (x: number, y: number) => void;
  onEnd: () => void;
}) {
  const pan = usePanGesture({
    enabled,
    activateAfterLongPress: 300,
    runOnJS: true,
    onActivate: (e) => onStart(e.absoluteX, e.absoluteY),
    onUpdate: (e) => onMove(e.absoluteX, e.absoluteY),
    onDeactivate: () => onEnd(),
  });
  const tap = useTapGesture({ runOnJS: true, onActivate: () => onTap() });
  const gesture = useCompetingGestures(pan, tap);
  return (
    <GestureDetector gesture={gesture}>
      <View ref={register} collapsable={false} accessible accessibilityRole="button" accessibilityLabel={task.title} accessibilityHint="Opens the ticket. Hold to drag.">
        <TicketCard task={task} projectKey={projectKey} flash={flash} ghost={ghost} />
      </View>
    </GestureDetector>
  );
}

function ProjectSwitch({ project, siblings }: { project: ProjectDTO; siblings: ProjectSummaryDTO[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }} accessibilityRole="button" accessibilityLabel={`Project ${project.name}. Switch project`}>
        <Text style={st.h1} numberOfLines={2}>
          {project.name}
        </Text>
        <Text style={{ fontFamily: F.mono, fontSize: 16, color: C.ink, marginBottom: 8 }}>▾</Text>
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={project.org.name}>
        {siblings.map((p) => {
          const on = p.id === project.id;
          return (
            <Pressable
              key={p.id}
              onPress={() => {
                setOpen(false);
                if (!on) router.replace({ pathname: "/project/[id]", params: { id: p.id } });
              }}
              style={({ pressed }) => [st.switchRow, { borderLeftColor: p.color }, on && { backgroundColor: C.card }, pressed && { backgroundColor: C.mark }]}
            >
              <Text style={{ fontFamily: F.serif, fontSize: 24, color: C.ink }}>{p.name}</Text>
              <Caps style={{ color: C.ink2, fontSize: 9.5 }}>
                {p.key} · {p.taskCount} tickets{p.visibility === "PRIVATE" ? " · private" : ""}
              </Caps>
            </Pressable>
          );
        })}
      </Sheet>
    </>
  );
}

function QuickAdd({ column, projectId, onAdded }: { column: ColumnDTO; projectId: string; onAdded: (t: TaskDTO) => void }) {
  const [title, setTitle] = useState("");
  return (
    <TextInput
      style={st.addInput}
      placeholder={`+ Add to ${column.name}`}
      placeholderTextColor={C.ink3}
      value={title}
      onChangeText={setTitle}
      returnKeyType="done"
      onSubmitEditing={async () => {
        if (!title.trim()) return;
        try {
          onAdded(await post<TaskDTO>(`/projects/${projectId}/tasks`, { columnId: column.id, title: title.trim() }));
          setTitle("");
        } catch (e) {
          app.toast((e as Error).message, { err: true });
        }
      }}
    />
  );
}

function NewTicketSheet({ visible, project, columnId, onClose, onCreated }: { visible: boolean; project: ProjectDTO; columnId: string; onClose: () => void; onCreated: (t: TaskDTO) => void }) {
  const [title, setTitle] = useState("");
  // The sheet opens on the column you're looking at, unless you pick another one.
  const [picked, setPicked] = useState<string | null>(null);
  const col = picked ?? columnId;
  const setCol = setPicked;
  const [priority, setPriority] = useState<Priority>("MEDIUM");
  const [assignee, setAssignee] = useState("none");
  const close = () => {
    setPicked(null);
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={close} title="New ticket">
      <Field label="Title" value={title} onChangeText={setTitle} placeholder="What needs doing?" autoFocus />
      <Select label="Column" value={col} onChange={setCol} options={project.columns.map((c) => ({ value: c.id, label: c.name }))} />
      <Select
        label="Assignee"
        value={assignee}
        onChange={setAssignee}
        options={[
          { value: "none", label: "Unassigned", left: <Avatar user={null} size={24} /> },
          ...project.members.map((m) => ({ value: m.user.id, label: m.user.name, left: <Avatar user={m.user} size={24} /> })),
        ]}
      />
      <Caps style={{ color: C.ink2, fontSize: 9.5 }}>Priority</Caps>
      <Seg value={priority} onChange={setPriority} options={PRIORITIES.map((p) => ({ value: p, label: PRIO_LABEL[p] }))} accent={(p) => (p === "URGENT" ? C.signal : undefined)} />
      <Btn
        label="Create ticket"
        variant="signal"
        disabled={!title.trim()}
        onPress={async () => {
          try {
            const t = await post<TaskDTO>(`/projects/${project.id}/tasks`, { columnId: col, title: title.trim(), priority, assigneeId: assignee === "none" ? null : assignee });
            setTitle("");
            setAssignee("none");
            setPriority("MEDIUM");
            close();
            onCreated(t);
          } catch (e) {
            app.toast((e as Error).message, { err: true });
          }
        }}
      />
    </Sheet>
  );
}

const st = StyleSheet.create({
  head: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 8 },
  h1: { fontFamily: F.serif, fontSize: 46, lineHeight: 48, color: C.ink, flexShrink: 1 },
  dot: { width: 8, height: 8, backgroundColor: C.signal },
  bell: { width: 34, height: 34, borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: -7, right: -7, minWidth: 16, paddingHorizontal: 2, backgroundColor: C.signal, borderWidth: 1.5, borderColor: C.ink, alignItems: "center" },
  tabsWrap: { flexGrow: 0, borderTopWidth: 3, borderBottomWidth: 1, borderColor: C.ink },
  tab: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 12, borderRightWidth: 1, borderColor: C.ink },
  tabOn: { backgroundColor: C.ink },
  tabTarget: { backgroundColor: C.mark },
  tabNum: { fontFamily: F.serifItalic, fontSize: 18, color: C.ink3 },
  count: { paddingHorizontal: 4 },
  countText: { fontFamily: F.mono, fontSize: 10, color: C.ink2 },
  empty: { borderWidth: 1.5, borderStyle: "dashed", borderColor: C.ink, padding: 26, alignItems: "center" },
  line: { height: 3, backgroundColor: C.signal, marginBottom: 6 },
  overlay: { position: "absolute", left: 0, top: 0 },
  addInput: { borderBottomWidth: 1.5, borderStyle: "dashed", borderColor: C.ink, paddingVertical: 10, fontFamily: F.mono, fontSize: 14, color: C.ink },
  fab: { position: "absolute", right: 20, width: 58, height: 58, backgroundColor: C.signal, borderWidth: 1.5, borderColor: C.ink, alignItems: "center", justifyContent: "center" },
  switchRow: { borderLeftWidth: 5, paddingVertical: 10, paddingHorizontal: 12, gap: 2 },
});
