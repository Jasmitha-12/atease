import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { ApiError } from "../../src/api/client";
import { useAuth } from "../../src/auth/AuthContext";
import type { PriorityType, TaskFilter, TaskItem } from "../../src/types/lifeos";
import { filterTasks, formatShortDateTime } from "../../src/utils/taskFilters";

const FILTERS: Array<{ key: TaskFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "today", label: "Today" },
  { key: "upcoming", label: "Upcoming" },
  { key: "overdue", label: "Overdue" },
  { key: "completed", label: "Completed" },
];

const PRIORITIES: PriorityType[] = ["low", "medium", "high", "urgent"];

export default function TasksScreen() {
  const { api, user } = useAuth();
  const timeZone = user?.timezone || "Asia/Kolkata";

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);

  // Create / Edit modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("general");
  const [priority, setPriority] = useState<PriorityType>("medium");
  const [dueDateInput, setDueDateInput] = useState("");
  const [saving, setSaving] = useState(false);

  const loadTasks = useCallback(
    async (isPullRefresh = false) => {
      if (isPullRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      setIsOffline(false);
      try {
        const data = await api.listTasks();
        setTasks(data);
      } catch (err) {
        if (err instanceof ApiError) {
          setIsOffline(err.isNetworkError);
          setError(err.message);
        } else {
          setError("Failed to load tasks.");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api]
  );

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const visibleTasks = useMemo(
    () => filterTasks(tasks, filter, new Date(), timeZone),
    [tasks, filter, timeZone]
  );

  function openCreateModal() {
    setEditingTask(null);
    setTitle("");
    setDescription("");
    setCategory("general");
    setPriority("medium");
    setDueDateInput("");
    setModalVisible(true);
  }

  function openEditModal(task: TaskItem) {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description || "");
    setCategory(task.category || "general");
    setPriority(task.priority);
    setDueDateInput(task.due_at ? task.due_at.slice(0, 16) : "");
    setModalVisible(true);
  }

  async function handleSaveTask() {
    const trimmed = title.trim();
    if (!trimmed) {
      Alert.alert("Title required", "Please enter a task title.");
      return;
    }

    let dueAt: string | null | undefined = undefined;
    const rawDue = dueDateInput.trim();
    if (rawDue) {
      const parsed = new Date(rawDue.length === 10 ? `${rawDue}T18:00:00` : rawDue);
      if (Number.isNaN(parsed.getTime())) {
        Alert.alert("Invalid date", "Use YYYY-MM-DD or an ISO date-time string.");
        return;
      }
      dueAt = parsed.toISOString();
    } else if (editingTask?.due_at) {
      dueAt = null;
    }

    setSaving(true);
    try {
      if (editingTask) {
        const updated = await api.updateTask(editingTask.id, {
          title: trimmed,
          description: description.trim() || null,
          category: category.trim() || "general",
          priority,
          due_at: dueAt ?? undefined,
          clear_due_at: dueAt === null,
        });
        setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      } else {
        const created = await api.createTask({
          title: trimmed,
          description: description.trim() || null,
          category: category.trim() || "general",
          priority,
          due_at: dueAt ?? null,
          timezone: timeZone,
        });
        setTasks((prev) => [created, ...prev]);
      }
      setModalVisible(false);
    } catch (err) {
      Alert.alert("Save failed", err instanceof ApiError ? err.message : "Could not save task.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleComplete(task: TaskItem) {
    const nextStatus = task.status === "done" ? "todo" : "done";
    try {
      const updated = await api.updateTask(task.id, { status: nextStatus });
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err) {
      Alert.alert("Update failed", err instanceof ApiError ? err.message : "Could not update task.");
    }
  }

  function confirmDelete(task: TaskItem) {
    Alert.alert("Delete task?", `Remove "${task.title}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await api.deleteTask(task.id);
              setTasks((prev) => prev.filter((t) => t.id !== task.id));
            } catch (err) {
              Alert.alert(
                "Delete failed",
                err instanceof ApiError ? err.message : "Could not delete task."
              );
            }
          })();
        },
      },
    ]);
  }

  function renderTask({ item }: { item: TaskItem }) {
    const done = item.status === "done";
    const isRecurring = Boolean(item.recurring_rule_id);
    const syncBadge =
      item.sync_status === "synced"
        ? { label: "GCal Synced", bg: "#064e3b", color: "#6ee7b7" }
        : item.sync_status === "sync_failed"
          ? { label: "Sync Failed", bg: "#450a0a", color: "#fca5a5" }
          : null;

    return (
      <View style={[styles.card, done && styles.cardDone]}>
        <View style={styles.cardHeader}>
          <Pressable
            onPress={() => void handleToggleComplete(item)}
            style={[styles.checkbox, done && styles.checkboxDone]}
            accessibilityLabel={done ? "Mark incomplete" : "Mark complete"}
          >
            {done && <Text style={styles.checkmark}>✓</Text>}
          </Pressable>
          <View style={styles.cardBody}>
            <Text style={[styles.taskTitle, done && styles.taskTitleDone]}>{item.title}</Text>
            {item.description ? <Text style={styles.taskDesc}>{item.description}</Text> : null}
            <View style={styles.badgeRow}>
              <Text style={styles.badgeNeutral}>{item.priority.toUpperCase()}</Text>
              <Text style={styles.badgeNeutral}>{formatShortDateTime(item.due_at, timeZone)}</Text>
              {isRecurring ? <Text style={styles.badgeRecurring}>Recurring</Text> : null}
              {syncBadge ? (
                <Text
                  style={[styles.badgeSync, { backgroundColor: syncBadge.bg, color: syncBadge.color }]}
                >
                  {syncBadge.label}
                </Text>
              ) : null}
            </View>
          </View>
        </View>
        <View style={styles.actionsRow}>
          <Pressable onPress={() => openEditModal(item)} style={styles.actionBtn}>
            <Text style={styles.actionText}>Edit</Text>
          </Pressable>
          <Pressable onPress={() => confirmDelete(item)} style={styles.deleteBtn}>
            <Text style={styles.deleteText}>Delete</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <Pressable onPress={openCreateModal} style={styles.addBtn}>
          <Text style={styles.addBtnText}>+ New</Text>
        </Pressable>
      </View>

      {isOffline && (
        <View style={styles.offlineBanner}>
          <Text style={styles.offlineText}>Offline — unable to reach LifeOS server.</Text>
        </View>
      )}

      {error && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void loadTasks()} style={styles.retryBtn}>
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
          data={visibleTasks}
          keyExtractor={(item) => item.id}
          renderItem={renderTask}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadTasks(true)}
              tintColor="#818cf8"
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>No tasks in {filter}</Text>
              <Text style={styles.emptySub}>Tap "+ New" to add one, or switch filters above.</Text>
            </View>
          }
        />
      )}

      <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={() => setModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{editingTask ? "Edit Task" : "New Task"}</Text>

            <Text style={styles.label}>Title</Text>
            <TextInput
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder="Complete project report"
              placeholderTextColor="#71717a"
            />

            <Text style={styles.label}>Description</Text>
            <TextInput
              style={styles.input}
              value={description}
              onChangeText={setDescription}
              placeholder="Optional notes"
              placeholderTextColor="#71717a"
            />

            <Text style={styles.label}>Category</Text>
            <TextInput
              style={styles.input}
              value={category}
              onChangeText={setCategory}
              placeholder="general"
              placeholderTextColor="#71717a"
            />

            <Text style={styles.label}>Priority</Text>
            <View style={styles.priorityRow}>
              {PRIORITIES.map((p) => (
                <Pressable
                  key={p}
                  onPress={() => setPriority(p)}
                  style={[styles.prioPill, priority === p && styles.prioPillActive]}
                >
                  <Text style={[styles.prioText, priority === p && styles.prioTextActive]}>{p}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.label}>Due date (YYYY-MM-DD, optional)</Text>
            <TextInput
              style={styles.input}
              value={dueDateInput}
              onChangeText={setDueDateInput}
              placeholder="2026-12-31"
              placeholderTextColor="#71717a"
            />

            <View style={styles.modalActions}>
              <Pressable onPress={() => setModalVisible(false)} style={styles.cancelBtn}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleSaveTask()}
                disabled={saving}
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
              >
                <Text style={styles.saveText}>{saving ? "Saving..." : "Save"}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#07070c" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#232336",
    backgroundColor: "#101018",
    gap: 8,
  },
  filterRow: { gap: 6, paddingRight: 8 },
  filterPill: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#32324c",
    backgroundColor: "#161622",
  },
  filterPillActive: { backgroundColor: "#6366f1", borderColor: "#6366f1" },
  filterText: { color: "#a1a1b5", fontSize: 12, fontWeight: "600" },
  filterTextActive: { color: "#ffffff" },
  addBtn: { backgroundColor: "#6366f1", paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999 },
  addBtnText: { color: "#ffffff", fontSize: 12, fontWeight: "700" },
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
  card: { backgroundColor: "#101018", borderRadius: 16, borderWidth: 1, borderColor: "#232336", padding: 15 },
  cardDone: { opacity: 0.6 },
  cardHeader: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: "#6366f1",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  checkboxDone: { backgroundColor: "#6366f1" },
  checkmark: { color: "#ffffff", fontSize: 13, fontWeight: "800" },
  cardBody: { flex: 1 },
  taskTitle: { color: "#f8fafc", fontSize: 15, fontWeight: "700" },
  taskTitleDone: { textDecorationLine: "line-through", color: "#a1a1b5" },
  taskDesc: { color: "#a1a1b5", fontSize: 13, marginTop: 4, lineHeight: 19 },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 9 },
  badgeNeutral: {
    color: "#d4d4e2",
    backgroundColor: "#1b1b29",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    fontSize: 10,
    fontWeight: "600",
  },
  badgeRecurring: {
    color: "#c4b5fd",
    backgroundColor: "#23124a",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    fontSize: 10,
    fontWeight: "700",
  },
  badgeSync: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, fontSize: 10, fontWeight: "700" },
  actionsRow: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 12 },
  actionBtn: { borderWidth: 1, borderColor: "#32324c", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 5 },
  actionText: { color: "#e4e4f0", fontSize: 12, fontWeight: "600" },
  deleteBtn: { borderWidth: 1, borderColor: "#7f1d1d", backgroundColor: "#2f0b0f", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 5 },
  deleteText: { color: "#f87171", fontSize: 12, fontWeight: "600" },
  emptyBox: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 64 },
  emptyTitle: { color: "#f8fafc", fontSize: 17, fontWeight: "700" },
  emptySub: { color: "#6c6c84", fontSize: 13, marginTop: 6 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", padding: 20 },
  modalCard: { backgroundColor: "#101018", borderRadius: 22, padding: 22, borderWidth: 1, borderColor: "#232336" },
  modalTitle: { color: "#f8fafc", fontSize: 20, fontWeight: "800", marginBottom: 8 },
  label: { color: "#d4d4e2", fontSize: 12, fontWeight: "600", marginTop: 12, marginBottom: 5 },
  input: {
    backgroundColor: "#07070c",
    borderWidth: 1,
    borderColor: "#32324c",
    borderRadius: 12,
    color: "#f8fafc",
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
  },
  priorityRow: { flexDirection: "row", gap: 6 },
  prioPill: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#32324c",
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: "center",
  },
  prioPillActive: { backgroundColor: "#6366f1", borderColor: "#6366f1" },
  prioText: { color: "#a1a1b5", fontSize: 12, textTransform: "capitalize" },
  prioTextActive: { color: "#ffffff", fontWeight: "700" },
  modalActions: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 20 },
  cancelBtn: { borderWidth: 1, borderColor: "#32324c", borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10 },
  cancelText: { color: "#d4d4e2", fontSize: 13, fontWeight: "600" },
  saveBtn: { backgroundColor: "#6366f1", borderRadius: 10, paddingHorizontal: 20, paddingVertical: 10 },
  saveText: { color: "#ffffff", fontSize: 13, fontWeight: "700" },
});
