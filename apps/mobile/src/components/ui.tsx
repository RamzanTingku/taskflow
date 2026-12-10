import type { UserDTO } from "@taskflow/shared";
import { useState, type ReactNode } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { app, useApp } from "@/lib/store";
import { AV, AV_FG, C, caps, F, shadow } from "@/lib/theme";

export function Btn({
  label,
  variant = "plain",
  small,
  style,
  icon,
  ...rest
}: PressableProps & { label: string; variant?: "plain" | "ink" | "signal" | "dashed" | "ghost"; small?: boolean; style?: ViewStyle; icon?: ReactNode }) {
  const bg = variant === "ink" ? C.ink : variant === "signal" ? C.signal : variant === "dashed" || variant === "ghost" ? "transparent" : C.card;
  const fg = variant === "ink" || variant === "signal" ? C.card : C.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...rest}
      style={({ pressed }) => [
        s.btn,
        small && { paddingVertical: 7, paddingHorizontal: 10 },
        { backgroundColor: bg, borderStyle: variant === "dashed" ? "dashed" : "solid", borderColor: variant === "ghost" ? "transparent" : C.ink },
        pressed ? { transform: [{ translateX: 1 }, { translateY: 1 }] } : variant !== "dashed" && variant !== "ghost" && shadow(),
        rest.disabled && { opacity: 0.45 },
        style,
      ]}
    >
      {icon}
      <Text style={[caps, { color: fg, fontFamily: F.monoBold, fontSize: small ? 9.5 : 10.5 }]}>{label}</Text>
    </Pressable>
  );
}

export function Caps({ children, style, numberOfLines }: { children: ReactNode; style?: TextStyle; numberOfLines?: number }) {
  return (
    <Text style={[caps, style]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  );
}

function hue(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 5;
}

export function Avatar({ user, size = 28, live }: { user: UserDTO | null | undefined; size?: number; live?: boolean }) {
  const box = { width: size, height: size };
  if (!user)
    return (
      <View style={[s.av, box, { borderStyle: "dashed" }]}>
        <Text style={{ fontFamily: F.mono, fontSize: 10, color: C.ink3 }}>–</Text>
      </View>
    );
  const i = hue(user.id);
  return (
    <View style={[s.av, box, { backgroundColor: AV[i] }]} accessibilityLabel={user.name}>
      {user.avatarUrl ? (
        <Image source={{ uri: user.avatarUrl }} style={box} />
      ) : (
        <Text style={{ fontFamily: F.monoBold, fontSize: size < 26 ? 9 : 10, color: AV_FG[i] }}>{user.initials}</Text>
      )}
      {live && <View style={s.liveDot} />}
    </View>
  );
}

export function Field({ label, style, ...rest }: TextInputProps & { label: string }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 4 }}>
      <Caps style={{ color: C.ink2, fontSize: 9.5 }}>{label}</Caps>
      <TextInput
        placeholderTextColor={C.ink3}
        {...rest}
        onFocus={(e) => {
          setFocus(true);
          rest.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocus(false);
          rest.onBlur?.(e);
        }}
        style={[s.input, focus && { backgroundColor: C.mark }, style]}
      />
    </View>
  );
}

/** Bottom sheet in the paper-slip style. */
export function Sheet({ visible, onClose, title, children, scroll = true }: { visible: boolean; onClose: () => void; title: string; children: ReactNode; scroll?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.sheetWrap} pointerEvents="box-none">
        <View style={[s.sheet, { paddingBottom: insets.bottom + 14 }]}>
          <View style={s.grip} />
          <View style={s.sheetHead}>
            <Text style={{ fontFamily: F.serif, fontSize: 26, color: C.ink }}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
              <Text style={{ fontFamily: F.mono, fontSize: 16, color: C.ink }}>✕</Text>
            </Pressable>
          </View>
          {scroll ? (
            <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          ) : (
            children
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export type Option<T extends string> = { value: T; label: string; hint?: string; left?: ReactNode };

/** Dropdown: a field that opens a sheet of options. */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  title,
  compact,
  style,
}: {
  label?: string;
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
  disabled?: boolean;
  title?: string;
  compact?: boolean;
  style?: ViewStyle;
}) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.value === value);
  return (
    <View style={[{ gap: 4 }, style]}>
      {label && <Caps style={{ color: C.ink2, fontSize: 9.5 }}>{label}</Caps>}
      <Pressable
        disabled={disabled}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label ?? title ?? "Choose"}: ${cur?.label ?? ""}`}
        style={({ pressed }) => [s.pick, compact && { paddingVertical: 6, minHeight: 34 }, pressed && { backgroundColor: C.mark }, disabled && { opacity: 0.6 }]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
          {cur?.left}
          <Text style={{ fontFamily: F.mono, fontSize: 13, color: C.ink }} numberOfLines={1}>
            {cur?.label ?? "Choose"}
          </Text>
        </View>
        {!disabled && <Text style={{ fontFamily: F.mono, color: C.ink, fontSize: 11 }}>▾</Text>}
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={title ?? label ?? "Choose"}>
        <View style={s.menu}>
          {options.map((o) => {
            const on = o.value === value;
            return (
              <Pressable
                key={o.value}
                accessibilityRole="menuitem"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  setOpen(false);
                  if (!on) onChange(o.value);
                }}
                style={({ pressed }) => [s.opt, on && { backgroundColor: C.ink }, pressed && !on && { backgroundColor: C.mark }]}
              >
                {o.left}
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: F.mono, fontSize: 14, color: on ? C.card : C.ink }}>{o.label}</Text>
                  {o.hint && <Text style={{ fontFamily: F.mono, fontSize: 10.5, color: on ? C.hair : C.ink2, marginTop: 2 }}>{o.hint}</Text>}
                </View>
                {on && <Text style={{ color: C.card }}>●</Text>}
              </Pressable>
            );
          })}
        </View>
      </Sheet>
    </View>
  );
}

export function Seg<T extends string>({ options, value, onChange, disabled, accent }: { options: Option<T>[]; value: T; onChange: (v: T) => void; disabled?: boolean; accent?: (v: T) => string | undefined }) {
  return (
    <View style={s.seg} accessibilityRole="radiogroup">
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[s.segBtn, i < options.length - 1 && { borderRightWidth: 1 }, on && { backgroundColor: accent?.(o.value) ?? C.ink }]}
          >
            <Caps style={{ fontSize: 9.5, color: on ? C.card : C.ink }}>{o.label}</Caps>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ToastHost() {
  const { toasts } = useApp();
  const insets = useSafeAreaInsets();
  if (!toasts.length) return null;
  return (
    <View pointerEvents="box-none" style={[s.toasts, { bottom: insets.bottom + 20 }]}>
      {toasts.map((t) => (
        <Pressable
          key={t.id}
          onPress={() => {
            app.dismiss(t.id);
            t.onPress?.();
          }}
          style={[s.toast, shadow(5, t.err ? C.mark : C.signal)]}
          accessibilityRole="alert"
        >
          <Text style={{ fontFamily: F.mono, fontSize: 12.5, color: C.paper, flexShrink: 1 }}>{t.text}</Text>
          {t.onPress && <Caps style={{ color: C.mark, fontSize: 9.5 }}>Open</Caps>}
        </Pressable>
      ))}
    </View>
  );
}

export function timeAgo(iso: string) {
  const sec = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  if (sec < 86400) return `${Math.round(sec / 3600)}h`;
  return `${Math.round(sec / 86400)}d`;
}

export const s = StyleSheet.create({
  btn: { borderWidth: 1.5, borderColor: C.ink, paddingVertical: 12, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  av: { borderWidth: 1.5, borderColor: C.ink, alignItems: "center", justifyContent: "center", overflow: "visible", backgroundColor: C.card },
  liveDot: { position: "absolute", right: -4, top: -4, width: 8, height: 8, backgroundColor: C.signal, borderWidth: 1.5, borderColor: C.paper },
  input: { borderBottomWidth: 1.5, borderColor: C.ink, paddingVertical: 9, fontFamily: F.mono, fontSize: 15, color: C.ink },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(22,20,15,.35)" },
  sheetWrap: { flex: 1, justifyContent: "flex-end" },
  sheet: { backgroundColor: C.paper, borderTopWidth: 3, borderColor: C.ink, paddingHorizontal: 18, paddingTop: 8, maxHeight: "88%" },
  grip: { alignSelf: "center", width: 44, height: 4, backgroundColor: C.ink, marginBottom: 6 },
  sheetHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 10, marginBottom: 12, borderBottomWidth: 1, borderColor: C.ink },
  pick: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, paddingHorizontal: 10, paddingVertical: 10, minHeight: 44 },
  menu: { borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, padding: 4, ...shadow(5) },
  opt: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, paddingHorizontal: 10, minHeight: 48 },
  seg: { flexDirection: "row", borderWidth: 1.5, borderColor: C.ink },
  segBtn: { flexGrow: 1, alignItems: "center", paddingVertical: 10, paddingHorizontal: 12, borderColor: C.ink },
  toasts: { position: "absolute", left: 16, right: 16, alignItems: "center", gap: 8 },
  toast: { backgroundColor: C.ink, paddingVertical: 12, paddingHorizontal: 16, flexDirection: "row", gap: 12, alignItems: "center", maxWidth: 420 },
});
