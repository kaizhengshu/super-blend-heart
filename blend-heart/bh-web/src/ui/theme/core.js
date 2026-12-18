export const defaultTheme = "studio";
export const themes = [
  { id: defaultTheme, label: "智能工作台", description: "靛蓝 · 浅灰底" },
  { id: "rongrong", label: "融融", description: "青绿 · 暖纸白" },
  { id: "ai-classic", label: "经典 AI", description: "青紫渐变 · 冷白底" },
];

export function resolveTheme(value) {
  return themes.some(theme => theme.id === value) ? value : defaultTheme;
}
