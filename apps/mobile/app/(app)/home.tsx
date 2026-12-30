import React from "react";
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { useAuth } from "../../src/auth/AuthContext";
import { colors, radii, spacing } from "../../src/theme/tokens";

const QUICK_ACTIONS = [
  {
    route: "/(app)/voice" as const,
    glyph: "◉",
    title: "Tap to Talk",
    subtitle: "Capture tasks or ask about your day",
    accent: colors.primarySoft,
    border: colors.primaryBorder,
  },
  {
    route: "/(app)/tasks" as const,
    glyph: "☑",
    title: "Tasks",
    subtitle: "Today, upcoming, overdue & recurring",
    accent: colors.surfaceElevated,
    border: colors.border,
  },
  {
    route: "/(app)/calendar" as const,
    glyph: "◫",
    title: "Calendar",
    subtitle: "Events alongside task deadlines",
    accent: colors.surfaceElevated,
    border: colors.border,
  },
  {
    route: "/(app)/alerts" as const,
    glyph: "◔",
    title: "Daily Briefing",
    subtitle: "Reminders, snooze & unread alerts",
    accent: colors.surfaceElevated,
    border: colors.border,
  },
];

export default function HomeScreen() {
  const { user, appEnv, apiBaseUrl, logout } = useAuth();
  const router = useRouter();
  const firstName = user?.full_name?.split(" ")[0] || "there";

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Hero Greeting */}
        <View style={styles.hero}>
          <View style={styles.statusPill}>
            <View style={styles.statusDot} />
            <Text style={styles.statusText}>Connected · {appEnv.toUpperCase()}</Text>
          </View>
          <Text style={styles.greeting}>Good day, {firstName}</Text>
          <Text style={styles.subGreeting}>
            Your personal command center for voice, tasks, calendar, and reminders.
          </Text>
        </View>

        {/* Quick Actions Grid */}
        <View style={styles.grid}>
          {QUICK_ACTIONS.map((item) => (
            <Pressable
              key={item.route}
              onPress={() => router.push(item.route)}
              style={[
                styles.actionCard,
                { backgroundColor: item.accent, borderColor: item.border },
              ]}
            >
              <Text style={styles.actionGlyph}>{item.glyph}</Text>
              <Text style={styles.actionTitle}>{item.title}</Text>
              <Text style={styles.actionSub}>{item.subtitle}</Text>
            </Pressable>
          ))}
        </View>

        {/* Account & Security Card */}
        <View style={styles.accountCard}>
          <Text style={styles.sectionLabel}>ACCOUNT &amp; SESSION</Text>
          <Text style={styles.accountName}>{user?.full_name}</Text>
          <Text style={styles.accountEmail}>{user?.email}</Text>

          <View style={styles.metaList}>
            <View style={styles.metaRow}>
              <Text style={styles.metaKey}>Timezone</Text>
              <Text style={styles.metaVal}>{user?.timezone}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaKey}>API</Text>
              <Text style={styles.metaVal} numberOfLines={1}>
                {apiBaseUrl}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaKey}>Token Vault</Text>
              <Text style={styles.metaVal}>Device Keychain</Text>
            </View>
          </View>

          <Pressable style={styles.logoutBtn} onPress={() => void logout()}>
            <Text style={styles.logoutText}>Sign out</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.md, gap: spacing.lg, paddingBottom: 32 },
  hero: { paddingTop: 6, gap: 8 },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    backgroundColor: colors.successSoft,
    borderColor: colors.successBorder,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success },
  statusText: { color: colors.success, fontSize: 11, fontWeight: "700", letterSpacing: 0.4 },
  greeting: { fontSize: 30, fontWeight: "800", color: colors.textPrimary, letterSpacing: -0.5 },
  subGreeting: { fontSize: 14, color: colors.textSecondary, lineHeight: 20 },
  grid: { gap: spacing.sm },
  actionCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.md,
    gap: 4,
  },
  actionGlyph: { color: colors.primaryBright, fontSize: 20, marginBottom: 2 },
  actionTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  actionSub: { color: colors.textSecondary, fontSize: 13 },
  accountCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 6,
  },
  sectionLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  accountName: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" },
  accountEmail: { color: colors.textSecondary, fontSize: 13, marginBottom: 8 },
  metaList: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
    gap: 8,
  },
  metaRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  metaKey: { color: colors.textMuted, fontSize: 12 },
  metaVal: { color: colors.textPrimary, fontSize: 12, fontWeight: "500", flexShrink: 1 },
  logoutBtn: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.md,
    paddingVertical: 12,
    alignItems: "center",
  },
  logoutText: { color: colors.danger, fontSize: 14, fontWeight: "600" },
});
