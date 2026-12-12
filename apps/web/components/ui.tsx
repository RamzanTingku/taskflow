"use client";
import type { UserDTO } from "@taskflow/shared";
import Link from "next/link";
import { createPortal } from "react-dom";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { ApiError, errorMessage } from "@/lib/api";

// ---------- Dropdown ----------
const CloseCtx = createContext<() => void>(() => {});

/**
 * Paper-slip dropdown. Closes on outside click, Escape and selection; arrow keys move
 * between items. Pointer events stop here so menus inside draggable cards don't start a drag.
 */
export function Dropdown({
  button,
  children,
  label,
  className = "",
  buttonClass = "tool",
  menuClass = "",
  disabled,
  block,
  buttonAttrs,
}: {
  buttonAttrs?: Record<string, string>;
  button: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  label: string;
  className?: string;
  buttonClass?: string;
  menuClass?: string;
  disabled?: boolean;
  block?: boolean;
}) {
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  const open = pos !== null;
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setPos(null);
    btn.current?.focus();
  }, []);

  /** Menus render in a portal with fixed positioning, so columns and drawers can't clip them. */
  function place() {
    const r = btn.current!.getBoundingClientRect();
    const w = Math.min(menuClass.includes("menu--wide") ? 360 : 260, window.innerWidth - 16);
    const right = menuClass.includes("menu--right") || r.left + w > window.innerWidth;
    const up = window.innerHeight - r.bottom < 320 && r.top > window.innerHeight - r.bottom;
    // Right-aligned to the button, unless that would push the menu off the left edge.
    const horiz = right ? (r.right - w < 8 ? { left: 8 } : { right: Math.max(8, window.innerWidth - r.right) }) : { left: r.left };
    setPos({
      ...horiz,
      ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
      minWidth: Math.max(200, r.width),
      maxHeight: Math.min(380, (up ? r.top : window.innerHeight - r.bottom) - 16),
    });
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!root.current?.contains(t) && !menu.current?.contains(t)) setPos(null);
    };
    const onMove = (e: Event) => !menu.current?.contains(e.target as Node) && setPos(null);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    // Focus the selected item, or the first one.
    const items = menu.current?.querySelectorAll<HTMLElement>(".menu__item");
    const sel = menu.current?.querySelector<HTMLElement>('.menu__item[aria-checked="true"]');
    (sel ?? items?.[0])?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open]);

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      return close();
    }
    if (e.key === "Tab") return setPos(null);
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLElement>(".menu__item") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  }

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div ref={root} className={`dd${block ? " dd--block" : ""} ${className}`} onPointerDown={stop} onClick={stop} onKeyDown={onKey}>
      <button
        ref={btn}
        type="button"
        className={buttonClass}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        disabled={disabled}
        {...buttonAttrs}
        onClick={() => (open ? setPos(null) : place())}
        style={block ? { width: "100%" } : undefined}
      >
        {button}
      </button>
      {open &&
        createPortal(
          <div ref={menu} role="menu" aria-label={label} className={`menu ${menuClass}`} style={pos} onPointerDown={stop} onClick={stop} onKeyDown={onKey}>
            <CloseCtx.Provider value={close}>{typeof children === "function" ? children(close) : children}</CloseCtx.Provider>
          </div>,
          document.body,
        )}
    </div>
  );
}

export function MenuItem({
  children,
  onSelect,
  checked,
  danger,
  keepOpen,
}: {
  children: ReactNode;
  onSelect: () => void;
  checked?: boolean;
  danger?: boolean;
  keepOpen?: boolean;
}) {
  const close = useContext(CloseCtx);
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      className={`menu__item${danger ? " menu__item--danger" : ""}`}
      onClick={() => {
        onSelect();
        if (!keepOpen) close();
      }}
    >
      {children}
    </button>
  );
}

export const MenuSep = () => <div className="menu__sep" role="separator" />;
export const MenuHead = ({ children }: { children: ReactNode }) => <div className="menu__head">{children}</div>;
export const Chev = () => (
  <svg className="chev" width="9" height="6" viewBox="0 0 9 6" aria-hidden>
    <path d="M.5.5 4.5 5 8.5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

// ---------- Avatar ----------
function hue(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 5;
}

export function Avatar({ user, size = "", title }: { user: UserDTO | null | undefined; size?: "" | "sm" | "lg"; title?: string }) {
  const cls = `av${size ? ` av--${size}` : ""}`;
  if (!user) return <span className={`${cls} av--empty`} title={title ?? "Unassigned"}>–</span>;
  return (
    <span className={`${cls} av--c${hue(user.id)}`} title={title ?? user.name}>
      {user.avatarUrl ? <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" /> : user.initials}
    </span>
  );
}

// ---------- Modal ----------
export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean | "full" }) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="modal-scrim" onClick={onClose} />
      <div className={wide === "full" ? "modal modal--full" : wide ? "modal modal--wide" : "modal"} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}>
        <div className="modal__head">
          <span className="serif" style={{ fontSize: 26 }}>
            {title}
          </span>
          <button className="btn btn--ghost btn--sm" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="modal__body">{children}</div>
        {footer && <div className="modal__foot">{footer}</div>}
      </div>
    </>
  );
}

// ---------- Toasts ----------
type Toast = { id: number; text: ReactNode; err?: boolean; action?: { label: string; run: () => void } };
const ToastCtx = createContext<(text: ReactNode, opts?: { err?: boolean; action?: Toast["action"] }) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function Toasts({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = useCallback((text: ReactNode, opts: { err?: boolean; action?: Toast["action"] } = {}) => {
    const id = Date.now() + Math.random();
    setList((l) => [...l.slice(-2), { id, text, ...opts }]);
    // Errors stay longer: they're usually longer, and need reading.
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), opts.action || opts.err ? 6500 : 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={`toast${t.err ? " toast--err" : ""}`} role={t.err ? "alert" : "status"}>
            <span>{t.text}</span>
            {t.action && (
              <button
                className="btn btn--sm btn--signal"
                onClick={() => {
                  t.action!.run();
                  setList((l) => l.filter((x) => x.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- Misc ----------
export function timeAgo(iso: string) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

export const ROLE_COPY: Record<string, string> = {
  OWNER: "Everything, including other owners and deleting the organisation.",
  ADMIN: "Manage members, invites and every project, private ones included.",
  MEMBER: "Edit tickets in shared projects, and in private ones you're added to.",
  VIEWER: "Read shared projects. Can't move or edit tickets.",
};

// ---------- Loading and errors ----------

/** Three columns filling in turn, like the TaskFlow mark. */
export function Spinner({ size = "" }: { size?: "" | "lg" }) {
  return (
    <span className={`spinner${size ? ` spinner--${size}` : ""}`} aria-hidden>
      <i />
      <i />
      <i />
    </span>
  );
}

/**
 * Placeholder while something loads. Waits a moment before showing, so fast loads don't flash.
 * `page` centres it in the viewport.
 */
export function Loading({ label = "Loading", page = false }: { label?: string; page?: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), 180);
    return () => clearTimeout(t);
  }, []);
  const body = show && (
    <div className="loading" role="status">
      <Spinner size={page ? "lg" : ""} />
      <span className="caps dim">{label}…</span>
    </div>
  );
  return page ? <div className="center">{body}</div> : body || null;
}

/**
 * Something failed to load: says what happened and offers to try again.
 * `inline` fits inside a section instead of taking the page.
 */
export function ErrorPanel({
  error,
  onRetry,
  title,
  back,
  inline = false,
}: {
  error: unknown;
  onRetry?: () => Promise<unknown> | void;
  title?: string;
  back?: { href: string; label: string } | null;
  inline?: boolean;
}) {
  const [retrying, setRetrying] = useState(false);
  const status = error instanceof ApiError ? error.status : 0;
  const tag = status === 0 ? "No answer" : `Error ${status}`;
  const heading =
    title ?? (status === 0 ? "Can't reach the server" : status === 404 ? "Not on file" : status === 403 ? "Not allowed" : "Something went wrong");
  const retry =
    onRetry &&
    (async () => {
      setRetrying(true);
      try {
        await onRetry();
      } finally {
        setRetrying(false);
      }
    });
  const link = back === undefined ? { href: "/", label: "Back to your projects" } : back;
  const box = (
    <div className={inline ? "error-inline" : "wake__box error-box"} role="alert">
      {!inline && <div className="caps dim">{tag}</div>}
      {inline ? <b>{heading}</b> : <h1 className="title" style={{ fontSize: 40, margin: 0 }}>{heading}</h1>}
      <p style={{ margin: 0 }}>{errorMessage(error)}</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {retry && (
          <button className={`btn ${inline ? "btn--sm" : "btn--ink"}`} onClick={() => void retry()} disabled={retrying} aria-busy={retrying}>
            {retrying ? "Trying…" : "Try again"}
          </button>
        )}
        {link && !inline && (
          <Link className="btn btn--ghost" href={link.href}>
            {link.label}
          </Link>
        )}
      </div>
    </div>
  );
  return inline ? box : <div className="center">{box}</div>;
}

/**
 * Runs an action from a button: tracks which one is busy, and turns any failure into an error
 * toast instead of an unhandled rejection. Returns undefined when the action failed.
 */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async <T,>(key: string, fn: () => Promise<T>, opts: { ok?: ReactNode } = {}): Promise<T | undefined> => {
      setBusy(key);
      try {
        const r = await fn();
        if (opts.ok) toast(opts.ok);
        return r;
      } catch (e) {
        toast(errorMessage(e), { err: true });
        return undefined;
      } finally {
        setBusy((b) => (b === key ? null : b));
      }
    },
    [toast],
  );
  return { run, busy };
}

/** Loads data for a page: state, error and a reload that keeps old data on screen. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(fn, deps);
  const reload = useCallback(async () => {
    try {
      const d = await load();
      setData(d);
      setError(null);
      return d;
    } catch (e) {
      setError(e);
      return null;
    }
  }, [load]);
  return { data, setData, error, reload };
}

// ---------- Password field ----------

/** A password input with a Show/Hide button, so people can check what they typed. */
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [shown, setShown] = useState(false);
  return (
    <span className="pw">
      <input {...props} type={shown ? "text" : "password"} className={props.className ?? "input"} spellCheck={false} autoCapitalize="off" />
      <button
        type="button"
        className="pw__toggle caps"
        onClick={() => setShown((v) => !v)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        aria-controls={props.id}
        disabled={props.disabled}
      >
        {shown ? "Hide" : "Show"}
      </button>
    </span>
  );
}
