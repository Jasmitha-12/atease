import React from "react";
import { Tabs } from "expo-router";

export default function AppTabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: "#18181b" },
        headerTintColor: "#f4f4f5",
        headerTitleStyle: { fontWeight: "600" },
        tabBarStyle: {
          backgroundColor: "#18181b",
          borderTopColor: "#27272a",
        },
        tabBarActiveTintColor: "#818cf8",
        tabBarInactiveTintColor: "#71717a",
      }}
    >
      <Tabs.Screen name="home" options={{ title: "Home", tabBarLabel: "Home" }} />
      <Tabs.Screen name="voice" options={{ title: "Voice Assistant", tabBarLabel: "Voice" }} />
      <Tabs.Screen name="tasks" options={{ title: "Tasks", tabBarLabel: "Tasks" }} />
      <Tabs.Screen name="calendar" options={{ title: "Calendar", tabBarLabel: "Calendar" }} />
      <Tabs.Screen name="alerts" options={{ title: "Alerts & Briefing", tabBarLabel: "Alerts" }} />
    </Tabs>
  );
}
