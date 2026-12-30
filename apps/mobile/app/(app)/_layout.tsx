import React from "react";
import { Text } from "react-native";
import { Tabs } from "expo-router";

import { colors } from "../../src/theme/tokens";

function TabGlyph({ glyph, focused }: { glyph: string; focused: boolean }) {
  return (
    <Text
      style={{
        fontSize: 17,
        color: focused ? colors.primaryBright : colors.textMuted,
        fontWeight: focused ? "700" : "400",
      }}
    >
      {glyph}
    </Text>
  );
}

export default function AppTabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: {
          backgroundColor: colors.bg,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        },
        headerTintColor: colors.textPrimary,
        headerTitleStyle: { fontWeight: "700", fontSize: 17, letterSpacing: 0.2 },
        headerShadowVisible: false,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 62,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarActiveTintColor: colors.primaryBright,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: "LifeOS",
          tabBarLabel: "Home",
          tabBarIcon: ({ focused }) => <TabGlyph glyph="✦" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="voice"
        options={{
          title: "Voice Assistant",
          tabBarLabel: "Voice",
          tabBarIcon: ({ focused }) => <TabGlyph glyph="◉" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="tasks"
        options={{
          title: "Tasks",
          tabBarLabel: "Tasks",
          tabBarIcon: ({ focused }) => <TabGlyph glyph="☑" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: "Calendar",
          tabBarLabel: "Calendar",
          tabBarIcon: ({ focused }) => <TabGlyph glyph="◫" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          title: "Alerts & Briefing",
          tabBarLabel: "Alerts",
          tabBarIcon: ({ focused }) => <TabGlyph glyph="◔" focused={focused} />,
        }}
      />
    </Tabs>
  );
}
