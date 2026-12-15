<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Icon from './components/Icon.vue';
import Sidebar from './components/Sidebar.vue';
import PrList from './components/PrList.vue';
import PrPane from './components/PrPane.vue';
import ChatScreen from './components/ChatScreen.vue';
import Resizer from './components/Resizer.vue';
import { followStatuses, loadBasics, loadPRs, refreshOnFocus, setAgentOpen, setScreen, state, statusListeners, visiblePRs } from './store';
import { chat, followChat, loadChatReviews, loadChats, onReviewStatus } from './chat';
import { toast, say } from './ui';
import { theme, type Theme } from './theme';
const THEMES: [Theme, string, string][] = [['system', 'auto', 'Match the system'], ['light', 'sun', 'Light'], ['dark', 'moon', 'Dark']];
import type { PRSummary } from './types';

const searchInput = ref<HTMLInputElement | null>(null);
const shortcutsOpen = ref(false);
const savedZoom = Number(localStorage.getItem('rd.zoom'));
const zoom = ref(savedZoom >= 0.7 && savedZoom <= 1.5 ? savedZoom : 1);
function applyZoom(v: number, notify = false) {
  const next = Math.round(Math.min(1.5, Math.max(0.7, v)) * 100) / 100;
  zoom.value = next;
  (document.documentElement.style as any).zoom = next === 1 ? '' : String(next);
  localStorage.setItem('rd.zoom', String(next));
  narrow.value = window.innerWidth / next < 1640;
  if (notify) say(`Zoom ${Math.round(next * 100)}%`);
}
const narrow = ref(window.innerWidth / zoom.value < 1640);
const onResize = () => (narrow.value = window.innerWidth / zoom.value < 1640);
const hideList = computed(() => state.agentOpen && narrow.value);
applyZoom(zoom.value, false);

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
}

function stepPR(delta: number) {
  const list = visiblePRs.value;
  if (!list.length) return;
  const idx = list.findIndex((p) => p.number === state.selected);
  const next = idx < 0 ? (delta > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, idx + delta));
  state.selected = list[next].number;
}

function onKeydown(e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && !e.altKey) {
    if (e.key === '-' || e.key === '_') { e.preventDefault(); applyZoom(zoom.value - 0.1, true); return; }
    if (e.key === '=' || e.key === '+') { e.preventDefault(); applyZoom(zoom.value + 0.1, true); return; }
    if (e.key === '0') { e.preventDefault(); applyZoom(1, true); return; }
  }
  if (mod && !e.shiftKey && !e.altKey) {
    if (e.key.toLowerCase() === 'k' && state.screen === 'prs') {
      e.preventDefault();
      shortcutsOpen.value = false;
      searchInput.value?.focus();
      searchInput.value?.select();
      return;
    }
    if (e.key.toLowerCase() === 'l' && state.screen === 'prs') {
      e.preventDefault();
      setAgentOpen(!state.agentOpen);
      return;
    }
    if (e.key === '1') { e.preventDefault(); setScreen('prs'); return; }
    if (e.key === '2') { e.preventDefault(); setScreen('chat'); return; }
  }
  if (e.key === 'Escape') {
    if (shortcutsOpen.value) {
      e.preventDefault();
      shortcutsOpen.value = false;
      return;
    }
    if (document.activeElement === searchInput.value) {
      e.preventDefault();
      if (state.query) state.query = '';
      else searchInput.value?.blur();
      return;
    }
  }
  if (isEditable(e.target) || mod || e.altKey) return;
  if (e.key === '?') {
    e.preventDefault();
    shortcutsOpen.value = !shortcutsOpen.value;
    return;
  }
  if (state.screen !== 'prs' || shortcutsOpen.value) return;

  if (e.key === '/') {
    e.preventDefault();
    searchInput.value?.focus();
    searchInput.value?.select();
  } else if (e.key === 'j' || e.key === 'ArrowDown') {
    e.preventDefault();
    stepPR(1);
  } else if (e.key === 'k' || e.key === 'ArrowUp') {
    e.preventDefault();
    stepPR(-1);
  } else if (e.key === 'r' && !e.shiftKey) {
    e.preventDefault();
    if (!state.prsLoading) void loadPRs();
  }
}

onMounted(() => {
  void loadBasics();
  followStatuses();
  refreshOnFocus();
  statusListeners.add(onReviewStatus);
  followChat();
  void loadChats();
  void loadChatReviews();
  window.addEventListener('keydown', onKeydown);
  window.addEventListener('resize', onResize);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  window.removeEventListener('resize', onResize);
});

// The chat screen mounts on first visit and then stays mounted.
const chatSeen = ref(state.screen === 'chat');
watch(() => state.screen, (s) => s === 'chat' && (chatSeen.value = true));
const chatNeeds = computed(() => chat.list.some((c) => c.busy || c.asks.length));
const online = computed(() => (state.screen === 'chat' ? chat.online : state.online));

// Panes stay mounted (hidden) after a visit, so switching PRs keeps live runs and scroll position.
const MAX_PANES = 8;
const mounted = ref<{ key: string; repo: string; pr: PRSummary }[]>([]);
const currentKey = computed(() => (state.selected ? `${state.repo}#${state.selected}` : ''));
watch(
  [currentKey, () => state.prs],
  () => {
    const pr = state.prs.find((p) => p.number === state.selected);
    if (!pr) return;
    const key = currentKey.value;
    const i = mounted.value.findIndex((m) => m.key === key);
    if (i >= 0) mounted.value[i].pr = pr;
    else mounted.value = [...mounted.value, { key, repo: state.repo, pr }].slice(-MAX_PANES);
  },
  { immediate: true },
);
const hasCurrent = computed(() => mounted.value.some((m) => m.key === currentKey.value));

const SHORTCUTS: [string[], string][] = [
  [['j', 'k'], 'Next / previous pull request'],
  [['/'], 'Search pull requests'],
  [['r'], 'Refresh pull requests'],
  [['n'], 'Start a new review'],
  [['⌘', 'L'], 'Toggle PR agent drawer'],
  [['⌘', '↵'], 'Run review on start screen'],
  [['⌘', '1'], 'Pull requests view'],
  [['⌘', '2'], 'Chat view'],
  [['⌘', 'N'], 'New chat (in Chat view)'],
  [['⌘', '−/+'], 'Zoom out / in (⌘0 resets)'],
  [['Esc'], 'Clear search or close panel'],
];
</script>

<template>
  <div class="window">
    <header class="bar" data-tauri-drag-region>
      <div class="ttl" data-tauri-drag-region>Review Desk</div>
      <div class="seg scr">
        <button type="button" :class="{ on: state.screen === 'prs' }" @click="setScreen('prs')">Pull requests</button>
        <button type="button" :class="{ on: state.screen === 'chat' }" @click="setScreen('chat')">Chat<i class="ldot" :class="{ on: chatNeeds }" /></button>
      </div>
      <div class="sp" data-tauri-drag-region />
      <label v-show="state.screen === 'prs'" class="search">
        <Icon name="search" />
        <input ref="searchInput" v-model="state.query" placeholder="Search PRs, branches, people" @focus="hideList && setAgentOpen(false)" />
        <kbd v-show="!state.query" class="kbd">/</kbd>
      </label>
      <div class="seg theme" role="radiogroup" aria-label="Theme">
        <button v-for="[t, icon, label] in THEMES" :key="t" type="button" role="radio" :aria-checked="theme === t" :class="{ on: theme === t }" :title="label" @click="theme = t"><Icon :name="icon" /></button>
      </div>
      <button type="button" class="help-btn" :class="{ on: shortcutsOpen }" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" @click="shortcutsOpen = !shortcutsOpen">?</button>
      <div class="chip"><i :class="{ off: !online }" />{{ online ? (state.me ? `gh · ${state.me}` : 'Connecting') : state.screen === 'chat' ? 'Chat server offline' : 'Review service offline' }}</div>
    </header>
    <div v-show="state.screen === 'prs'" class="body" :class="{ 'hide-list': hideList }">
      <Sidebar />
      <PrList v-show="!hideList" />
      <Resizer name="side" label="Resize the sidebar" :min="190" :max="380" :initial="240" style="left: calc(var(--w-side) - 4px)" />
      <Resizer v-show="!hideList" name="list" label="Resize the pull request list" :min="280" :max="560" :initial="360" style="left: calc(var(--w-side) + var(--w-list) - 4px)" />
      <section class="detail">
        <PrPane v-for="m in mounted" v-show="m.key === currentKey" :key="m.key" :pr="m.pr" :repo="m.repo" :active="m.key === currentKey" :list-hidden="hideList" @show-list="setAgentOpen(false)" />
        <div v-if="!hasCurrent" class="nothing">{{ state.prsLoading ? 'Loading pull requests…' : 'Pick a pull request' }}</div>
      </section>
    </div>
    <ChatScreen v-if="chatSeen" v-show="state.screen === 'chat'" />
    <Transition name="popin">
      <div v-if="shortcutsOpen" class="sc-mask" @click.self="shortcutsOpen = false">
        <div class="sc-card" role="dialog" aria-label="Keyboard shortcuts">
          <div class="sc-head"><b>Keyboard shortcuts</b><button type="button" @click="shortcutsOpen = false"><Icon name="x" /></button></div>
          <div class="sc-list">
            <div v-for="[keys, desc] in SHORTCUTS" :key="desc" class="sc-row">
              <span>{{ desc }}</span>
              <span class="sc-keys"><kbd v-for="k in keys" :key="k" class="kbd">{{ k }}</kbd></span>
            </div>
          </div>
        </div>
      </div>
    </Transition>
    <Transition name="toast"><div v-if="toast" class="toast">{{ toast }}</div></Transition>
  </div>
</template>
