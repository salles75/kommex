import { loginRequestSchema } from "@kommex/contracts";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { getErrorMessage } from "@/api/client";
import { useAuth } from "@/auth";
import { Button, FormScreen, TextField } from "@/components/ui";
import { useAppTheme } from "@/theme";

type FieldErrors = Partial<
  Record<"organizationSlug" | "email" | "password", string | undefined>
>;

export default function LoginScreen() {
  const { login } = useAuth();
  const { colors } = useAppTheme();
  const [organizationSlug, setOrganizationSlug] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [requestError, setRequestError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setRequestError(null);
    const result = loginRequestSchema.safeParse({
      organizationSlug: organizationSlug.trim().toLowerCase(),
      email: email.trim().toLowerCase(),
      password,
    });
    if (!result.success) {
      const flattened = result.error.flatten().fieldErrors;
      setErrors({
        organizationSlug: flattened.organizationSlug?.[0],
        email: flattened.email?.[0],
        password: flattened.password?.[0],
      });
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await login(result.data);
    } catch (error) {
      setRequestError(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormScreen>
      <View style={styles.page}>
        <View style={styles.brand}>
          <View style={[styles.mark, { backgroundColor: colors.primary }]}>
            <Text style={[styles.markText, { color: colors.onPrimary }]}>K</Text>
          </View>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            Acesse o Kommex
          </Text>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>
            Vendas, clientes e operação assistida de PDV.
          </Text>
        </View>

        <View style={[styles.form, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <TextField
            label="Organização"
            placeholder="identificador-da-organizacao"
            value={organizationSlug}
            onChangeText={setOrganizationSlug}
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="organizationName"
            error={errors.organizationSlug}
          />
          <TextField
            label="E-mail"
            placeholder="voce@empresa.com.br"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="username"
            error={errors.email}
          />
          <TextField
            label="Senha"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            textContentType="password"
            autoCapitalize="none"
            error={errors.password}
          />
          {requestError ? (
            <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>
              {requestError}
            </Text>
          ) : null}
          <Button title="Entrar" onPress={() => void submit()} loading={submitting} />
        </View>
      </View>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, minHeight: 640, justifyContent: "center", alignSelf: "center", width: "100%", maxWidth: 520, gap: 28 },
  brand: { alignItems: "center", gap: 9 },
  mark: { width: 64, height: 64, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  markText: { fontSize: 34, fontWeight: "900" },
  title: { fontSize: 28, fontWeight: "800", textAlign: "center" },
  subtitle: { fontSize: 16, lineHeight: 23, textAlign: "center" },
  form: { borderWidth: 1, borderRadius: 20, padding: 20, gap: 18 },
  error: { fontSize: 14, lineHeight: 20 },
});
