import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { ApiError } from "../../src/api/client";
import { useAuth } from "../../src/auth/AuthContext";
import type {
  CalendarEventItem,
  CalendarSyncLog,
  CalendarViewMode,
  TaskItem,
} from "../../src/types/lifeos";
import {
  buildMonthGrid,
  dedupeEvents,
  dedupeTasks,
  formatMonthTitle,
  formatTimeOnly,
  groupAgendaEntries,
  itemsForDate,
  monthDateRangeIso,
  type UnifiedCalendarEntry,
} from "../../src/utils/calendarUtils";
import { formatShortDateTime, localDateKey } from "../../src/utils/taskFilters";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const VIEW_MODES: Array<{ key: CalendarViewMode; label: string }> = [
  { key: "agenda", label: "Agenda" },
  { key: "day", label: "Day" },
  { key: "month", label: "Month" },
];

export default function CalendarScreen() {
  const { api, user } = useAuth();
  const timeZone = user?.timezone || "Asia/Kolkata";
  const todayKey = useMemo(() => localDateKey(new Date(), timeZone), [timeZone]);

  const initialYear = Number(todayKey.slice(0, 4));
  const initialMonth = Number(todayKey.slice(5, 7)) - 1;

  const [viewMode, setViewMode] = useState<CalendarViewMode>("agenda");
  const [year, setYear] = useState(initialYear);
  const [monthIndex, setMonthIndex] = useState(initialMonth);
  const [selectedDate, setSelectedDate] = useState(todayKey);

  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [deadlines, setDeadlines] = useState<TaskItem[]>([]);
  const [lastSync, setLastSync] = useState<CalendarSyncLog | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);

  const [selectedEvent, setSelectedEvent] = useState<CalendarEventItem | null>(null);

  const loadCalendar = useCallback(
    async (isPullRefresh = false) => {
      if (isPullRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      setIsOffline(false);
      try {
        const range = monthDateRangeIso(year, monthIndex);
        const data = await api.getCalendarEvents({ start: range.start, end: range.end });
        setEvents(dedupeEvents(data.events));
        setDeadlines(dedupeTasks(data.task_deadlines));
        setLastSync(data.last_sync);
      } catch (err) {
        if (err instanceof ApiError) {
          setIsOffline(err.isNetworkError);
          setError(err.message);
        } else {
          setError("Failed to load calendar.");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, year, monthIndex]
  );

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  async function handleManualSync() {
    setSyncing(true);
    setError(null);
    try {
      const log = await api.syncCalendar({ calendar_id: "primary" });
      setLastSync(log);
      await loadCalendar(true);
    } catch (err) {
      Alert.alert(
        "Sync failed",
        err instanceof ApiError ? err.message : "Could not sync Google Calendar."
      );
    } finally {
      setSyncing(false);
    }
  }

  function shiftMonth(delta: number) {
    const next = new Date(Date.UTC(year, monthIndex + delta, 1));
    setYear(next.getUTCFullYear());
    setMonthIndex(next.getUTCMonth());
  }

  function goToToday() {
    const nowKey = localDateKey(new Date(), timeZone);
    setYear(Number(nowKey.slice(0, 4)));
    setMonthIndex(Number(nowKey.slice(5, 7)) - 1);
    setSelectedDate(nowKey);
  }

  const monthCells = useMemo(() => buildMonthGrid(year, monthIndex), [year, monthIndex]);
  const agendaGroups = useMemo(
    () => groupAgendaEntries(events, deadlines, timeZone),
    [events, deadlines, timeZone]
  );
  const selectedDayEntries = useMemo(
    () => itemsForDate(events, deadlines, selectedDate, timeZone),
    [events, deadlines, selectedDate, timeZone]
  );

  const dotsByDate = useMemo(() => {
    const map = new Map<string, { hasEvent: boolean; hasTask: boolean }>();
    for (const ev of events) {
      const k = localDateKey(ev.start_at, timeZone);
      const cur = map.get(k) ?? { hasEvent: false, hasTask: false };
      cur.hasEvent = true;
      map.set(k, cur);
    }
    for (const t of deadlines) {
      if (!t.due_at) continue;
      const k = localDateKey(t.due_at, timeZone);
      const cur = map.get(k) ?? { hasEvent: false, hasTask: false };
      cur.hasTask = true;
      map.set(k, cur);
    }
    return map;
  }, [events, deadlines, timeZone]);

  function renderEntry(entry: UnifiedCalendarEntry) {
    if (entry.kind === "event") {
      const ev = entry.event;
      return (
        <Pressable
          key={entry.id}
          onPress={() => setSelectedEvent(ev)}
          style={[styles.itemCard, styles.eventBorder]}
        >
          <View style={styles.itemBadgeRow}>
            <Text style={styles.eventBadge}>EVENT</Text>
            <Text style={styles.itemTime}>
              {ev.is_all_day
                ? "All day"
                : `${formatTimeOnly(ev.start_at, timeZone)} – ${formatTimeOnly(ev.end_at, timeZone)}`}
            </Text>
          </View>
          <Text style={styles.itemTitle}>{ev.title}</Text>
          {ev.location ? <Text style={styles.itemMeta}>{ev.location}</Text> : null}
          {ev.calendar_name ? <Text style={styles.itemMeta}>{ev.calendar_name}</Text> : null}
        </Pressable>
      );
    }

    const task = entry.task;
    const isDone = task.status === "done";
    const isOverdue = !isDone && task.due_at !== null && new Date(task.due_at).getTime() < Date.now();
    const borderStyle = isDone
      ? styles.doneBorder
      : isOverdue
        ? styles.overdueBorder
        : styles.deadlineBorder;

    return (
      <View key={entry.id} style={[styles.itemCard, borderStyle]}>
        <View style={styles.itemBadgeRow}>
          <Text
            style={[
              styles.deadlineBadge,
              isDone && { backgroundColor: "#064e3b", color: "#6ee7b7" },
              isOverdue && { backgroundColor: "#450a0a", color: "#fca5a5" },
            ]}
          >
            {isDone ? "DONE TASK" : isOverdue ? "OVERDUE" : "DEADLINE"}
          </Text>
          <Text style={styles.itemTime}>
            {task.due_at ? formatTimeOnly(task.due_at, timeZone) : "No time"}
          </Text>
        </View>
        <Text style={[styles.itemTitle, isDone && styles.doneTitle]}>{task.title}</Text>
        <Text style={styles.itemMeta}>
          Task · {task.priority.toUpperCase()}
          {task.sync_status === "synced" ? " · GCal Linked" : ""}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Top month nav + view toggle */}
      <View style={styles.header}>
        <View style={styles.navRow}>
          <Pressable onPress={() => shiftMonth(-1)} style={styles.navBtn}>
            <Text style={styles.navBtnText}>‹</Text>
          </Pressable>
          <Text style={styles.monthTitle}>{formatMonthTitle(year, monthIndex)}</Text>
          <Pressable onPress={() => shiftMonth(1)} style={styles.navBtn}>
            <Text style={styles.navBtnText}>›</Text>
          </Pressable>
          <Pressable onPress={goToToday} style={styles.todayBtn}>
            <Text style={styles.todayText}>Today</Text>
          </Pressable>
        </View>

        <View style={styles.modeRow}>
          {VIEW_MODES.map((m) => (
            <Pressable
              key={m.key}
              onPress={() => setViewMode(m.key)}
              style={[styles.modePill, viewMode === m.key && styles.modePillActive]}
            >
              <Text style={[styles.modeText, viewMode === m.key && styles.modeTextActive]}>
                {m.label}
              </Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() => void handleManualSync()}
            disabled={syncing}
            style={[styles.syncBtn, syncing && { opacity: 0.6 }]}
          >
            <Text style={styles.syncText}>{syncing ? "Syncing..." : "Sync"}</Text>
          </Pressable>
        </View>

        <Text style={styles.syncStatus}>
          {lastSync
            ? `Last sync (${lastSync.sync_mode}): ${lastSync.status} · ${formatShortDateTime(
                lastSync.completed_at || lastSync.started_at,
                timeZone
              )} (${lastSync.events_fetched} events)`
            : `Not synced yet · TZ: ${timeZone}`}
        </Text>
      </View>

      {isOffline && (
        <View style={styles.offlineBanner}>
          <Text style={styles.offlineText}>Offline — unable to reach LifeOS server.</Text>
        </View>
      )}
      {error && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void loadCalendar()} style={styles.retryBtn}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      )}

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#818cf8" />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadCalendar(true)}
              tintColor="#818cf8"
            />
          }
        >
          {viewMode === "month" && (
            <View style={styles.monthGridCard}>
              <View style={styles.weekRow}>
                {WEEKDAYS.map((wd) => (
                  <Text key={wd} style={styles.weekdayLabel}>
                    {wd}
                  </Text>
                ))}
              </View>
              <View style={styles.daysGrid}>
                {monthCells.map((cell) => {
                  const isSelected = cell.dateKey === selectedDate;
                  const isToday = cell.dateKey === todayKey;
                  const dots = dotsByDate.get(cell.dateKey);
                  return (
                    <Pressable
                      key={cell.dateKey}
                      onPress={() => setSelectedDate(cell.dateKey)}
                      style={[
                        styles.dayCell,
                        isSelected && styles.dayCellSelected,
                        isToday && !isSelected && styles.dayCellToday,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          !cell.inCurrentMonth && styles.dayTextMuted,
                          isSelected && styles.dayTextSelected,
                        ]}
                      >
                        {cell.dayNumber}
                      </Text>
                      <View style={styles.dotRow}>
                        {dots?.hasEvent ? <View style={styles.eventDot} /> : null}
                        {dots?.hasTask ? <View style={styles.taskDot} /> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          {(viewMode === "day" || viewMode === "month") && (
            <View style={styles.section}>
              <Text style={styles.sectionHeader}>
                {selectedDate} {selectedDate === todayKey ? "(Today)" : ""}
              </Text>
              {selectedDayEntries.length === 0 ? (
                <Text style={styles.emptyText}>No events or task deadlines on {selectedDate}.</Text>
              ) : (
                selectedDayEntries.map(renderEntry)
              )}
            </View>
          )}

          {viewMode === "agenda" && (
            <View style={styles.section}>
              {agendaGroups.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyTitle}>No events or deadlines</Text>
                  <Text style={styles.emptyText}>
                    Tap Sync to pull Google Calendar events or add due dates to tasks.
                  </Text>
                </View>
              ) : (
                agendaGroups.map((group) => (
                  <View key={group.dateKey} style={styles.agendaGroup}>
                    <Text style={styles.sectionHeader}>
                      {group.dateKey} {group.dateKey === todayKey ? "(Today)" : ""}
                    </Text>
                    {group.entries.map(renderEntry)}
                  </View>
                ))
              )}
            </View>
          )}
        </ScrollView>
      )}

      {/* Event Detail Modal (read-only) */}
      <Modal
        visible={Boolean(selectedEvent)}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedEvent(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.eventBadge}>CALENDAR EVENT</Text>
            <Text style={styles.modalTitle}>{selectedEvent?.title}</Text>
            {selectedEvent && (
              <View style={styles.detailList}>
                <Text style={styles.detailRow}>
                  When:{" "}
                  <Text style={styles.detailVal}>
                    {selectedEvent.is_all_day
                      ? "All day"
                      : `${formatShortDateTime(selectedEvent.start_at, timeZone)} – ${formatTimeOnly(
                          selectedEvent.end_at,
                          timeZone
                        )}`}
                  </Text>
                </Text>
                <Text style={styles.detailRow}>
                  Timezone: <Text style={styles.detailVal}>{selectedEvent.timezone}</Text>
                </Text>
                <Text style={styles.detailRow}>
                  Calendar:{" "}
                  <Text style={styles.detailVal}>
                    {selectedEvent.calendar_name || selectedEvent.calendar_id}
                  </Text>
                </Text>
                <Text style={styles.detailRow}>
                  Status: <Text style={styles.detailVal}>{selectedEvent.status}</Text>
                </Text>
                {selectedEvent.location ? (
                  <Text style={styles.detailRow}>
                    Location: <Text style={styles.detailVal}>{selectedEvent.location}</Text>
                  </Text>
                ) : null}
                {selectedEvent.recurrence_rule ? (
                  <Text style={styles.detailRow}>
                    Recurrence: <Text style={styles.detailVal}>{selectedEvent.recurrence_rule}</Text>
                  </Text>
                ) : null}
                {selectedEvent.description ? (
                  <Text style={styles.detailDesc}>{selectedEvent.description}</Text>
                ) : null}
                {selectedEvent.last_synced_at ? (
                  <Text style={styles.detailMeta}>
                    Synced: {formatShortDateTime(selectedEvent.last_synced_at, timeZone)}
                  </Text>
                ) : null}
              </View>
            )}
            <Pressable onPress={() => setSelectedEvent(null)} style={styles.closeBtn}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#07070c" },
  header: {
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#232336",
    backgroundColor: "#101018",
    gap: 10,
  },
  navRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  navBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#32324c",
    backgroundColor: "#161622",
    alignItems: "center",
    justifyContent: "center",
  },
  navBtnText: { color: "#f8fafc", fontSize: 18, fontWeight: "700" },
  monthTitle: { flex: 1, color: "#f8fafc", fontSize: 17, fontWeight: "800", textAlign: "center" },
  todayBtn: {
    borderWidth: 1,
    borderColor: "#3f3b96",
    backgroundColor: "#1d1b46",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  todayText: { color: "#a5b4fc", fontSize: 12, fontWeight: "700" },
  modeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  modePill: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#32324c",
    backgroundColor: "#161622",
  },
  modePillActive: { backgroundColor: "#6366f1", borderColor: "#6366f1" },
  modeText: { color: "#a1a1b5", fontSize: 12, fontWeight: "600" },
  modeTextActive: { color: "#ffffff" },
  syncBtn: {
    marginLeft: "auto",
    backgroundColor: "#1b1b29",
    borderWidth: 1,
    borderColor: "#32324c",
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 6,
  },
  syncText: { color: "#e4e4f0", fontSize: 12, fontWeight: "700" },
  syncStatus: { color: "#6c6c84", fontSize: 11 },
  offlineBanner: { backgroundColor: "#2d1d06", padding: 10 },
  offlineText: { color: "#fbbf24", fontSize: 12, textAlign: "center", fontWeight: "600" },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#2f0b0f",
    padding: 12,
    gap: 10,
  },
  errorText: { color: "#f87171", fontSize: 12, flex: 1 },
  retryBtn: { borderWidth: 1, borderColor: "#f87171", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  retryText: { color: "#f87171", fontSize: 12, fontWeight: "700" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center" },
  scrollContent: { padding: 16, gap: 16, flexGrow: 1 },
  monthGridCard: {
    backgroundColor: "#101018",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#232336",
    padding: 12,
  },
  weekRow: { flexDirection: "row", marginBottom: 8 },
  weekdayLabel: { flex: 1, textAlign: "center", color: "#6c6c84", fontSize: 11, fontWeight: "700" },
  daysGrid: { flexDirection: "row", flexWrap: "wrap" },
  dayCell: {
    width: "14.285%",
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
  },
  dayCellSelected: { backgroundColor: "#6366f1" },
  dayCellToday: { borderWidth: 1, borderColor: "#818cf8" },
  dayText: { color: "#f8fafc", fontSize: 13, fontWeight: "500" },
  dayTextMuted: { color: "#44445e" },
  dayTextSelected: { color: "#ffffff", fontWeight: "800" },
  dotRow: { flexDirection: "row", gap: 3, marginTop: 3, height: 5 },
  eventDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#818cf8" },
  taskDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#fbbf24" },
  section: { gap: 10 },
  agendaGroup: { gap: 10, marginBottom: 12 },
  sectionHeader: { color: "#a5b4fc", fontSize: 12, fontWeight: "700", letterSpacing: 0.6 },
  itemCard: {
    backgroundColor: "#101018",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#232336",
    borderLeftWidth: 4,
    padding: 14,
    gap: 5,
  },
  eventBorder: { borderLeftColor: "#6366f1" },
  deadlineBorder: { borderLeftColor: "#fbbf24" },
  overdueBorder: { borderLeftColor: "#f87171" },
  doneBorder: { borderLeftColor: "#34d399", opacity: 0.7 },
  itemBadgeRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  eventBadge: {
    alignSelf: "flex-start",
    color: "#c7d2fe",
    backgroundColor: "#1d1b46",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    fontSize: 10,
    fontWeight: "700",
  },
  deadlineBadge: {
    color: "#fde68a",
    backgroundColor: "#2d1d06",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    fontSize: 10,
    fontWeight: "700",
  },
  itemTime: { color: "#a1a1b5", fontSize: 11, fontWeight: "500" },
  itemTitle: { color: "#f8fafc", fontSize: 15, fontWeight: "700" },
  doneTitle: { textDecorationLine: "line-through", color: "#a1a1b5" },
  itemMeta: { color: "#6c6c84", fontSize: 12 },
  emptyBox: { alignItems: "center", paddingTop: 56, gap: 6 },
  emptyTitle: { color: "#f8fafc", fontSize: 17, fontWeight: "700" },
  emptyText: { color: "#6c6c84", fontSize: 13, textAlign: "center" },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", padding: 20 },
  modalCard: { backgroundColor: "#101018", borderRadius: 22, padding: 22, borderWidth: 1, borderColor: "#232336", gap: 10 },
  modalTitle: { color: "#f8fafc", fontSize: 20, fontWeight: "800" },
  detailList: { gap: 7 },
  detailRow: { color: "#a1a1b5", fontSize: 13 },
  detailVal: { color: "#f8fafc", fontWeight: "600" },
  detailDesc: { color: "#d4d4e2", fontSize: 13, marginTop: 8, lineHeight: 20 },
  detailMeta: { color: "#6c6c84", fontSize: 11, marginTop: 6 },
  closeBtn: { marginTop: 10, backgroundColor: "#1b1b29", borderWidth: 1, borderColor: "#32324c", borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  closeText: { color: "#f8fafc", fontSize: 14, fontWeight: "700" },
});
