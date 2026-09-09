import type { PropsWithChildren, ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAppTheme } from "@/theme";

export function Screen({
  children,
  refreshing = false,
  onRefresh,
  scroll = true,
}: PropsWithChildren<{
  refreshing?: boolean;
  onRefresh?: (() => void) | undefined;
  scroll?: boolean;
}>) {
  const { colors } = useAppTheme();
  const content = <View style={styles.content}>{children}</View>;

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={["top"]}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={colors.primary}
              />
            ) : undefined
          }
        >
          {content}
        </ScrollView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}

export function FormScreen({ children }: PropsWithChildren) {
  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {children}
      </KeyboardAvoidingView>
    </Screen>
  );
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string | undefined;
  action?: ReactNode;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>{subtitle}</Text>
        ) : null}
      </View>
      {action}
    </View>
  );
}

export function Button({
  title,
  onPress,
  disabled = false,
  loading = false,
  variant = "primary",
  accessibilityLabel,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: "primary" | "secondary" | "danger";
  accessibilityLabel?: string;
}) {
  const { colors } = useAppTheme();
  const backgroundColor =
    variant === "primary" ? colors.primary : variant === "danger" ? colors.danger : colors.surface;
  const foregroundColor =
    variant === "secondary" ? colors.text : variant === "primary" ? colors.onPrimary : "#FFFFFF";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor,
          borderColor: variant === "secondary" ? colors.border : backgroundColor,
          opacity: disabled || loading ? 0.55 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {loading ? <ActivityIndicator color={foregroundColor} /> : null}
      <Text style={[styles.buttonText, { color: foregroundColor }]}>{title}</Text>
    </Pressable>
  );
}

export function TextField({
  label,
  error,
  ...inputProps
}: TextInputProps & { label: string; error?: string | undefined }) {
  const { colors } = useAppTheme();
  const errorId = `${label.replace(/\s/g, "-").toLowerCase()}-error`;
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error}
        placeholderTextColor={colors.textMuted}
        {...inputProps}
        style={[
          styles.input,
          {
            backgroundColor: colors.surface,
            borderColor: error ? colors.danger : colors.border,
            color: colors.text,
          },
          inputProps.multiline ? styles.multiline : null,
          inputProps.style,
        ]}
      />
      {error ? (
        <Text nativeID={errorId} style={[styles.errorText, { color: colors.danger }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function StateView({
  state,
  message,
  onRetry,
}: {
  state: "loading" | "error" | "empty";
  message?: string;
  onRetry?: () => void;
}) {
  const { colors } = useAppTheme();
  const defaults = {
    loading: "Carregando…",
    error: "Não foi possível carregar os dados.",
    empty: "Nenhum registro encontrado.",
  };
  return (
    <View style={[styles.state, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {state === "loading" ? <ActivityIndicator color={colors.primary} size="large" /> : null}
      <Text
        accessibilityRole={state === "error" ? "alert" : "text"}
        style={[styles.stateText, { color: colors.textMuted }]}
      >
        {message ?? defaults[state]}
      </Text>
      {state === "error" && onRetry ? (
        <Button title="Tentar novamente" onPress={onRetry} variant="secondary" />
      ) : null}
    </View>
  );
}

export function DataCard({
  title,
  subtitle,
  detail,
  badge,
}: {
  title: string;
  subtitle?: string | undefined;
  detail?: string | undefined;
  badge?: string | undefined;
}) {
  const { colors } = useAppTheme();
  return (
    <View
      accessible
      accessibilityLabel={[title, subtitle, detail, badge].filter(Boolean).join(", ")}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.cardTop}>
        <Text style={[styles.cardTitle, { color: colors.text }]}>{title}</Text>
        {badge ? (
          <Text style={[styles.badge, { color: colors.primary, backgroundColor: colors.surfaceMuted }]}>
            {badge}
          </Text>
        ) : null}
      </View>
      {subtitle ? <Text style={[styles.subtitle, { color: colors.textMuted }]}>{subtitle}</Text> : null}
      {detail ? <Text style={[styles.cardDetail, { color: colors.text }]}>{detail}</Text> : null}
    </View>
  );
}

export function Section({
  title,
  children,
}: PropsWithChildren<{ title: string }>) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  scrollContent: { flexGrow: 1, alignItems: "center" },
  content: { width: "100%", maxWidth: 960, padding: 16, gap: 16 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  headerText: { flex: 1, gap: 4 },
  title: { fontSize: 28, fontWeight: "800", letterSpacing: -0.5 },
  subtitle: { fontSize: 15, lineHeight: 21 },
  button: {
    minHeight: 48,
    minWidth: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  buttonText: { fontSize: 16, fontWeight: "700" },
  field: { gap: 7 },
  label: { fontSize: 15, fontWeight: "700" },
  input: { minHeight: 50, borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 14, fontSize: 16 },
  multiline: { minHeight: 96, paddingTop: 14, textAlignVertical: "top" },
  errorText: { fontSize: 13 },
  state: { minHeight: 180, borderWidth: 1, borderRadius: 16, padding: 24, gap: 16, alignItems: "center", justifyContent: "center" },
  stateText: { fontSize: 16, lineHeight: 23, textAlign: "center" },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 7 },
  cardTop: { flexDirection: "row", gap: 12, alignItems: "flex-start", justifyContent: "space-between" },
  cardTitle: { flex: 1, fontSize: 17, fontWeight: "700" },
  cardDetail: { fontSize: 16, fontWeight: "600" },
  badge: { overflow: "hidden", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, fontSize: 12, fontWeight: "700" },
  section: { gap: 12 },
  sectionTitle: { fontSize: 20, fontWeight: "800" },
});
