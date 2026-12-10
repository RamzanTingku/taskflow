import { InstrumentSerif_400Regular, InstrumentSerif_400Regular_Italic } from "@expo-google-fonts/instrument-serif";
import { JetBrainsMono_400Regular, JetBrainsMono_700Bold } from "@expo-google-fonts/jetbrains-mono";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { session } from "@/lib/api";
import { listenForTaps } from "@/lib/push";
import { C, F } from "@/lib/theme";

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
    JetBrainsMono_400Regular,
    JetBrainsMono_700Bold,
  });
  const [sessionLoaded, setSessionLoaded] = useState(false);

  useEffect(() => {
    session.load().finally(() => setSessionLoaded(true));
    return listenForTaps();
  }, []);

  if (!fontsLoaded || !sessionLoaded) return <View style={{ flex: 1, backgroundColor: C.paper }} />;

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: C.paper },
          headerTintColor: C.ink,
          headerShadowVisible: false,
          headerTitleStyle: { fontFamily: F.serifItalic, fontSize: 22 },
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: C.paper },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="boards" options={{ title: "Task/flow" }} />
        <Stack.Screen name="board/[id]" options={{ title: "" }} />
        <Stack.Screen name="ticket/[id]" options={{ presentation: "modal", title: "" }} />
      </Stack>
    </>
  );
}
