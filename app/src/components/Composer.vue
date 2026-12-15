<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Icon from './Icon.vue';
import { DEFAULT_MODEL } from '../chat';
import { modelColor, modelName } from '../format';
import { state } from '../store';

const props = defineProps<{ busy: boolean; sending: boolean; model: string; disabled: boolean }>();
const text = defineModel<string>({ required: true });
const emit = defineEmits<{ send: [text: string]; stop: []; model: [key: string] }>();
const box = ref<HTMLTextAreaElement | null>(null);
const mmEl = ref<HTMLElement | null>(null);
const menu = ref(false);

function focus() {
  box.value?.focus();
}
defineExpose({ focus });

const choices = computed(() => {
  const list = [...state.pinned];
  for (const m of [DEFAULT_MODEL, props.model]) if (m && !list.includes(m)) list.push(m);
  return list;
});
// Stop shows only while the agent works and nothing new is typed.
const stopMode = computed(() => props.busy && !text.value.trim());

function fit() {
  const el = box.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 220) + 'px';
}
watch(text, () => nextTick(fit));

function onOutside(e: PointerEvent) {
  if (menu.value && mmEl.value && !mmEl.value.contains(e.target as Node)) menu.value = false;
}
function onEsc(e: KeyboardEvent) {
  if (e.key === 'Escape' && menu.value) {
    menu.value = false;
    e.stopPropagation();
  }
}
onMounted(() => {
  fit();
  document.addEventListener('pointerdown', onOutside);
  window.addEventListener('keydown', onEsc);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onOutside);
  window.removeEventListener('keydown', onEsc);
});

function go() {
  if (stopMode.value) return emit('stop');
  if (!text.value.trim() || props.sending || props.disabled) return;
  emit('send', text.value);
}
function key(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (text.value.trim()) go();
  }
}
function pick(m: string) {
  menu.value = false;
  emit('model', m);
}
</script>

<template>
  <div class="comp" :class="{ off: disabled }">
    <textarea
      ref="box"
      v-model="text"
      rows="1"
      :placeholder="busy ? 'Add to what it is doing, or press stop' : 'Ask about a PR, start a review, read a report…'"
      @keydown="key"
    />
    <div class="row">
      <div ref="mmEl" class="mm">
        <button type="button" class="mbtn" :aria-expanded="menu" @click="menu = !menu"><i :style="{ background: modelColor(model) }" />{{ modelName(model) }}<Icon name="down" /></button>
        <Transition name="popin">
          <div v-if="menu" class="mmenu">
            <div class="mh">Model for this chat</div>
            <button v-for="m in choices" :key="m" type="button" :class="{ on: m === model }" @click="pick(m)">
              <i :style="{ background: modelColor(m) }" /><span>{{ modelName(m) }}</span><Icon v-if="m === model" name="check" />
            </button>
            <div class="mf">Pin more models from the Pull requests sidebar.</div>
          </div>
        </Transition>
      </div>
      <span class="hint"><kbd class="kbd">↵</kbd> send <span class="hsep">·</span> <kbd class="kbd">⇧↵</kbd> newline</span>
      <button type="button" class="send" :class="{ stop: stopMode, ready: !!text.trim() }" :disabled="disabled || (!stopMode && (!text.trim() || sending))" :aria-label="stopMode ? 'Stop' : 'Send'" @click="go">
        <span class="up"><Icon name="up" /></span><span class="sq"><Icon name="square" /></span>
      </button>
    </div>
  </div>
</template>
