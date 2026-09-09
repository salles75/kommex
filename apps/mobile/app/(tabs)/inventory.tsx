import { useQuery } from "@tanstack/react-query";
import { Text } from "react-native";

import { getErrorMessage } from "@/api/client";
import { resources } from "@/api/resources";
import { useAuth } from "@/auth";
import { DataCard, PageHeader, Screen, StateView } from "@/components/ui";
import { useAppTheme } from "@/theme";

export default function InventoryScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const organizationId = session?.user.organizationId ?? "";
  const query = useQuery({
    queryKey: ["inventory", organizationId],
    queryFn: () => resources.inventory(organizationId),
    enabled: Boolean(organizationId),
  });

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <PageHeader title="Estoque" subtitle="Saldos confirmados pelo servidor" />
      {query.data?.source === "cache" ? (
        <Text accessibilityRole="alert" style={{ color: colors.warning }}>
          Saldo offline para consulta. Movimentações exigem confirmação do servidor.
        </Text>
      ) : null}
      {query.isPending ? <StateView state="loading" /> : null}
      {query.isError ? (
        <StateView state="error" message={getErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : null}
      {query.data?.items.length === 0 ? <StateView state="empty" message="Nenhuma posição de estoque." /> : null}
      {query.data?.items.map((item) => (
        <DataCard
          key={item.id}
          title={item.productName}
          subtitle={`${item.productSku} · ${item.warehouseName}`}
          detail={`${item.quantity.toLocaleString("pt-BR")} unidades`}
        />
      ))}
    </Screen>
  );
}
