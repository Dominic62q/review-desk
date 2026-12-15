import { ref, watch } from 'vue';

export type Theme = 'system' | 'light' | 'dark';
export const theme = ref<Theme>((localStorage.getItem('rd.theme') as Theme) || 'system');
const mq = window.matchMedia('(prefers-color-scheme: light)');

function apply() {
  const t = theme.value === 'system' ? (mq.matches ? 'light' : 'dark') : theme.value;
  document.documentElement.dataset.theme = t;
}
watch(theme, (t) => {
  localStorage.setItem('rd.theme', t);
  apply();
});
mq.addEventListener('change', apply);
apply();