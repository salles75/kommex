import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { type ColorValue, useWindowDimensions } from "react-native";

import { useAppTheme } from "@/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

function createTabIcon(name: IconName) {
  function TabIcon({
    color,
    size,
  }: {
    focused: boolean;
    color: ColorValue;
    size: number;
  }) {
    return <Ionicons name={name} color={color} size={size} />;
  }
  TabIcon.displayName = `TabIcon(${name})`;
  return TabIcon;
}

export default function TabsLayout() {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const tablet = width >= 768;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          minHeight: tablet ? undefined : 66,
        },
        tabBarItemStyle: { minHeight: 48 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "700" },
        tabBarPosition: tablet ? "left" : "bottom",
        tabBarVariant: tablet ? "material" : "uikit",
      }}
    >
      <Tabs.Screen
        name="dashboard"
        options={{ title: "Início", tabBarIcon: createTabIcon("grid-outline") }}
      />
      <Tabs.Screen
        name="customers"
        options={{ title: "Clientes", tabBarIcon: createTabIcon("people-outline") }}
      />
      <Tabs.Screen
        name="products"
        options={{ title: "Produtos", tabBarIcon: createTabIcon("pricetags-outline") }}
      />
      <Tabs.Screen
        name="inventory"
        options={{ title: "Estoque", tabBarIcon: createTabIcon("cube-outline") }}
      />
      <Tabs.Screen
        name="sales"
        options={{ title: "Vendas", tabBarIcon: createTabIcon("cart-outline") }}
      />
    </Tabs>
  );
}
