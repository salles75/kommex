import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Text } from "react-native";

import { getErrorMessage } from "@/api/client";
import { resources } from "@/api/resources";
import { useAuth } from "@/auth";
import { Button, DataCard, PageHeader, Screen, StateView } from "@/components/ui";
import { formatCurrency, formatDateTime } from "@/format";
import { useAppTheme } from "@/theme";

export default function SalesScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const organizationId = session?.user.organizationId ?? "";
  const query = useQuery({
    queryKey: ["sales", organizationId],
    queryFn: () => resources.sales(organizationId),
    enabled: Boolean(organizationId),
  });
  const customers = useQuery({
    queryKey: ["customers", organizationId],
    queryFn: () => resources.customers(organizationId),
    enabled: Boolean(organizationId),
  });
  const customerNames = new Map(
    customers.data?.items.map((customer) => [customer.id, customer.name]) ?? [],
  );

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <PageHeader
        title="Vendas"
        subtitle="Pedidos e operação assistida"
        action={<Button title="Nova" onPress={() => router.push("/sale/new")} />}
      />
      {query.data?.source === "cache" ? (
        <Text accessibilityRole="alert" style={{ color: colors.warning }}>
          Histórico offline. Vendas pendentes não são consideradas confirmadas.
        </Text>
      ) : null}
      {query.isPending ? <StateView state="loading" /> : null}
      {query.isError ? (
        <StateView state="error" message={getErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : null}
      {query.data?.items.length === 0 ? <StateView state="empty" message="Nenhuma venda encontrada." /> : null}
      {query.data?.items.map((sale) => {
        const customerName = sale.customerId
          ? customerNames.get(sale.customerId) ?? "Cliente vinculado"
          : "Consumidor não identificado";
        return (
          <DataCard
            key={sale.id}
            title={customerName}
            subtitle={formatDateTime(sale.createdAt)}
            detail={formatCurrency(sale.total)}
            badge={sale.status}
          />
        );
      })}
    </Screen>
  );
}
