import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { ApiError } from "../../src/api/client";
import { useAuth } from "../../src/auth/AuthContext";
import type { DailyBriefing, NotificationItem } from "../../src/types/lifeos";
import { formatShortDateTime } from "../../src/utils/taskFilters";

const SNOOZE_PRESETS = [
  { label: "15m", minutes: 15 },
  { label: "1h", minutes: 60 },
  { label: "Tomorrow", minutes: 1440 },
];

export default function AlertsScreen() {
  const { api, user } = useAuth();
  const timeZone = user?.timezone || "Asia/Kolkata";

  const [tab, setTab] = useState<"all" | "unread">("all");
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [briefing, setBriefing] = useState<DailyBriefing | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);

  const loadAll = useCallback(
    async (isPullRefresh = false) => {
      if (isPullRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      setIsOffline(false);
      try {
        const [notifs, daily] = await Promise.all([
          api.listNotifications(tab),
          api.getDailyBriefing(),
        ]);
        setItems(notifs);
        setBriefing(daily);
      } catch (err) {
        if (err instanceof ApiError) {
          setIsOffline(err.isNetworkError);
          setError(err.message);
        } else {
          setError("Failed to load alerts and daily briefing.");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, tab]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleAction(fn: () => Promise<unknown>, fallbackErr: string) {
    try {
      await fn();
      await loadAll();
    } catch (err) {
      Alert.alert("Action failed", err instanceof ApiError ? err.message : fallbackErr);
    }
  }

  function renderNotification({ item }: { item: NotificationItem }) {
    const unread = item.status === "unread";
    return (
      <View style={[styles.card, unread && styles.cardUnread]}>
        <Text style={styles.notifTitle}>{item.title}</Text>
        <Text style={styles.notifBody}>{item.body}</Text>
        <Text style={styles.notifMeta}>
          {formatShortDateTime(item.created_at, timeZone)} · {item.status}
        </Text>
        <View style={styles.actionsRow}>
          {unread && (
            <Pressable
              onPress={() =>
                void handleAction(() => api.markNotificationRead(item.id), "Could not mark read.")
              }
              style={styles.actionBtn}
            >
              <Text style={styles.actionText}>Mark read</Text>
            </Pressable>
          )}
          {SNOOZE_PRESETS.map((s) => (
            <Pressable
              key={s.minutes}
              onPress={() =>
                void handleAction(
                  () => api.snoozeNotification(item.id, s.minutes),
                  "Could not snooze."
                )
              }
              style={styles.actionBtn}
            >
              <Text style={styles.snoozeText}>Snooze {s.label}</Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() =>
              void handleAction(() => api.dismissNotification(item.id), "Could not dismiss.")
            }
            style={styles.dismissBtn}
          >
            <Text style={styles.dismissText}>Dismiss</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {isOffline && (
        <View style={styles.offlineBanner}>
          <Text style={styles.offlineText}>Offline — showing last loaded alerts.</Text>
        </View>
      )}
      {error && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void loadAll()} style={styles.retryBtn}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      )}

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#818cf8" />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={renderNotification}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadAll(true)}
              tintColor="#818cf8"
            />
          }
          ListHeaderComponent={
            <View style={styles.headerBlock}>
              {briefing && (
                <View style={styles.briefingCard}>
                  <Text style={styles.briefingBadge}>DAILY BRIEFING ({briefing.timezone})</Text>
                  <Text style={styles.briefingText}>{briefing.summary}</Text>
                  <View style={styles.statsRow}>
                    <Text style={styles.statText}>
                      Today Tasks: <Text style={styles.statVal}>{briefing.today_tasks_count}</Text>
                    </Text>
                    <Text style={styles.statText}>
                      Events: <Text style={styles.statVal}>{briefing.today_events_count}</Text>
                    </Text>
                    <Text style={styles.statText}>
                      Overdue:{" "}
                      <Text style={[styles.statVal, { color: "#fca5a5" }]}>
                        {briefing.overdue_tasks_count}
                      </Text>
                    </Text>
                    <Text style={styles.statText}>
                      Tomorrow:{" "}
                      <Text style={[styles.statVal, { color: "#fcd34d" }]}>
                        {briefing.tomorrow_deadlines_count}
                      </Text>
                    </Text>
                  </View>
                </View>
              )}

              <View style={styles.tabRow}>
                <View style={styles.tabGroup}>
                  {(["all", "unread"] as const).map((t) => (
                    <Pressable
                      key={t}
                      onPress={() => setTab(t)}
                      style={[styles.tabPill, tab === t && styles.tabPillActive]}
                    >
                      <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
                        {t === "all" ? "All" : "Unread"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Pressable
                  onPress={() =>
                    void handleAction(() => api.markAllNotificationsRead(), "Could not mark all read.")
                  }
                >
                  <Text style={styles.markAllText}>Mark all read</Text>
                </Pressable>
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>No notifications</Text>
              <Text style={styles.emptySub}>You are all caught up.</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#09090b" },
  offlineBanner: { backgroundColor: "#451a03", padding: 10, borderBottomWidth: 1, borderBottomColor: "#b45309" },
  offlineText: { color: "#fcd34d", fontSize: 12, textAlign: "center" },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#450a0a",
    padding: 10,
    gap: 10,
  },
  errorText: { color: "#fca5a5", fontSize: 12, flex: 1 },
  retryBtn: { borderWidth: 1, borderColor: "#fca5a5", borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 },
  retryText: { color: "#fca5a5", fontSize: 12, fontWeight: "600" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center" },
  listContent: { padding: 14, gap: 10, flexGrow: 1 },
  headerBlock: { gap: 12, marginBottom: 4 },
  briefingCard: {
    backgroundColor: "#1e1b4b",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#4338ca",
    padding: 16,
  },
  briefingBadge: { color: "#a5b4fc", fontSize: 11, fontWeight: "700", marginBottom: 6 },
  briefingText: { color: "#f4f4f5", fontSize: 14, lineHeight: 20 },
  statsRow: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 10 },
  statText: { color: "#c7d2fe", fontSize: 12 },
  statVal: { color: "#ffffff", fontWeight: "700" },
  tabRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  tabGroup: { flexDirection: "row", gap: 6 },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#3f3f46",
    backgroundColor: "#18181b",
  },
  tabPillActive: { backgroundColor: "#6366f1", borderColor: "#6366f1" },
  tabText: { color: "#a1a1aa", fontSize: 12 },
  tabTextActive: { color: "#ffffff", fontWeight: "600" },
  markAllText: { color: "#818cf8", fontSize: 12, fontWeight: "600" },
  card: { backgroundColor: "#18181b", borderRadius: 12, borderWidth: 1, borderColor: "#27272a", padding: 14 },
  cardUnread: { borderColor: "#6366f1", backgroundColor: "#1e1b4b33" },
  notifTitle: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
  notifBody: { color: "#d4d4d8", fontSize: 13, marginTop: 4 },
  notifMeta: { color: "#71717a", fontSize: 11, marginTop: 6 },
  actionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  actionBtn: { borderWidth: 1, borderColor: "#3f3f46", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  actionText: { color: "#e4e4e7", fontSize: 11 },
  snoozeText: { color: "#a5b4fc", fontSize: 11 },
  dismissBtn: { borderWidth: 1, borderColor: "#7f1d1d", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  dismissText: { color: "#fca5a5", fontSize: 11 },
  emptyBox: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 40 },
  emptyTitle: { color: "#f4f4f5", fontSize: 16, fontWeight: "600" },
  emptySub: { color: "#71717a", fontSize: 13, marginTop: 4 },
});
