// Cores que não vêm do CSS (spec 2026-12-03-cores-design.md).

export type ThemeMode = "light" | "dark"

// Barra do navegador no celular: segue o botão de tema do app, não o do celular.
export const THEME_BAR_COLORS: Record<ThemeMode, string> = {
  light: "#12799f",
  dark: "#000000",
}

export function themeBarColor(theme: ThemeMode): string {
  return THEME_BAR_COLORS[theme]
}

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((index) => {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

// Contraste entre duas cores #rrggbb (fórmula do WCAG): 1 a 21.
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}
