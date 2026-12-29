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
  container: { flex: 1, backgroundColor: "#09090b" },
  header: {
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#27272a",
    backgroundColor: "#18181b",
    gap: 8,
  },
  navRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  navBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#3f3f46",
    alignItems: "center",
    justifyContent: "center",
  },
  navBtnText: { color: "#f4f4f5", fontSize: 18, fontWeight: "600" },
  monthTitle: { flex: 1, color: "#ffffff", fontSize: 16, fontWeight: "700", textAlign: "center" },
  todayBtn: {
    borderWidth: 1,
    borderColor: "#6366f1",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  todayText: { color: "#a5b4fc", fontSize: 12, fontWeight: "600" },
  modeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  modePill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#3f3f46",
  },
  modePillActive: { backgroundColor: "#6366f1", borderColor: "#6366f1" },
  modeText: { color: "#a1a1aa", fontSize: 12 },
  modeTextActive: { color: "#ffffff", fontWeight: "600" },
  syncBtn: {
    marginLeft: "auto",
    backgroundColor: "#27272a",
    borderWidth: 1,
    borderColor: "#3f3f46",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  syncText: { color: "#e4e4e7", fontSize: 12, fontWeight: "600" },
  syncStatus: { color: "#71717a", fontSize: 11 },
  offlineBanner: { backgroundColor: "#451a03", padding: 10 },
  offlineText: { color: "#fcd34d", fontSize: 12, textAlign: "center" },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#450a0a",
    padding: 10,
    gap: 10,
  },
  errorText: { color: "#fca5a5", fontSize: 12, flex: 1 },
  retryBtn: { borderWidth: 1, borderColor: "#fca5a5", borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 },
  retryText: { color: "#fca5a5", fontSize: 12 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center" },
  scrollContent: { padding: 14, gap: 14, flexGrow: 1 },
  monthGridCard: {
    backgroundColor: "#18181b",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#27272a",
    padding: 10,
  },
  weekRow: { flexDirection: "row", marginBottom: 6 },
  weekdayLabel: { flex: 1, textAlign: "center", color: "#71717a", fontSize: 11, fontWeight: "600" },
  daysGrid: { flexDirection: "row", flexWrap: "wrap" },
  dayCell: {
    width: "14.285%",
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  dayCellSelected: { backgroundColor: "#6366f1" },
  dayCellToday: { borderWidth: 1, borderColor: "#818cf8" },
  dayText: { color: "#f4f4f5", fontSize: 13 },
  dayTextMuted: { color: "#52525b" },
  dayTextSelected: { color: "#ffffff", fontWeight: "700" },
  dotRow: { flexDirection: "row", gap: 3, marginTop: 2, height: 5 },
  eventDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#818cf8" },
  taskDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#f59e0b" },
  section: { gap: 8 },
  agendaGroup: { gap: 8, marginBottom: 10 },
  sectionHeader: { color: "#a5b4fc", fontSize: 12, fontWeight: "700", letterSpacing: 0.5 },
  itemCard: {
    backgroundColor: "#18181b",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#27272a",
    borderLeftWidth: 4,
    padding: 12,
    gap: 4,
  },
  eventBorder: { borderLeftColor: "#6366f1" },
  deadlineBorder: { borderLeftColor: "#f59e0b" },
  overdueBorder: { borderLeftColor: "#ef4444" },
  doneBorder: { borderLeftColor: "#10b981", opacity: 0.7 },
  itemBadgeRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  eventBadge: {
    alignSelf: "flex-start",
    color: "#c7d2fe",
    backgroundColor: "#312e81",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    fontSize: 10,
    fontWeight: "700",
  },
  deadlineBadge: {
    color: "#fde68a",
    backgroundColor: "#78350f",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    fontSize: 10,
    fontWeight: "700",
  },
  itemTime: { color: "#a1a1aa", fontSize: 11 },
  itemTitle: { color: "#f4f4f5", fontSize: 14, fontWeight: "600" },
  doneTitle: { textDecorationLine: "line-through", color: "#a1a1aa" },
  itemMeta: { color: "#71717a", fontSize: 12 },
  emptyBox: { alignItems: "center", paddingTop: 50, gap: 6 },
  emptyTitle: { color: "#f4f4f5", fontSize: 16, fontWeight: "600" },
  emptyText: { color: "#71717a", fontSize: 13, textAlign: "center" },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", padding: 20 },
  modalCard: { backgroundColor: "#18181b", borderRadius: 16, padding: 20, borderWidth: 1, borderColor: "#27272a", gap: 10 },
  modalTitle: { color: "#ffffff", fontSize: 18, fontWeight: "700" },
  detailList: { gap: 6 },
  detailRow: { color: "#a1a1aa", fontSize: 13 },
  detailVal: { color: "#f4f4f5", fontWeight: "500" },
  detailDesc: { color: "#d4d4d8", fontSize: 13, marginTop: 6, lineHeight: 19 },
  detailMeta: { color: "#71717a", fontSize: 11, marginTop: 6 },
  closeBtn: { marginTop: 8, backgroundColor: "#27272a", borderRadius: 8, paddingVertical: 11, alignItems: "center" },
  closeText: { color: "#f4f4f5", fontSize: 14, fontWeight: "600" },
});
