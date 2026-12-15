import { onBeforeUnmount, ref } from 'vue';

// One shared clock for every running timer on screen (5 updates a second).
const now = ref(Date.now());
let users = 0;
let timer: ReturnType<typeof setInterval> | undefined;
export function useNow() {
  if (users++ === 0) timer = setInterval(() => (now.value = Date.now()), 200);
  onBeforeUnmount(() => {
    if (--users === 0) clearInterval(timer);
  });
  return now;
}

export const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function say(text: string) {
  toast.value = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.value = ''), 2200);
}