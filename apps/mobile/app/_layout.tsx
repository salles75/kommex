import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AuthProvider, useAuth } from "@/auth";
import { StateView } from "@/components/ui";
import { OnlineSync } from "@/offline/sync";
import { initializeDatabase } from "@/offline/database";
import { ServerStateProvider } from "@/query";
import { AppThemeProvider, useAppTheme } from "@/theme";

void SplashScreen.preventAutoHideAsync();

function Navigation() {
  const { status } = useAuth();
  const { colors, isDark } = useAppTheme();
  const [databaseReady, setDatabaseReady] = useState(false);
  const [databaseError, setDatabaseError] = useState(false);

  useEffect(() => {
    void initializeDatabase()
      .then(() => setDatabaseReady(true))
      .catch(() => setDatabaseError(true));
  }, []);

  useEffect(() => {
    if (status !== "restoring" && (databaseReady || databaseError)) {
      void SplashScreen.hideAsync();
    }
  }, [databaseError, databaseReady, status]);

  if (status === "restoring" || (!databaseReady && !databaseError)) {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  if (databaseError) {
    return (
      <View style={{ flex: 1, padding: 24, justifyContent: "center", backgroundColor: colors.background }}>
        <StateView
          state="error"
          message="Não foi possível preparar o armazenamento seguro do aplicativo. Reinicie o app."
        />
      </View>
    );
  }

  return (
    <>
      <StatusBar style={isDark ? "light" : "dark"} />
      <OnlineSync />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          contentStyle: { backgroundColor: colors.background },
          headerBackButtonDisplayMode: "minimal",
        }}
      >
        <Stack.Protected guard={status === "unauthenticated"}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={status === "authenticated"}>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="customer/new" options={{ title: "Novo cliente", presentation: "modal" }} />
          <Stack.Screen name="sale/new" options={{ title: "Nova venda", presentation: "modal" }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppThemeProvider>
        <ServerStateProvider>
          <AuthProvider>
            <Navigation />
          </AuthProvider>
        </ServerStateProvider>
      </AppThemeProvider>
    </SafeAreaProvider>
  );
}
