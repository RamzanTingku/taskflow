import {
  formatBytes,
  MAX_UPLOAD_BYTES,
  PRIORITIES,
  ticketRef,
  WS,
  type AttachmentDTO,
  type CommentDTO,
  type ProjectDTO,
  type TaskDetailDTO,
  type TaskDTO,
  type UpdateTaskInput,
} from "@taskflow/shared";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, Btn, Caps, Seg, Select, timeAgo } from "@/components/ui";
import { api, del, patch, post, upload, type UploadFile } from "@/lib/api";
import { projectCache } from "@/lib/projectCache";
import { useSocket } from "@/lib/socket";
import { app } from "@/lib/store";
import { C, F, PRIO_LABEL, shadow } from "@/lib/theme";

type Uploading = { id: string; name: string; pct: number };

export default function TicketScreen() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const insets = useSafeAreaInsets();
  const socket = useSocket();
  const [project, setProject] = useState<ProjectDTO | null>(projectCache.get(projectId) ?? null);
  const [task, setTask] = useState<TaskDetailDTO | null>(null);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [uploads, setUploads] = useState<Uploading[]>([]);
  const [preview, setPreview] = useState<AttachmentDTO | null>(null);

  const load = useCallback(async () => {
    const [t, p] = await Promise.all([api<TaskDetailDTO>(`/tasks/${id}`), projectCache.get(projectId) ? Promise.resolve(projectCache.get(projectId)!) : api<ProjectDTO>(`/projects/${projectId}`)]);
    projectCache.set(projectId, p);
    setProject(p);
    setTask(t);
    setTitle(t.title);
    setDesc(t.description);
  }, [id, projectId]);

  useEffect(() => {
    load().catch((e: Error) => {
      app.toast(e.message, { err: true });
      router.back();
    });
  }, [load]);

  // Live: edits by others, new comments and attachments.
  useEffect(() => {
    if (!socket) return;
    const onTask = (t: TaskDTO) => t.id === id && setTask((x) => (x ? { ...x, ...t } : x));
    const onComment = (c: CommentDTO) => c.taskId === id && setTask((x) => (x && !x.comments.some((y) => y.id === c.id) ? { ...x, comments: [...x.comments, c] } : x));
    const onAttach = (a: AttachmentDTO) => a.taskId === id && setTask((x) => (x && !x.attachments.some((y) => y.id === a.id) ? { ...x, attachments: [...x.attachments, a] } : x));
    const onDetach = ({ id: aid }: { id: string }) => setTask((x) => x && { ...x, attachments: x.attachments.filter((a) => a.id !== aid) });
    const onDeleted = ({ id: tid }: { id: string }) => {
      if (tid !== id) return;
      app.toast("This ticket was deleted");
      router.back();
    };
    socket.on(WS.TASK_UPDATED, onTask);
    socket.on(WS.TASK_MOVED, onTask);
    socket.on(WS.TASK_DELETED, onDeleted);
    socket.on(WS.COMMENT_CREATED, onComment);
    socket.on(WS.ATTACHMENT_CREATED, onAttach);
    socket.on(WS.ATTACHMENT_DELETED, onDetach);
    return () => {
      socket.off(WS.TASK_UPDATED, onTask);
      socket.off(WS.TASK_MOVED, onTask);
      socket.off(WS.TASK_DELETED, onDeleted);
      socket.off(WS.COMMENT_CREATED, onComment);
      socket.off(WS.ATTACHMENT_CREATED, onAttach);
      socket.off(WS.ATTACHMENT_DELETED, onDetach);
    };
  }, [socket, id]);

  if (!task || !project) return <View style={{ flex: 1, backgroundColor: C.paper }} />;
  const canEdit = project.access.canEdit;

  async function save(p: UpdateTaskInput) {
    try {
      const t = await patch<TaskDTO>(`/tasks/${id}`, p);
      setTask((x) => (x ? { ...x, ...t } : x));
    } catch (e) {
      app.toast((e as Error).message, { err: true });
    }
  }

  async function moveTo(columnId: string) {
    const last = project!.tasks.filter((t) => t.columnId === columnId && t.id !== id).sort((a, b) => a.position - b.position).at(-1);
    try {
      const t = await post<TaskDTO>(`/tasks/${id}/move`, { columnId, afterTaskId: last?.id ?? null });
      setTask((x) => (x ? { ...x, ...t } : x));
    } catch (e) {
      app.toast((e as Error).message, { err: true });
    }
  }

  async function send(files: UploadFile[]) {
    for (const f of files) {
      const key = Math.random().toString(36).slice(2);
      setUploads((u) => [...u, { id: key, name: f.name, pct: 0 }]);
      try {
        const a = await upload<AttachmentDTO>(`/tasks/${id}/attachments`, f, (pct) => setUploads((u) => u.map((x) => (x.id === key ? { ...x, pct } : x))));
        setTask((x) => (x && !x.attachments.some((y) => y.id === a.id) ? { ...x, attachments: [...x.attachments, a] } : x));
      } catch (e) {
        app.toast(`${f.name}: ${(e as Error).message}`, { err: true });
      } finally {
        setUploads((u) => u.filter((x) => x.id !== key));
      }
    }
  }

  const fromAssets = (assets: { uri: string; fileName?: string | null; name?: string; mimeType?: string | null; file?: File; fileSize?: number | null; size?: number | null }[]): UploadFile[] =>
    assets
      .filter((a) => {
        const size = a.fileSize ?? a.size ?? a.file?.size ?? 0;
        if (size > MAX_UPLOAD_BYTES) app.toast(`${a.fileName ?? a.name ?? "File"} is over ${formatBytes(MAX_UPLOAD_BYTES)}`, { err: true });
        return size <= MAX_UPLOAD_BYTES;
      })
      .map((a, i) => {
        const type = a.mimeType ?? a.file?.type ?? "image/jpeg";
        const ext = type.split("/")[1]?.replace("jpeg", "jpg") ?? "bin";
        return { uri: a.uri, name: a.fileName ?? a.name ?? `photo-${Date.now()}-${i}.${ext}`, type, file: a.file };
      });

  async function camera() {
    if (Platform.OS !== "web") {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return Alert.alert("Camera access needed", "Allow camera access in Settings to attach photos.", [{ text: "Settings", onPress: () => void Linking.openSettings() }, { text: "Cancel" }]);
    }
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8 });
    if (!r.canceled) await send(fromAssets(r.assets));
  }
  async function photos() {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: 6, quality: 0.8 });
    if (!r.canceled) await send(fromAssets(r.assets));
  }
  async function files() {
    const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    if (!r.canceled) await send(fromAssets(r.assets));
  }

  function confirmDelete() {
    const go = async () => {
      await del(`/tasks/${id}`);
      app.toast("Ticket deleted");
      router.back();
    };
    if (Platform.OS === "web") {
      if (globalThis.confirm?.("Delete this ticket for everyone?")) void go();
    } else Alert.alert("Delete ticket?", "It's removed for everyone, with its comments and files.", [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => void go() }]);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.paper }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[st.head, { paddingTop: Platform.OS === "ios" ? 14 : insets.top + 8 }]}>
        <Caps style={{ color: C.ink2 }}>
          {ticketRef(project.key, task.number)} · {timeAgo(task.updatedAt)} ago
        </Caps>
        <View style={{ flexDirection: "row", gap: 14 }}>
          {canEdit && (
            <Pressable onPress={confirmDelete} hitSlop={10} accessibilityRole="button">
              <Caps style={{ color: C.signal }}>Delete</Caps>
            </Pressable>
          )}
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
            <Caps>Done</Caps>
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={[st.body, { paddingBottom: insets.bottom + 30 }]} keyboardShouldPersistTaps="handled">
        <TextInput
          style={st.title}
          value={title}
          editable={canEdit}
          multiline
          onChangeText={setTitle}
          onBlur={() => title.trim() && title !== task.title && void save({ title: title.trim() })}
          accessibilityLabel="Title"
        />

        <View style={{ flexDirection: "row", gap: 10 }}>
          <Select style={{ flex: 1 }} label="Column" title="Move to" value={task.columnId} disabled={!canEdit} onChange={(c) => void moveTo(c)} options={project.columns.map((c) => ({ value: c.id, label: c.name }))} />
          <Select
            style={{ flex: 1 }}
            label="Assignee"
            title="Assign to"
            value={task.assignee?.id ?? "none"}
            disabled={!canEdit}
            onChange={(v) => void save({ assigneeId: v === "none" ? null : v })}
            options={[
              { value: "none", label: "Unassigned", left: <Avatar user={null} size={22} /> },
              ...project.members.map((m) => ({ value: m.user.id, label: m.user.name, hint: (m.projectRole ?? m.orgRole).toLowerCase(), left: <Avatar user={m.user} size={22} /> })),
            ]}
          />
        </View>

        <View style={{ gap: 4 }}>
          <Caps style={{ color: C.ink2, fontSize: 9.5 }}>Priority</Caps>
          <Seg
            value={task.priority}
            disabled={!canEdit}
            onChange={(p) => void save({ priority: p })}
            options={PRIORITIES.map((p) => ({ value: p, label: PRIO_LABEL[p] }))}
            accent={(p) => (p === "URGENT" ? C.signal : undefined)}
          />
        </View>

        <View style={{ gap: 4 }}>
          <Caps style={{ color: C.ink2, fontSize: 9.5 }}>Notes</Caps>
          <TextInput
            style={st.notes}
            value={desc}
            editable={canEdit}
            multiline
            placeholder="Context, acceptance criteria, links…"
            placeholderTextColor={C.ink3}
            onChangeText={setDesc}
            onBlur={() => desc !== task.description && void save({ description: desc })}
          />
        </View>

        {/* ---- Attachments ---- */}
        <View style={st.section}>
          <Caps>Attachments · {task.attachments.length}</Caps>
          <Caps style={{ color: C.ink3, fontSize: 9 }}>≤ {formatBytes(MAX_UPLOAD_BYTES)}</Caps>
        </View>
        {canEdit && (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Btn small variant="ink" label="◉ Camera" onPress={() => void camera()} style={{ flex: 1 }} />
            <Btn small label="▦ Photos" onPress={() => void photos()} style={{ flex: 1 }} />
            <Btn small label="⎘ Files" onPress={() => void files()} style={{ flex: 1 }} />
          </View>
        )}
        {uploads.map((u) => (
          <View key={u.id} style={{ gap: 3 }}>
            <Text style={{ fontFamily: F.mono, fontSize: 10.5, color: C.ink }}>
              {u.name} · {u.pct}%
            </Text>
            <View style={st.prog}>
              <View style={{ width: `${u.pct}%`, height: "100%", backgroundColor: C.signal }} />
            </View>
          </View>
        ))}
        <View style={st.files}>
          {task.attachments.map((a) => (
            <Pressable
              key={a.id}
              style={st.file}
              onPress={() => (a.isImage ? setPreview(a) : void Linking.openURL(a.url))}
              onLongPress={() =>
                canEdit &&
                Alert.alert(a.name, undefined, [
                  { text: "Delete", style: "destructive", onPress: () => void del(`/attachments/${a.id}`).then(() => setTask((x) => x && { ...x, attachments: x.attachments.filter((y) => y.id !== a.id) })) },
                  { text: "Cancel", style: "cancel" },
                ])
              }
              accessibilityRole="button"
              accessibilityLabel={`Open ${a.name}`}
            >
              <View style={st.thumb}>
                {a.isImage ? <Image source={{ uri: a.url }} style={{ width: "100%", height: "100%" }} resizeMode="cover" /> : <Caps style={{ fontFamily: F.monoBold }}>{(a.name.split(".").pop() ?? "file").slice(0, 4)}</Caps>}
              </View>
              <Text style={st.fileName} numberOfLines={1}>
                {a.name}
              </Text>
              <Text style={st.fileMeta}>
                {formatBytes(a.size)} · {a.uploadedBy.initials}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* ---- Discussion ---- */}
        <View style={st.section}>
          <Caps>Discussion · {task.comments.length}</Caps>
          <Caps style={{ color: C.ink3, fontSize: 9 }}>@name notifies</Caps>
        </View>
        {task.comments.map((c) => (
          <View key={c.id} style={{ flexDirection: "row", gap: 10 }}>
            <Avatar user={c.author} size={24} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ fontFamily: F.mono, fontSize: 10.5, color: C.ink2 }}>
                <Text style={{ fontFamily: F.monoBold, color: C.ink }}>{c.author.name}</Text> · {timeAgo(c.createdAt)} ago
              </Text>
              <View style={st.comment}>
                <Mentions text={c.body} />
              </View>
            </View>
          </View>
        ))}
        {canEdit && <CommentBox taskId={id} project={project} onPosted={(c) => setTask((x) => (x && !x.comments.some((y) => y.id === c.id) ? { ...x, comments: [...x.comments, c] } : x))} />}
      </ScrollView>

      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        <Pressable style={st.lightbox} onPress={() => setPreview(null)} accessibilityLabel="Close preview">
          {preview && <Image source={{ uri: preview.url }} style={{ width: "100%", height: "80%" }} resizeMode="contain" />}
          <Caps style={{ color: C.paper, marginTop: 12 }}>{preview?.name} · tap to close</Caps>
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function Mentions({ text }: { text: string }) {
  const parts = text.split(/(@[\p{L}\d._-]{2,40})/u);
  return (
    <Text style={{ fontFamily: F.mono, fontSize: 13, lineHeight: 19, color: C.ink }}>
      {parts.map((p, i) =>
        p.startsWith("@") ? (
          <Text key={i} style={{ backgroundColor: C.mark, fontFamily: F.monoBold }}>
            {p}
          </Text>
        ) : (
          p
        ),
      )}
    </Text>
  );
}

function CommentBox({ taskId, project, onPosted }: { taskId: string; project: ProjectDTO; onPosted: (c: CommentDTO) => void }) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const m = body.match(/(?:^|\s)@([\p{L}\d._-]*)$/u);
  const first = (n: string) => n.split(" ")[0]!;
  const matches = m ? project.members.filter((x) => first(x.user.name).toLowerCase().startsWith(m[1]!.toLowerCase())).slice(0, 5) : [];
  return (
    <View style={{ gap: 8 }}>
      {matches.length > 0 && (
        <ScrollView horizontal keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: 6 }}>
          {matches.map((x) => (
            <Pressable key={x.user.id} onPress={() => setBody(body.replace(/@([\p{L}\d._-]*)$/u, `@${first(x.user.name)} `))} style={st.chip} accessibilityRole="button" accessibilityLabel={`Mention ${x.user.name}`}>
              <Avatar user={x.user} size={20} />
              <Text style={{ fontFamily: F.mono, fontSize: 12, color: C.ink }}>{x.user.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <TextInput style={st.notes} value={body} onChangeText={setBody} multiline placeholder="Write a comment… @ to mention" placeholderTextColor={C.ink3} />
      <Btn
        small
        variant="ink"
        label="Post comment"
        disabled={!body.trim() || busy}
        style={{ alignSelf: "flex-end" }}
        onPress={async () => {
          setBusy(true);
          try {
            onPosted(await post<CommentDTO>(`/tasks/${taskId}/comments`, { body: body.trim() }));
            setBody("");
          } catch (e) {
            app.toast((e as Error).message, { err: true });
          } finally {
            setBusy(false);
          }
        }}
      />
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 18, paddingBottom: 12, borderBottomWidth: 1, borderColor: C.ink },
  body: { padding: 18, gap: 16 },
  title: { fontFamily: F.serif, fontSize: 32, lineHeight: 35, color: C.ink, padding: 0 },
  notes: { borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, padding: 10, minHeight: 80, fontFamily: F.mono, fontSize: 13, color: C.ink, textAlignVertical: "top" },
  section: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", borderBottomWidth: 1, borderColor: C.ink, paddingBottom: 4, marginTop: 6 },
  prog: { height: 5, borderWidth: 1, borderColor: C.ink },
  files: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  file: { width: "31%", borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card },
  thumb: { height: 78, borderBottomWidth: 1, borderColor: C.ink, backgroundColor: C.paper2, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  fileName: { fontFamily: F.monoBold, fontSize: 10, color: C.ink, paddingHorizontal: 6, paddingTop: 4 },
  fileMeta: { fontFamily: F.mono, fontSize: 9.5, color: C.ink2, paddingHorizontal: 6, paddingBottom: 5 },
  comment: { borderWidth: 1, borderColor: C.hair, backgroundColor: C.card, padding: 9 },
  chip: { flexDirection: "row", gap: 6, alignItems: "center", borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, paddingVertical: 5, paddingHorizontal: 8, ...shadow(2) },
  lightbox: { flex: 1, backgroundColor: "rgba(22,20,15,.94)", alignItems: "center", justifyContent: "center", padding: 16 },
});
