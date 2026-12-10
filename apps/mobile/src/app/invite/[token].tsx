import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Btn, Caps } from "@/components/ui";
import { api, post, session, signOut } from "@/lib/api";
import { app } from "@/lib/store";
import { C, F, shadow } from "@/lib/theme";

type Preview = { orgName: string; email: string; role: string; invitedBy: string };

/** Opened from the invite email (taskflow://invite/<token>) or an INVITED notification. */
export default function Invite() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const insets = useSafeAreaInsets();
  const [inv, setInv] = useState<Preview | null>(null);
  const [err, setErr] = useState("");
  const me = session.get()?.user;

  useEffect(() => {
    api<Preview>(`/invites/${token}`).then(setInv, (e: Error) => setErr(e.message));
  }, [token]);

  return (
    <View style={{ flex: 1, padding: 18, paddingTop: insets.top + 40 }}>
      <View style={{ borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, padding: 18, gap: 14, ...shadow(6) }}>
        <Caps style={{ color: C.ink2 }}>Invitation</Caps>
        {!inv && err ? (
          <>
            <Text style={{ fontFamily: F.serif, fontSize: 38, color: C.ink }}>Link no longer valid</Text>
            <Text style={{ fontFamily: F.mono, color: C.ink2 }}>{err}</Text>
            <Btn label="Open TaskFlow" onPress={() => router.replace("/")} />
          </>
        ) : inv ? (
          <>
            <Text style={{ fontFamily: F.serif, fontSize: 40, lineHeight: 42, color: C.ink }}>Join {inv.orgName}</Text>
            <Text style={{ fontFamily: F.mono, fontSize: 13, color: C.ink, lineHeight: 19 }}>
              {inv.invitedBy} invited {inv.email} as {inv.role.toLowerCase()}.
            </Text>
            {!!err && <Text style={{ fontFamily: F.monoBold, color: C.signal }}>{err}</Text>}
            {me?.email === inv.email ? (
              <Btn
                label={`Accept and open ${inv.orgName}`}
                variant="signal"
                onPress={async () => {
                  try {
                    const { orgId } = await post<{ orgId: string }>(`/invites/${token}/accept`);
                    app.setOrg(orgId);
                    router.replace("/home");
                  } catch (e) {
                    setErr((e as Error).message);
                  }
                }}
              />
            ) : (
              <>
                {me && <Text style={{ fontFamily: F.mono, fontSize: 12, color: C.ink2 }}>You&apos;re signed in as {me.email}.</Text>}
                <Btn
                  label={me ? "Switch account" : "Create account"}
                  variant="signal"
                  onPress={async () => {
                    if (me) await signOut();
                    router.replace({ pathname: "/login", params: { invite: token, email: inv.email, tab: "register" } });
                  }}
                />
                {!me && <Btn label="I have an account" onPress={() => router.replace({ pathname: "/login", params: { invite: token, email: inv.email } })} />}
              </>
            )}
          </>
        ) : null}
      </View>
    </View>
  );
}
