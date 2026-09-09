import { useQuery } from "@tanstack/react-query";
import { Text } from "react-native";

import { getErrorMessage } from "@/api/client";
import { resources } from "@/api/resources";
import { useAuth } from "@/auth";
import { DataCard, PageHeader, Screen, StateView } from "@/components/ui";
import { formatCurrency } from "@/format";
import { useAppTheme } from "@/theme";

export default function ProductsScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const organizationId = session?.user.organizationId ?? "";
  const query = useQuery({
    queryKey: ["products", organizationId],
    queryFn: () => resources.products(organizationId),
    enabled: Boolean(organizationId),
  });

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <PageHeader title="Produtos" subtitle="Catálogo comercial" />
      {query.data?.source === "cache" ? (
        <Text accessibilityRole="alert" style={{ color: colors.warning }}>
          Catálogo offline: os preços podem estar desatualizados.
        </Text>
      ) : null}
      {query.isPending ? <StateView state="loading" /> : null}
      {query.isError ? (
        <StateView state="error" message={getErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : null}
      {query.data?.items.length === 0 ? <StateView state="empty" message="Nenhum produto disponível." /> : null}
      {query.data?.items.map((product) => (
        <DataCard
          key={product.id}
          title={product.name}
          subtitle={product.sku ? `Código ${product.sku}` : 'Catálogo comercial'}
          detail={formatCurrency(product.price)}
          badge={product.active === false ? "Inativo" : undefined}
        />
      ))}
    </Screen>
  );
}
