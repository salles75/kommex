import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Text } from "react-native";

import { getErrorMessage } from "@/api/client";
import { resources } from "@/api/resources";
import { useAuth } from "@/auth";
import { Button, DataCard, PageHeader, Screen, StateView } from "@/components/ui";
import { useAppTheme } from "@/theme";

export default function CustomersScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const organizationId = session?.user.organizationId ?? "";
  const query = useQuery({
    queryKey: ["customers", organizationId],
    queryFn: () => resources.customers(organizationId),
    enabled: Boolean(organizationId),
  });

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <PageHeader
        title="Clientes"
        subtitle="Relacionamentos e dados de contato"
        action={<Button title="Novo" onPress={() => router.push("/customer/new")} />}
      />
      {query.data?.source === "cache" ? (
        <Text accessibilityRole="alert" style={{ color: colors.warning }}>
          Exibindo a última versão disponível no dispositivo.
        </Text>
      ) : null}
      {query.isPending ? <StateView state="loading" /> : null}
      {query.isError ? (
        <StateView state="error" message={getErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : null}
      {query.data?.items.length === 0 ? <StateView state="empty" message="Nenhum cliente cadastrado." /> : null}
      {query.data?.items.map((customer) => (
        <DataCard
          key={customer.id}
          title={customer.name}
          subtitle={customer.email ?? customer.phone ?? "Sem contato informado"}
          detail={customer.document ?? undefined}
        />
      ))}
    </Screen>
  );
}
