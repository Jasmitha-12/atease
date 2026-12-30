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
  container: { flex: 1, backgroundColor: "#07070c" },
  offlineBanner: { backgroundColor: "#2d1d06", padding: 10, borderBottomWidth: 1, borderBottomColor: "#6b430b" },
  offlineText: { color: "#fbbf24", fontSize: 12, textAlign: "center", fontWeight: "600" },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#2f0b0f",
    padding: 12,
    gap: 10,
  },
  errorText: { color: "#f87171", fontSize: 12, flex: 1 },
  retryBtn: { borderWidth: 1, borderColor: "#f87171", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  retryText: { color: "#f87171", fontSize: 12, fontWeight: "700" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center" },
  listContent: { padding: 16, gap: 12, flexGrow: 1 },
  headerBlock: { gap: 14, marginBottom: 4 },
  briefingCard: {
    backgroundColor: "#141432",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#3f3b96",
    padding: 18,
  },
  briefingBadge: { color: "#a5b4fc", fontSize: 11, fontWeight: "700", marginBottom: 8, letterSpacing: 0.7 },
  briefingText: { color: "#f8fafc", fontSize: 15, lineHeight: 22 },
  statsRow: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 12 },
  statText: { color: "#c7d2fe", fontSize: 12 },
  statVal: { color: "#ffffff", fontWeight: "800" },
  tabRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  tabGroup: { flexDirection: "row", gap: 6 },
  tabPill: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#32324c",
    backgroundColor: "#101018",
  },
  tabPillActive: { backgroundColor: "#6366f1", borderColor: "#6366f1" },
  tabText: { color: "#a1a1b5", fontSize: 12, fontWeight: "600" },
  tabTextActive: { color: "#ffffff" },
  markAllText: { color: "#818cf8", fontSize: 12, fontWeight: "700" },
  card: { backgroundColor: "#101018", borderRadius: 16, borderWidth: 1, borderColor: "#232336", padding: 15 },
  cardUnread: { borderColor: "#6366f1", backgroundColor: "#141432" },
  notifTitle: { color: "#f8fafc", fontSize: 15, fontWeight: "700" },
  notifBody: { color: "#d4d4e2", fontSize: 13, marginTop: 4, lineHeight: 19 },
  notifMeta: { color: "#6c6c84", fontSize: 11, marginTop: 8 },
  actionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 },
  actionBtn: { borderWidth: 1, borderColor: "#32324c", backgroundColor: "#161622", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  actionText: { color: "#e4e4f0", fontSize: 11, fontWeight: "600" },
  snoozeText: { color: "#a5b4fc", fontSize: 11, fontWeight: "600" },
  dismissBtn: { borderWidth: 1, borderColor: "#7f1d1d", backgroundColor: "#2f0b0f", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  dismissText: { color: "#f87171", fontSize: 11, fontWeight: "600" },
  emptyBox: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 48 },
  emptyTitle: { color: "#f8fafc", fontSize: 17, fontWeight: "700" },
  emptySub: { color: "#6c6c84", fontSize: 13, marginTop: 4 },
});
