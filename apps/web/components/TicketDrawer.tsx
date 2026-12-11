"use client";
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
import { Fragment, useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import type { Socket } from "socket.io-client";
import { api, errorMessage, json, upload } from "@/lib/api";
import { AssigneeMenu, PRIO_LABEL } from "./Board";
import { CameraModal } from "./Camera";
import { Avatar, Chev, Dropdown, ErrorPanel, Loading, MenuHead, MenuItem, Modal, timeAgo, useToast } from "./ui";

const ACCEPT = "image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.md,.zip,.json";
type Upload = { id: string; name: string; pct: number };

export function TicketDrawer({
  task,
  project,
  socket,
  onClose,
  onPatch,
  onMove,
  onDelete,
}: {
  task: TaskDTO;
  project: ProjectDTO;
  socket: Socket | null;
  onClose: () => void;
  onPatch: (patch: UpdateTaskInput) => Promise<void>;
  onMove: (columnId: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const toast = useToast();
  const canEdit = project.access.canEdit;
  const [detail, setDetail] = useState<{ comments: CommentDTO[]; attachments: AttachmentDTO[] } | null>(null);
  const [detailError, setDetailError] = useState<unknown>(null);
  const [deleting, setDeleting] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [desc, setDesc] = useState(task.description);
  const [labels, setLabels] = useState(task.labels.join(", "));
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [over, setOver] = useState(false);
  const [camera, setCamera] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [preview, setPreview] = useState<AttachmentDTO | null>(null);
  const photos = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);

  // Keep local edits in step with changes made elsewhere (other people, other tabs).
  useEffect(() => setTitle(task.title), [task.title]);
  useEffect(() => setDesc(task.description), [task.description]);
  useEffect(() => setLabels(task.labels.join(", ")), [task.labels]);

  const load = useCallback(async () => {
    try {
      const d = await api<TaskDetailDTO>(`/tasks/${task.id}`);
      setDetail({ comments: d.comments, attachments: d.attachments });
      setDetailError(null);
    } catch (e) {
      setDetailError(e);
    }
  }, [task.id]);
  useEffect(() => {
    setDetail(null);
    setDetailError(null);
    void load();
  }, [load]);

  useEffect(() => {
    if (!socket) return;
    const onComment = (c: CommentDTO) =>
      c.taskId === task.id && setDetail((d) => (d && !d.comments.some((x) => x.id === c.id) ? { ...d, comments: [...d.comments, c] } : d));
    const onAttach = (a: AttachmentDTO) =>
      a.taskId === task.id && setDetail((d) => (d && !d.attachments.some((x) => x.id === a.id) ? { ...d, attachments: [...d.attachments, a] } : d));
    const onDetach = ({ id }: { id: string }) => setDetail((d) => d && { ...d, attachments: d.attachments.filter((a) => a.id !== id) });
    socket.on(WS.COMMENT_CREATED, onComment);
    socket.on(WS.ATTACHMENT_CREATED, onAttach);
    socket.on(WS.ATTACHMENT_DELETED, onDetach);
    return () => {
      socket.off(WS.COMMENT_CREATED, onComment);
      socket.off(WS.ATTACHMENT_CREATED, onAttach);
      socket.off(WS.ATTACHMENT_DELETED, onDetach);
    };
  }, [socket, task.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !camera && !preview && !confirmDel && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, camera, preview, confirmDel]);

  async function send(list: File[]) {
    if (!canEdit) return;
    for (const f of list) {
      if (f.size > MAX_UPLOAD_BYTES) {
        toast(`${f.name} is over ${formatBytes(MAX_UPLOAD_BYTES)}`, { err: true });
        continue;
      }
      const id = Math.random().toString(36).slice(2);
      setUploads((u) => [...u, { id, name: f.name, pct: 0 }]);
      try {
        const a = await upload<AttachmentDTO>(`/tasks/${task.id}/attachments`, f, f.name, (pct) =>
          setUploads((u) => u.map((x) => (x.id === id ? { ...x, pct } : x))),
        );
        setDetail((d) => (d && !d.attachments.some((x) => x.id === a.id) ? { ...d, attachments: [...d.attachments, a] } : d));
      } catch (e) {
        toast(`${f.name}: ${errorMessage(e)}`, { err: true });
      } finally {
        setUploads((u) => u.filter((x) => x.id !== id));
      }
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    void send([...e.dataTransfer.files]);
  }
  function onPaste(e: ClipboardEvent) {
    const list = [...e.clipboardData.files];
    if (list.length) {
      e.preventDefault();
      void send(list);
    }
  }

  async function removeFile(a: AttachmentDTO) {
    setDetail((d) => d && { ...d, attachments: d.attachments.filter((x) => x.id !== a.id) });
    try {
      await api(`/attachments/${a.id}`, { method: "DELETE" });
    } catch (e) {
      toast(`${a.name} wasn't deleted: ${errorMessage(e)}`, { err: true });
      void load(); // put it back
    }
  }

  async function deleteTicket() {
    setDeleting(true);
    try {
      await onDelete(); // closes the drawer when it works
    } catch (e) {
      toast(errorMessage(e), { err: true });
      setDeleting(false);
    }
  }

  const column = project.columns.find((c) => c.id === task.columnId);
  const dueValue = task.dueDate ? task.dueDate.slice(0, 10) : "";

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside
        className="drawer"
        role="dialog"
        aria-label={`${ticketRef(project.key, task.number)} ${task.title}`}
        onPaste={onPaste}
        onDragOver={(e) => {
          if (canEdit && e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setOver(true);
          }
        }}
      >
        <div className="drawer__head">
          <span className="caps tabnum">
            {ticketRef(project.key, task.number)} · updated {timeAgo(task.updatedAt)} ago
          </span>
          <span style={{ display: "flex", gap: 6 }}>
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => {
                void navigator.clipboard.writeText(`${location.origin}/p/${project.id}?ticket=${task.id}`);
                toast("Link copied");
              }}
            >
              Copy link
            </button>
            {canEdit && (
              <button className="btn btn--ghost btn--sm" onClick={() => setConfirmDel(true)}>
                Delete
              </button>
            )}
            <button className="btn btn--sm" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </span>
        </div>

        <div className="drawer__body">
          <textarea
            className="drawer__title"
            rows={2}
            value={title}
            readOnly={!canEdit}
            aria-label="Title"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() && title !== task.title && void onPatch({ title: title.trim() })}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), (e.target as HTMLTextAreaElement).blur())}
          />

          <div className="grid2">
            <div className="field">
              <span className="label">Column</span>
              <Dropdown
                label={`Column: ${column?.name}`}
                block
                buttonClass="pick"
                disabled={!canEdit}
                button={
                  <>
                    {column?.name}
                    <Chev />
                  </>
                }
              >
                <MenuHead>Move to</MenuHead>
                {project.columns.map((c, i) => (
                  <MenuItem key={c.id} checked={c.id === task.columnId} onSelect={() => c.id !== task.columnId && void onMove(c.id)}>
                    <span className="serif dim" style={{ width: 22 }}>
                      {i + 1}.
                    </span>
                    {c.name}
                  </MenuItem>
                ))}
              </Dropdown>
            </div>
            <div className="field">
              <span className="label">Assignee</span>
              <AssigneeMenu wide value={task.assignee} members={project.members} disabled={!canEdit} onChange={(assigneeId) => void onPatch({ assigneeId })} />
            </div>
          </div>

          <div className="field">
            <span className="label">Priority</span>
            <div className="seg" role="group" aria-label="Priority">
              {PRIORITIES.map((p) => (
                <button key={p} data-p={p} aria-pressed={task.priority === p} disabled={!canEdit} onClick={() => void onPatch({ priority: p })}>
                  {PRIO_LABEL[p]}
                </button>
              ))}
            </div>
          </div>

          <div className="grid2">
            <div className="field">
              <label htmlFor="due">Due</label>
              <input
                id="due"
                type="date"
                className="input"
                value={dueValue}
                disabled={!canEdit}
                onChange={(e) => void onPatch({ dueDate: e.target.value ? new Date(`${e.target.value}T12:00:00`).toISOString() : null })}
              />
            </div>
            <div className="field">
              <label htmlFor="labels">Labels</label>
              <input
                id="labels"
                className="input"
                value={labels}
                disabled={!canEdit}
                placeholder="design, api"
                onChange={(e) => setLabels(e.target.value)}
                onBlur={() => {
                  const next = labels.split(",").map((l) => l.trim().toLowerCase()).filter(Boolean).slice(0, 8);
                  if (next.join() !== task.labels.join()) void onPatch({ labels: next });
                }}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="desc">Notes</label>
            <textarea
              id="desc"
              className="textarea"
              value={desc}
              readOnly={!canEdit}
              placeholder="Context, acceptance criteria, links…"
              onChange={(e) => setDesc(e.target.value)}
              onBlur={() => desc !== task.description && void onPatch({ description: desc })}
            />
          </div>

          {/* ---- Attachments ---- */}
          <section style={{ display: "grid", gap: 10 }}>
            <div className="section-h">
              <span className="caps">Attachments · {detail?.attachments.length ?? task.attachmentCount}</span>
              <span className="dim" style={{ fontSize: 10 }}>
                up to {formatBytes(MAX_UPLOAD_BYTES)} each
              </span>
            </div>
            {canEdit && (
              <div
                className={`dropzone${over ? " dropzone--over" : ""}`}
                onDragOver={(e) => e.preventDefault()}
                onDragLeave={() => setOver(false)}
                onDrop={onDrop}
              >
                <div className="attach-actions">
                  <button className="btn btn--sm btn--ink" onClick={() => setCamera(true)}>
                    ◉ Camera
                  </button>
                  <button className="btn btn--sm" onClick={() => photos.current?.click()}>
                    ▦ Photos
                  </button>
                  <button className="btn btn--sm" onClick={() => files.current?.click()}>
                    ⎘ Files
                  </button>
                </div>
                <span className="dim" style={{ fontSize: 10.5 }}>
                  …or drop files here, or paste a screenshot.
                </span>
                <input ref={photos} type="file" accept="image/*" multiple hidden onChange={(e) => (void send([...(e.target.files ?? [])]), (e.target.value = ""))} />
                <input ref={files} type="file" accept={ACCEPT} multiple hidden onChange={(e) => (void send([...(e.target.files ?? [])]), (e.target.value = ""))} />
                {uploads.map((u) => (
                  <div key={u.id} style={{ display: "grid", gap: 3 }}>
                    <span style={{ fontSize: 10.5 }}>
                      {u.name} · {u.pct}%
                    </span>
                    <div className="uploading">
                      <i style={{ width: `${u.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {!detail && !detailError && <Loading label="Loading attachments and comments" />}
            {detailError != null && <ErrorPanel inline error={detailError} title="Couldn't load attachments and comments" onRetry={load} />}
            <div className="files">
              {detail?.attachments.map((a) => (
                <div key={a.id} className="file">
                  <button
                    className="file__thumb"
                    style={{ border: 0, borderBottom: "1px solid var(--ink)", padding: 0, width: "100%" }}
                    onClick={() => (a.isImage ? setPreview(a) : window.open(a.url, "_blank", "noopener"))}
                    aria-label={`Open ${a.name}`}
                  >
                    {a.isImage ? <img src={a.url} alt="" loading="lazy" /> : (a.name.split(".").pop() ?? "file").slice(0, 4)}
                  </button>
                  <span className="file__meta">
                    <span className="file__name" title={a.name}>
                      {a.name}
                    </span>
                    <span className="dim">
                      {formatBytes(a.size)} · {a.uploadedBy.initials}
                    </span>
                  </span>
                  {canEdit && (
                    <button className="file__del" onClick={() => void removeFile(a)} aria-label={`Delete ${a.name}`}>
                      ✕
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* ---- Comments ---- */}
          <section style={{ display: "grid", gap: 12 }}>
            <div className="section-h">
              <span className="caps">Discussion · {detail?.comments.length ?? task.commentCount}</span>
              <span className="dim" style={{ fontSize: 10 }}>
                @name notifies people
              </span>
            </div>
            <div className="comments">
              {detail?.comments.map((c) => (
                <div key={c.id} className="comment">
                  <Avatar user={c.author} size="sm" />
                  <div style={{ display: "grid", gap: 3 }}>
                    <span style={{ fontSize: 10.5 }}>
                      <b>{c.author.name}</b> <span className="dim">· {timeAgo(c.createdAt)} ago</span>
                    </span>
                    <div className="comment__body">
                      <Mentions text={c.body} />
                    </div>
                  </div>
                </div>
              ))}
              {detail && detail.comments.length === 0 && <div className="dim">No comments yet.</div>}
            </div>
            {canEdit && <CommentBox taskId={task.id} project={project} onPosted={(c) => setDetail((d) => (d && !d.comments.some((x) => x.id === c.id) ? { ...d, comments: [...d.comments, c] } : d))} />}
          </section>
        </div>
      </aside>

      {camera && <CameraModal onClose={() => setCamera(false)} onCapture={(f) => void send([f])} />}
      {preview && (
        <Modal title={preview.name} onClose={() => setPreview(null)} footer={<a className="btn btn--ink" href={preview.url} target="_blank" rel="noopener">Open original</a>}>
          <img src={preview.url} alt={preview.name} style={{ width: "100%", border: "1.5px solid var(--ink)" }} />
        </Modal>
      )}
      {confirmDel && (
        <Modal
          title="Delete ticket?"
          onClose={() => setConfirmDel(false)}
          footer={
            <>
              <button className="btn btn--ghost" onClick={() => setConfirmDel(false)}>
                Keep it
              </button>
              <button className="btn btn--signal" onClick={() => void deleteTicket()} disabled={deleting} aria-busy={deleting}>
                {deleting ? "Deleting…" : `Delete ${ticketRef(project.key, task.number)}`}
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>The ticket, its comments and its attachments are removed for everyone. This can't be undone.</p>
        </Modal>
      )}
    </>
  );
}

function Mentions({ text }: { text: string }) {
  const parts = text.split(/((?:^|\s)@[\p{L}\d._-]{2,40})/u);
  return (
    <>
      {parts.map((p, i) =>
        /@[\p{L}\d._-]{2,40}$/u.test(p) ? (
          <Fragment key={i}>
            {p.startsWith(" ") || p.startsWith("\n") ? p[0] : ""}
            <span className="mention">{p.trim()}</span>
          </Fragment>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

/** Comment input with an @mention picker (arrow keys + Enter, or click). */
function CommentBox({ taskId, project, onPosted }: { taskId: string; project: ProjectDTO; onPosted: (c: CommentDTO) => void }) {
  const [body, setBody] = useState("");
  const [query, setQuery] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const ref = useRef<HTMLTextAreaElement>(null);
  const handle = (name: string) => name.split(" ")[0]!;
  const matches =
    query === null ? [] : project.members.filter((m) => handle(m.user.name).toLowerCase().startsWith(query.toLowerCase())).slice(0, 6);

  function onChange(v: string) {
    setBody(v);
    const caret = ref.current?.selectionStart ?? v.length;
    const m = v.slice(0, caret).match(/(?:^|\s)@([\p{L}\d._-]*)$/u);
    setQuery(m ? m[1]! : null);
    setSel(0);
  }

  function pick(name: string) {
    const el = ref.current!;
    const caret = el.selectionStart;
    const before = body.slice(0, caret).replace(/@([\p{L}\d._-]*)$/u, `@${handle(name)} `);
    const next = before + body.slice(caret);
    setBody(next);
    setQuery(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(before.length, before.length);
    });
  }

  async function post() {
    if (!body.trim() || busy) return;
    setBusy(true);
    try {
      onPosted(await api<CommentDTO>(`/tasks/${taskId}/comments`, { method: "POST", ...json({ body: body.trim() }) }));
      setBody("");
    } catch (e) {
      toast(errorMessage(e), { err: true }); // the text stays in the box to retry
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="comment-box" style={{ position: "relative" }}>
      <textarea
        ref={ref}
        className="textarea"
        style={{ minHeight: 70 }}
        placeholder="Write a comment… type @ to mention someone. ⌘↵ to send."
        value={body}
        aria-label="Comment"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (matches.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setSel((s) => (s + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              return pick(matches[sel]!.user.name);
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              return setQuery(null);
            }
          }
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void post();
        }}
      />
      {matches.length > 0 && (
        <div className="menu menu--inline menu--up" role="listbox" style={{ left: 10 }}>
          <div className="menu__head">Mention</div>
          {matches.map((m, i) => (
            <button
              key={m.user.id}
              type="button"
              role="option"
              aria-selected={i === sel}
              className="menu__item"
              onMouseDown={(e) => {
                e.preventDefault();
                pick(m.user.name);
              }}
            >
              <Avatar user={m.user} size="sm" /> {m.user.name}
            </button>
          ))}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button className="btn btn--ink btn--sm" onClick={() => void post()} disabled={!body.trim() || busy} aria-busy={busy}>
          {busy ? "Posting…" : "Post comment"}
        </button>
      </div>
    </div>
  );
}
