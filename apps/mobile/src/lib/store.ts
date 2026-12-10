import type { OrgDTO } from "@taskflow/shared";
import { useSyncExternalStore } from "react";
import { storage } from "./storage";

/** Small app-wide state: current organisation, unread count and toasts. */
type Toast = { id: number; text: string; err?: boolean; onPress?: () => void };
type State = { orgId: string | null; orgs: OrgDTO[]; unread: number; toasts: Toast[] };
let state: State = { orgId: null, orgs: [], unread: 0, toasts: [] };
const subs = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
};

export const app = {
  get: () => state,
  subscribe(fn: () => void) {
    subs.add(fn);
    return () => subs.delete(fn);
  },
  async loadOrg() {
    set({ orgId: await storage.get("taskflow.org") });
  },
  setOrgs(orgs: OrgDTO[]) {
    const orgId = orgs.some((o) => o.id === state.orgId) ? state.orgId : orgs[0]?.id ?? null;
    set({ orgs, orgId });
    if (orgId) void storage.set("taskflow.org", orgId);
  },
  setOrg(orgId: string) {
    set({ orgId });
    void storage.set("taskflow.org", orgId);
  },
  setUnread: (unread: number) => set({ unread }),
  bumpUnread: () => set({ unread: state.unread + 1 }),
  toast(text: string, opts: { err?: boolean; onPress?: () => void } = {}) {
    const id = Date.now() + Math.random();
    set({ toasts: [...state.toasts.slice(-1), { id, text, ...opts }] });
    setTimeout(() => set({ toasts: state.toasts.filter((t) => t.id !== id) }), 3800);
  },
  dismiss: (id: number) => set({ toasts: state.toasts.filter((t) => t.id !== id) }),
};

export const useApp = () => useSyncExternalStore(app.subscribe, app.get, app.get);
