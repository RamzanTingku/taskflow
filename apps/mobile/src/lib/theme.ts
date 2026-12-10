/**
 * Dispatch Ledger, mobile edition. Same tokens as the web app (apps/web/app/globals.css):
 * warm paper, ink rules, one signal colour, no radii, hard offset shadows.
 */
export const C = {
  paper: "#ece8de",
  paper2: "#e3ded1",
  card: "#f7f4ec",
  ink: "#16140f",
  ink2: "#4a463c",
  ink3: "#8b8574",
  hair: "#c9c2b0",
  signal: "#e2431c",
  mark: "#f1dc4a",
  ok: "#2f6b3a",
} as const;

export const F = {
  serif: "InstrumentSerif_400Regular",
  serifItalic: "InstrumentSerif_400Regular_Italic",
  mono: "JetBrainsMono_400Regular",
  monoBold: "JetBrainsMono_700Bold",
} as const;

export const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

export const PRIORITY_EDGE = { LOW: 0, MEDIUM: 3, HIGH: 5, URGENT: 7 } as const;

export const caps = {
  fontFamily: F.mono,
  fontSize: 10,
  letterSpacing: 1,
  textTransform: "uppercase" as const,
  color: C.ink,
};

export const shadow = (n = 3, color: string = C.ink) => ({ boxShadow: `${n}px ${n}px 0px ${color}` });
export const AV = [C.ink, C.mark, C.signal, C.card, "#c9d9c2"] as const;
export const AV_FG = [C.paper, C.ink, C.card, C.ink, C.ink] as const;
export const PRIO_LABEL = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" } as const;
export const ROLE_COPY: Record<string, string> = {
  OWNER: "Everything, including other owners.",
  ADMIN: "Members, invites and every project, private ones included.",
  MEMBER: "Edit tickets in shared projects and private ones you're added to.",
  VIEWER: "Read shared projects. Can't move or edit tickets.",
};
