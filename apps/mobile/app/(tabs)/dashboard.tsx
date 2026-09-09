import { useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Text, View } from "react-native";

import { getErrorMessage } from "@/api/client";
import { resources } from "@/api/resources";
import { useAuth } from "@/auth";
import { Button, PageHeader, Screen, Section, StateView } from "@/components/ui";
import { formatCurrency } from "@/format";
import { getCommandSummary } from "@/offline/database";
import { useAppTheme } from "@/theme";

export default function DashboardScreen() {
  const { session, logout } = useAuth();
  const { preference, setPreference } = useAppTheme();
  const queryClient = useQueryClient();
  const organizationId = session?.user.organizationId ?? "";
  const summary = useQuery({
    queryKey: ["dashboard", organizationId],
    queryFn: resources.dashboard,
    enabled: Boolean(organizationId),
  });
  const pending = useQuery({
    queryKey: ["pending-commands", organizationId],
    queryFn: () => getCommandSummary(organizationId),
    enabled: Boolean(organizationId),
  });

  const refresh = async () => {
    await Promise.all([summary.refetch(), pending.refetch()]);
  };

  return (
    <Screen refreshing={summary.isRefetching} onRefresh={() => void refresh()}>
      <PageHeader
        title={`Olá, ${session?.user.name ?? ""}`}
        subtitle={session?.user.organizationSlug}
        action={<Button title="Sair" variant="secondary" onPress={() => void logout()} />}
      />

      {summary.isPending ? <StateView state="loading" /> : null}
      {summary.isError ? (
        <StateView
          state="error"
          message={getErrorMessage(summary.error)}
          onRetry={() => void summary.refetch()}
        />
      ) : null}
      {summary.data ? (
        <View style={styles.grid}>
          <Metric label="Clientes" value={String(summary.data.customers)} />
          <Metric label="Produtos ativos" value={String(summary.data.activeProducts)} />
          <Metric label="Pedidos confirmados" value={String(summary.data.confirmedOrders)} />
          <Metric label="Receita confirmada" value={formatCurrency(summary.data.confirmedRevenue)} />
          <Metric label="Unidades em estoque" value={summary.data.stockQuantity.toLocaleString("pt-BR")} />
          <Metric label="Pendências offline" value={String(pending.data?.total ?? 0)} warning={(pending.data?.total ?? 0) > 0} />
          <Metric label="Conflitos para revisão" value={String(pending.data?.conflicts ?? 0)} warning={(pending.data?.conflicts ?? 0) > 0} />
        </View>
      ) : null}

      <Section title="Aparência">
        <View style={styles.actions}>
          {(["system", "light", "dark"] as const).map((value) => (
            <Button
              key={value}
              title={{ system: "Sistema", light: "Claro", dark: "Escuro" }[value]}
              variant={preference === value ? "primary" : "secondary"}
              onPress={() => setPreference(value)}
            />
          ))}
        </View>
      </Section>

      <Button
        title="Atualizar dados"
        variant="secondary"
        onPress={() => {
          void queryClient.invalidateQueries();
        }}
      />
    </Screen>
  );
}

function Metric({
  label,
  value,
  warning = false,
}: {
  label: string;
  value: string;
  warning?: boolean;
}) {
  const { colors } = useAppTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      style={[styles.metric, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Text style={[styles.metricLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.metricValue, { color: warning ? colors.warning : colors.text }]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  metric: { flexGrow: 1, flexBasis: 145, minHeight: 112, borderWidth: 1, borderRadius: 16, padding: 16, justifyContent: "space-between", gap: 8 },
  metricLabel: { fontSize: 14, fontWeight: "600" },
  metricValue: { fontSize: 25, fontWeight: "800" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
});
