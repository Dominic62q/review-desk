<script setup lang="ts">
import { onMounted, ref } from 'vue';

// A drag handle that sets one CSS width variable on <html>. Drag, or use the arrow keys; double-click resets.
// side: which edge of the pane the handle sits on. 'right' grows the pane when dragged right, 'left' when dragged left.
const props = defineProps<{ name: string; min: number; max: number; initial: number; side?: 'left' | 'right'; label: string }>();
const KEY = 'rd.w.' + props.name;
const width = ref(props.initial);
const dragging = ref(false);
const root = document.documentElement;
const clamp = (w: number) => Math.round(Math.min(props.max, Math.max(props.min, w)));
function set(w: number, save = false) {
  width.value = clamp(w);
  root.style.setProperty('--w-' + props.name, width.value + 'px');
  if (save) localStorage.setItem(KEY, String(width.value));
}
onMounted(() => set(Number(localStorage.getItem(KEY)) || props.initial));

let startX = 0, startW = 0, frame = 0, nextW = 0;
function down(e: PointerEvent) {
  if (e.button !== 0) return;
  e.preventDefault();
  (e.target as HTMLElement).setPointerCapture(e.pointerId);
  startX = e.clientX;
  startW = width.value;
  dragging.value = true;
  root.classList.add('resizing');
}
function move(e: PointerEvent) {
  if (!dragging.value) return;
  const dx = e.clientX - startX;
  nextW = startW + (props.side === 'left' ? -dx : dx);
  if (!frame) frame = requestAnimationFrame(() => ((frame = 0), set(nextW)));
}
function up() {
  if (!dragging.value) return;
  dragging.value = false;
  root.classList.remove('resizing');
  if (frame) cancelAnimationFrame(frame), (frame = 0), set(nextW);
  set(width.value, true);
}
function key(e: KeyboardEvent) {
  const step = e.shiftKey ? 40 : 10;
  const grow = props.side === 'left' ? 'ArrowLeft' : 'ArrowRight';
  const shrink = props.side === 'left' ? 'ArrowRight' : 'ArrowLeft';
  if (e.key === grow) set(width.value + step, true);
  else if (e.key === shrink) set(width.value - step, true);
  else return;
  e.preventDefault();
}
</script>

<template>
  <div
    class="rz"
    :class="[side === 'left' ? 'l' : 'r', { on: dragging }]"
    role="separator"
    aria-orientation="vertical"
    :aria-label="label"
    :aria-valuenow="width"
    :aria-valuemin="min"
    :aria-valuemax="max"
    tabindex="0"
    :title="label + ' · double-click to reset'"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @lostpointercapture="up"
    @dblclick="set(initial, true)"
    @keydown="key"
  />
</template>