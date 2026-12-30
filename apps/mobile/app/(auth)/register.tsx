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

export default function RegisterScreen() {
  const { register } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRegister() {
    setError(null);
    if (!fullName.trim() || !email.trim() || password.length < 8) {
      setError("Enter your name, a valid email, and a password of at least 8 characters.");
      return;
    }
    setSubmitting(true);
    try {
      await register({
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        password,
        timezone: timezone.trim() || "Asia/Kolkata",
      });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to create your account right now."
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
          <Text style={styles.brand}>Create LifeOS Account</Text>
          <Text style={styles.subtitle}>Connect securely to your existing LifeOS backend</Text>

          {error && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <Text style={styles.label}>Full name</Text>
          <TextInput
            style={styles.input}
            value={fullName}
            onChangeText={setFullName}
            placeholder="Your name"
            placeholderTextColor="#71717a"
          />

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

          <Text style={styles.label}>Password (min 8 characters)</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Choose a strong password"
            placeholderTextColor="#71717a"
            secureTextEntry
            autoCapitalize="none"
          />

          <Text style={styles.label}>Timezone</Text>
          <TextInput
            style={styles.input}
            value={timezone}
            onChangeText={setTimezone}
            placeholder="Asia/Kolkata"
            placeholderTextColor="#71717a"
            autoCapitalize="none"
          />

          <Pressable
            style={[styles.button, submitting && styles.buttonDisabled]}
            onPress={() => void handleRegister()}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.buttonText}>Create account</Text>
            )}
          </Pressable>

          <View style={styles.footer}>
            <Text style={styles.footerText}>Already have an account? </Text>
            <Link href="/(auth)/login" style={styles.link}>
              Sign in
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
  brand: { fontSize: 26, fontWeight: "800", color: "#f8fafc", letterSpacing: -0.4 },
  subtitle: { fontSize: 13, color: "#a1a1b5", marginTop: 6, marginBottom: 16, lineHeight: 19 },
  label: { color: "#d4d4e2", fontSize: 12, fontWeight: "600", marginBottom: 6, marginTop: 13, letterSpacing: 0.3 },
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
  footer: { flexDirection: "row", justifyContent: "center", marginTop: 22 },
  footerText: { color: "#a1a1b5", fontSize: 13 },
  link: { color: "#818cf8", fontSize: 13, fontWeight: "700" },
});
