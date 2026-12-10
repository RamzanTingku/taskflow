import { InstrumentSerif_400Regular, InstrumentSerif_400Regular_Italic } from "@expo-google-fonts/instrument-serif";
import { JetBrainsMono_400Regular, JetBrainsMono_700Bold } from "@expo-google-fonts/jetbrains-mono";
import { WS, type NotificationDTO, type OrgDTO } from "@taskflow/shared";
import { useFonts } from "expo-font";
import * as Haptics from "expo-haptics";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ToastHost } from "@/components/ui";
import { api, session } from "@/lib/api";
import { listenForTaps, openFromData } from "@/lib/push";
import { useSocket } from "@/lib/socket";
import { app } from "@/lib/store";
import { C } from "@/lib/theme";

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ InstrumentSerif_400Regular, InstrumentSerif_400Regular_Italic, JetBrainsMono_400Regular, JetBrainsMono_700Bold });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    Promise.all([session.load(), app.loadOrg()]).finally(() => setReady(true));
    return listenForTaps();
  }, []);

  if (!fontsLoaded || !ready) return <View style={{ flex: 1, backgroundColor: C.paper }} />;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.paper }}>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.paper } }}>
        <Stack.Screen name="ticket/[id]" options={{ presentation: "modal" }} />
      </Stack>
      <Live />
      <ToastHost />
    </GestureHandlerRootView>
  );
}

/** App-wide live notifications: unread badge + toast that opens the ticket. */
function Live() {
  const socket = useSocket();
  const [signedIn, setSignedIn] = useState(!!session.get());
  useEffect(() => {
    const off = session.subscribe((s) => setSignedIn(!!s));
    return () => {
      off();
    };
  }, []);

  useEffect(() => {
    if (!signedIn) return app.setUnread(0);
    api<{ unread: number }>("/notifications").then((r) => app.setUnread(r.unread), () => {});
    // Org list for every screen, so deep links (people, invite, ticket) work on a cold start.
    api<OrgDTO[]>("/orgs").then(app.setOrgs, () => {});
  }, [signedIn]);

  useEffect(() => {
    if (!socket) return;
    const onNote = (n: NotificationDTO) => {
      app.bumpUnread();
      app.toast(n.title, { onPress: n.projectId ? () => openFromData(n) : undefined });
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    };
    socket.on(WS.NOTIFICATION, onNote);
    return () => {
      socket.off(WS.NOTIFICATION, onNote);
    };
  }, [socket]);
  return null;
}
