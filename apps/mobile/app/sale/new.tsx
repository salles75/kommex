import { createSalesOrderRequestSchema } from "@kommex/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { getErrorMessage } from "@/api/client";
import { resources, submitSale } from "@/api/resources";
import { useAuth } from "@/auth";
import { Button, FormScreen, Section, StateView, TextField } from "@/components/ui";
import { useAppTheme } from "@/theme";

const saleDraftSchema = createSalesOrderRequestSchema.omit({ idempotencyKey: true });

export default function NewSaleScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const queryClient = useQueryClient();
  const organizationId = session?.user.organizationId ?? "";
  const [warehouseId, setWarehouseId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const customers = useQuery({
    queryKey: ["customers", organizationId],
    queryFn: () => resources.customers(organizationId),
    enabled: Boolean(organizationId),
  });
  const products = useQuery({
    queryKey: ["products", organizationId],
    queryFn: () => resources.products(organizationId),
    enabled: Boolean(organizationId),
  });
  const inventory = useQuery({
    queryKey: ["inventory", organizationId],
    queryFn: () => resources.inventory(organizationId),
    enabled: Boolean(organizationId),
  });
  const warehouses = useMemo(
    () =>
      Array.from(
        new Map(
          inventory.data?.items.map((item) => [
            item.warehouseId,
            { id: item.warehouseId, name: item.warehouseName },
          ]) ?? [],
        ).values(),
      ),
    [inventory.data],
  );

  const submit = async () => {
    if (!session) return;
    const parsed = saleDraftSchema.safeParse({
      warehouseId,
      ...(customerId ? { customerId } : {}),
      items: [{ productId, quantity: Number(quantity.replace(",", ".")) }],
    });
    if (!parsed.success) {
      setError("Selecione o local, o produto e informe uma quantidade válida.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await submitSale(session.user.organizationId, parsed.data);
      await queryClient.invalidateQueries({ queryKey: ["sales"] });
      await queryClient.invalidateQueries({ queryKey: ["pending-commands"] });
      Alert.alert(
        result === "queued" ? "Venda pendente" : "Venda no caixa",
        result === "queued"
          ? "A venda ainda não está no servidor. Ela entra como rascunho quando a conexão voltar e só confirma no caixa."
          : "A venda ficou aguardando recebimento. O caixa confirma e grava o pagamento.",
        [{ text: "OK", onPress: () => router.back() }],
      );
    } catch (submitError) {
      setError(getErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  if (customers.isPending || products.isPending || inventory.isPending) {
    return (
      <FormScreen>
        <StateView state="loading" message="Preparando os dados da venda…" />
      </FormScreen>
    );
  }
  if (products.isError || inventory.isError) {
    return (
      <FormScreen>
        <StateView
          state="error"
          message="Produtos e locais de estoque precisam estar disponíveis para iniciar uma venda."
          onRetry={() => {
            void Promise.all([products.refetch(), inventory.refetch()]);
          }}
        />
      </FormScreen>
    );
  }

  return (
    <FormScreen>
      <Text style={[styles.notice, { color: colors.warning, backgroundColor: colors.surfaceMuted }]}>
        Uma venda só altera o estoque depois da confirmação do servidor.
      </Text>

      <Section title="Local de estoque">
        {warehouses.length === 0 ? <StateView state="empty" message="Nenhum local disponível." /> : null}
        <View style={styles.options}>
          {warehouses.map((warehouse) => (
            <Option
              key={warehouse.id}
              label={warehouse.name}
              selected={warehouseId === warehouse.id}
              onPress={() => setWarehouseId(warehouse.id)}
            />
          ))}
        </View>
      </Section>

      <Section title="Cliente (opcional)">
        <View style={styles.options}>
          <Option label="Consumidor não identificado" selected={!customerId} onPress={() => setCustomerId("")} />
          {customers.data?.items.map((customer) => (
            <Option
              key={customer.id}
              label={customer.name}
              selected={customerId === customer.id}
              onPress={() => setCustomerId(customer.id)}
            />
          ))}
        </View>
      </Section>

      <Section title="Produto">
        {products.data?.items.length === 0 ? <StateView state="empty" message="Nenhum produto disponível." /> : null}
        <View style={styles.options}>
          {products.data?.items.map((product) => (
            <Option
              key={product.id}
              label={`${product.name} · ${product.sku}`}
              selected={productId === product.id}
              onPress={() => setProductId(product.id)}
            />
          ))}
        </View>
      </Section>

      <TextField
        label="Quantidade"
        value={quantity}
        onChangeText={setQuantity}
        keyboardType="decimal-pad"
      />
      {error ? (
        <Text accessibilityRole="alert" style={{ color: colors.danger }}>
          {error}
        </Text>
      ) : null}
      <Button title="Enviar venda" onPress={() => void submit()} loading={submitting} />
      <Button title="Cancelar" variant="secondary" onPress={() => router.back()} disabled={submitting} />
    </FormScreen>
  );
}

function Option({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor: selected ? colors.surfaceMuted : colors.surface,
          borderColor: selected ? colors.primary : colors.border,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <Text style={{ color: colors.text, fontWeight: selected ? "700" : "500" }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  notice: { borderRadius: 12, padding: 14, fontSize: 14, lineHeight: 20, fontWeight: "600" },
  options: { gap: 8 },
  option: { minHeight: 48, borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, justifyContent: "center" },
});
