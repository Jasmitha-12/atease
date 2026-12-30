import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Link } from "expo-router";

import { ApiError } from "../../src/api/client";
import { useAuth } from "../../src/auth/AuthContext";

export default function LoginScreen() {
  const { login, sessionExpired, clearSessionNotice, appEnv } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin() {
    setError(null);
    clearSessionNotice();
    if (!email.trim() || !password) {
      setError("Please enter both your email and password.");
      return;
    }
    setSubmitting(true);
    try {
      await login({ email: email.trim().toLowerCase(), password });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to sign in right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.brand}>LifeOS</Text>
          <Text style={styles.subtitle}>Sign in to your personal operating system</Text>

          <View style={styles.envBadge}>
            <Text style={styles.envText}>Environment: {appEnv.toUpperCase()}</Text>
          </View>

          {sessionExpired && (
            <View style={styles.warnBox}>
              <Text style={styles.warnText}>Your session expired. Please sign in again.</Text>
            </View>
          )}

          {error && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <Text style={styles.label}>Email</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor="#71717a"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />

          <Text style={styles.label}>Password</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Enter password"
            placeholderTextColor="#71717a"
            secureTextEntry
            autoCapitalize="none"
          />

          <Pressable
            style={[styles.button, submitting && styles.buttonDisabled]}
            onPress={() => void handleLogin()}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.buttonText}>Sign in</Text>
            )}
          </Pressable>

          <View style={styles.footer}>
            <Text style={styles.footerText}>New to LifeOS? </Text>
            <Link href="/(auth)/register" style={styles.link}>
              Create account
            </Link>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#07070c" },
  scroll: { flexGrow: 1, justifyContent: "center", padding: 22 },
  card: {
    backgroundColor: "#101018",
    borderRadius: 24,
    padding: 26,
    borderWidth: 1,
    borderColor: "#232336",
  },
  brand: { fontSize: 32, fontWeight: "800", color: "#f8fafc", letterSpacing: -0.6 },
  subtitle: { fontSize: 14, color: "#a1a1b5", marginTop: 6, marginBottom: 18, lineHeight: 20 },
  envBadge: {
    alignSelf: "flex-start",
    backgroundColor: "#1d1b46",
    borderColor: "#3f3b96",
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 18,
  },
  envText: { color: "#a5b4fc", fontSize: 11, fontWeight: "700", letterSpacing: 0.5 },
  label: { color: "#d4d4e2", fontSize: 12, fontWeight: "600", marginBottom: 6, marginTop: 14, letterSpacing: 0.3 },
  input: {
    backgroundColor: "#07070c",
    borderWidth: 1,
    borderColor: "#32324c",
    borderRadius: 12,
    color: "#f8fafc",
    paddingHorizontal: 15,
    paddingVertical: 13,
    fontSize: 15,
  },
  button: {
    marginTop: 24,
    backgroundColor: "#6366f1",
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: "center",
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: "#ffffff", fontSize: 15, fontWeight: "700", letterSpacing: 0.2 },
  errorBox: {
    backgroundColor: "#2f0b0f",
    borderColor: "#7f1d1d",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  errorText: { color: "#f87171", fontSize: 13 },
  warnBox: {
    backgroundColor: "#2d1d06",
    borderColor: "#6b430b",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  warnText: { color: "#fbbf24", fontSize: 13 },
  footer: { flexDirection: "row", justifyContent: "center", marginTop: 22 },
  footerText: { color: "#a1a1b5", fontSize: 13 },
  link: { color: "#818cf8", fontSize: 13, fontWeight: "700" },
});
