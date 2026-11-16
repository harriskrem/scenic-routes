import { onMounted, ref } from 'vue';

export type Theme = 'street-atlas' | 'city-stickers';
export const DEFAULT_THEME: Theme = 'city-stickers';
export const themeRouteColors: Record<Theme, string> = {
  'street-atlas': '#d93b20',
  'city-stickers': '#ed168d',
};
const isTheme = (value: unknown): value is Theme =>
  value === 'street-atlas' || value === 'city-stickers';

export function useTheme() {
  // Keep the server and initial client render identical; restore after hydration.
  const theme = ref<Theme>(DEFAULT_THEME);
  function apply(value: Theme) {
    theme.value = value;
    document.documentElement.dataset.theme = value;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', value === 'city-stickers' ? '#fbe7f0' : '#f3f4f4');
  }
  function setTheme(value: string) {
    if (!isTheme(value)) return;
    apply(value);
    try {
      localStorage.setItem('scenic-theme', value);
    } catch {
      // The current session still works when browser storage is unavailable.
    }
  }
  onMounted(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem('scenic-theme');
    } catch {
      // Default to City Stickers when browser storage is unavailable.
    }
    apply(isTheme(saved) ? saved : DEFAULT_THEME);
  });
  return { theme, setTheme };
}
