import React from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../../src/auth/AuthContext";

export default function HomeScreen() {
  const { user, appEnv, apiBaseUrl, logout } = useAuth();

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.badge}>M1 AUTH VERIFIED</Text>
        <Text style={styles.title}>Welcome, {user?.full_name}</Text>
        <Text style={styles.email}>{user?.email}</Text>

        <View style={styles.infoBox}>
          <Text style={styles.infoRow}>
            Timezone: <Text style={styles.infoValue}>{user?.timezone}</Text>
          </Text>
          <Text style={styles.infoRow}>
            Environment: <Text style={styles.infoValue}>{appEnv}</Text>
          </Text>
          <Text style={styles.infoRow}>
            API URL: <Text style={styles.infoValue}>{apiBaseUrl}</Text>
          </Text>
          <Text style={styles.infoRow}>
            Token Storage: <Text style={styles.infoValue}>expo-secure-store (device keychain)</Text>
          </Text>
        </View>

        <Text style={styles.note}>
          M1 (Auth), M2 (Tasks &amp; Alerts), M3 (Calendar), and M4 (Tap-to-Talk Voice using
          expo-audio) are active. Native push notifications remain paused pending approval.
        </Text>

        <Pressable style={styles.logoutBtn} onPress={() => void logout()}>
          <Text style={styles.logoutText}>Sign out</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#09090b", justifyContent: "center", padding: 20 },
  card: {
    backgroundColor: "#18181b",
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: "#27272a",
  },
  badge: {
    alignSelf: "flex-start",
    color: "#6ee7b7",
    backgroundColor: "#064e3b",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 12,
  },
  title: { fontSize: 24, fontWeight: "700", color: "#ffffff" },
  email: { fontSize: 14, color: "#a1a1aa", marginTop: 4 },
  infoBox: {
    marginTop: 18,
    backgroundColor: "#09090b",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#27272a",
    padding: 14,
    gap: 8,
  },
  infoRow: { color: "#a1a1aa", fontSize: 13 },
  infoValue: { color: "#f4f4f5", fontWeight: "500" },
  note: { color: "#71717a", fontSize: 12, marginTop: 16, lineHeight: 18 },
  logoutBtn: {
    marginTop: 22,
    borderWidth: 1,
    borderColor: "#dc2626",
    backgroundColor: "#450a0a",
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: "center",
  },
  logoutText: { color: "#fca5a5", fontSize: 14, fontWeight: "600" },
});
