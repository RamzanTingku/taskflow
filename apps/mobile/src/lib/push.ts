import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { Platform } from "react-native";
import { post } from "./api";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/**
 * Registers this device for "ticket assigned to you" pushes.
 * Needs a physical device, a development build (not Expo Go) and an EAS projectId;
 * otherwise it returns a reason and the app works without push.
 */
export async function registerForPush(): Promise<string> {
  if (Platform.OS === "web") return "web: push not supported";
  if (!Device.isDevice) return "simulator: push needs a physical device";
  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) return "no EAS projectId: run `eas init` to enable push";

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Assignments",
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: "#e2431c",
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== "granted") return "permission denied";

  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  await post("/push-tokens", { token: data });
  return "registered";
}

/** Opens the right ticket when a push notification is tapped. */
export function listenForTaps() {
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const { boardId, taskId } = r.notification.request.content.data as { boardId?: string; taskId?: string };
    if (boardId && taskId) router.push({ pathname: "/ticket/[id]", params: { id: taskId, boardId } });
  });
  return () => sub.remove();
}
