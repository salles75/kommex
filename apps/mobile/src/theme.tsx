import {
  createContext,
  type PropsWithChildren,
  useContext,
  useMemo,
  useState,
} from "react";
import { useColorScheme } from "react-native";

export type ThemePreference = "system" | "light" | "dark";

const palettes = {
  light: {
    background: "#F4F7F6",
    surface: "#FFFFFF",
    surfaceMuted: "#E8EFED",
    text: "#16211F",
    textMuted: "#52615E",
    primary: "#0F766E",
    primaryPressed: "#0B5F59",
    onPrimary: "#FFFFFF",
    border: "#CBD8D5",
    success: "#18794E",
    warning: "#9A5D00",
    danger: "#B42318",
    info: "#1D4ED8",
  },
  dark: {
    background: "#0D1514",
    surface: "#172220",
    surfaceMuted: "#22302D",
    text: "#F1F7F5",
    textMuted: "#ACC0BB",
    primary: "#5EEAD4",
    primaryPressed: "#2DD4BF",
    onPrimary: "#092B28",
    border: "#354744",
    success: "#6CE9A6",
    warning: "#FEC84B",
    danger: "#FDA29B",
    info: "#84ADFF",
  },
} as const;

export type ThemeColors = {
  [Key in keyof (typeof palettes)["light"]]: string;
};

type ThemeContextValue = {
  colors: ThemeColors;
  isDark: boolean;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function AppThemeProvider({ children }: PropsWithChildren) {
  const systemScheme = useColorScheme();
  const [preference, setPreference] = useState<ThemePreference>("system");
  const isDark =
    preference === "system" ? systemScheme === "dark" : preference === "dark";

  const value = useMemo<ThemeContextValue>(
    () => ({
      colors: palettes[isDark ? "dark" : "light"],
      isDark,
      preference,
      setPreference,
    }),
    [isDark, preference],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useAppTheme deve ser usado dentro de AppThemeProvider");
  }
  return context;
}
