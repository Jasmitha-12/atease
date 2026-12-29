import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";

import type { LifeOSApiClient } from "../api/client";

const DEVICE_ID_STORAGE_KEY = "lifeos_fcm_device_id";
export const ANDROID_REMINDERS_CHANNEL_ID = "lifeos-reminders";

// Configure foreground notification display cleanly
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export async function setupAndroidNotificationChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(ANDROID_REMINDERS_CHANNEL_ID, {
    name: "LifeOS Reminders",
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: "#6366f1",
  });
}

/**
 * Registers a genuine native FCM registration token with the LifeOS backend.
 * - On Android, Notifications.getDevicePushTokenAsync() returns the native FCM token.
 * - On iOS, Expo's getDevicePushTokenAsync() returns a raw APNs token (NOT an FCM token),
 *   so we intentionally skip sending it until @react-native-firebase/messaging is configured
 *   in an iOS dev build (matching Phase M5 architecture correction #1).
 */
export async function registerAndroidFcmDevice(api: LifeOSApiClient): Promise<string | null> {
  if (Platform.OS !== "android") {
    return null;
  }

  try {
    await setupAndroidNotificationChannel();
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== "granted") {
      return null;
    }

    const tokenData = await Notifications.getDevicePushTokenAsync();
    const fcmToken = typeof tokenData.data === "string" ? tokenData.data.trim() : "";
    if (!fcmToken || fcmToken.length < 20) {
      return null;
    }

    const registered = await api.registerDeviceToken({
      fcm_token: fcmToken,
      platform: "android",
      device_name: "Android Device",
    });
    await SecureStore.setItemAsync(DEVICE_ID_STORAGE_KEY, registered.id);
    return registered.id;
  } catch {
    // Best effort: never block authentication if Expo Go / emulator lacks FCM credentials
    return null;
  }
}

export function subscribeToFcmTokenRefresh(api: LifeOSApiClient): () => void {
  if (Platform.OS !== "android") {
    return () => {};
  }
  const sub = Notifications.addPushTokenListener(async (tokenObj) => {
    const newToken = typeof tokenObj.data === "string" ? tokenObj.data.trim() : "";
    if (!newToken || newToken.length < 20) return;
    try {
      const savedId = await SecureStore.getItemAsync(DEVICE_ID_STORAGE_KEY);
      if (savedId) {
        await api.updateDeviceToken(savedId, { fcm_token: newToken });
      } else {
        const reg = await api.registerDeviceToken({
          fcm_token: newToken,
          platform: "android",
          device_name: "Android Device",
        });
        await SecureStore.setItemAsync(DEVICE_ID_STORAGE_KEY, reg.id);
      }
    } catch {
      // Best effort refresh
    }
  });
  return () => sub.remove();
}

/**
 * Unregisters this device on the backend BEFORE clearing the JWT so the
 * authenticated DELETE request succeeds cleanly.
 */
export async function unregisterCurrentFcmDevice(api: LifeOSApiClient): Promise<void> {
  try {
    const savedId = await SecureStore.getItemAsync(DEVICE_ID_STORAGE_KEY);
    if (savedId) {
      await api.deleteDeviceToken(savedId);
      await SecureStore.deleteItemAsync(DEVICE_ID_STORAGE_KEY);
    }
  } catch {
    // Best effort cleanup; never block logout
    try {
      await SecureStore.deleteItemAsync(DEVICE_ID_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}
