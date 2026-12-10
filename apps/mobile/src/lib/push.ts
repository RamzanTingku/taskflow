import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { router } from "expo-router";
import { Platform } from "react-native";
import { post } from "./api";

Notifications.setNotificationHandler({
  // In the foreground the in-app toast already shows it; keep the system list tidy.
  handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }),
});

/**
 * Registers this device for Expo push (assignments, mentions, comments, moves, invites).
 * Needs a physical device, a development build and an EAS projectId; otherwise it returns
 * the reason, and the in-app inbox and live toasts still work.
 */
export async function registerForPush(): Promise<string> {
  if (Platform.OS === "web") return "Web preview: use the web app for browser push";
  if (!Device.isDevice) return "Simulator: push needs a physical device";
  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) return "No EAS projectId: run `eas init` to enable push";

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Ticket activity",
      importance: AndroidImportance.DEFAULT,
      lightColor: "#e2431c",
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== "granted") return "Permission denied in system settings";

  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  await post("/push/expo", { token: data });
  return "On for this device";
}

/** Server notification payloads carry projectId/taskId; open the ticket on tap. */
export function openFromData(data: { projectId?: string | null; taskId?: string | null; url?: string }) {
  if (data.projectId && data.taskId) router.push({ pathname: "/ticket/[id]", params: { id: data.taskId, projectId: data.projectId } });
  else if (data.projectId) router.push({ pathname: "/project/[id]", params: { id: data.projectId } });
  else if (data.url?.startsWith("/invite/")) router.push({ pathname: "/invite/[token]", params: { token: data.url.slice(8) } });
}

export function listenForTaps() {
  if (Platform.OS === "web") return () => {};
  // Cold start: the app was opened by tapping a notification.
  void Notifications.getLastNotificationResponseAsync().then((r) => r && openFromData(r.notification.request.content.data as never));
  const sub = Notifications.addNotificationResponseReceivedListener((r) => openFromData(r.notification.request.content.data as never));
  return () => sub.remove();
}
