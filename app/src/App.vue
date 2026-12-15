<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Icon from './components/Icon.vue';
import Sidebar from './components/Sidebar.vue';
import PrList from './components/PrList.vue';
import PrPane from './components/PrPane.vue';
import ChatScreen from './components/ChatScreen.vue';
import Resizer from './components/Resizer.vue';
import { followStatuses, loadBasics, refreshOnFocus, setScreen, state, statusListeners } from './store';
import { chat, followChat, loadChatReviews, loadChats, onReviewStatus } from './chat';
import { toast } from './ui';
import { theme, type Theme } from './theme';
const THEMES: [Theme, string, string][] = [['system', 'auto', 'Match the system'], ['light', 'sun', 'Light'], ['dark', 'moon', 'Dark']];
import type { PRSummary } from './types';

onMounted(() => {
  void loadBasics();
  followStatuses();
  refreshOnFocus();
  statusListeners.add(onReviewStatus);
  followChat();
  void loadChats();
  void loadChatReviews();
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
      <label v-show="state.screen === 'prs'" class="search"><Icon name="search" /><input v-model="state.query" placeholder="Search PRs, branches, people" /></label>
      <div class="seg theme" role="radiogroup" aria-label="Theme">
        <button v-for="[t, icon, label] in THEMES" :key="t" type="button" role="radio" :aria-checked="theme === t" :class="{ on: theme === t }" :title="label" @click="theme = t"><Icon :name="icon" /></button>
      </div>
      <div class="chip"><i :class="{ off: !online }" />{{ online ? (state.me ? `gh · ${state.me}` : 'Connecting') : state.screen === 'chat' ? 'Chat server offline' : 'Review service offline' }}</div>
    </header>
    <div v-show="state.screen === 'prs'" class="body">
      <Sidebar />
      <PrList />
      <Resizer name="side" label="Resize the sidebar" :min="190" :max="380" :initial="240" style="left: calc(var(--w-side) - 4px)" />
      <Resizer name="list" label="Resize the pull request list" :min="280" :max="560" :initial="360" style="left: calc(var(--w-side) + var(--w-list) - 4px)" />
      <section class="detail">
        <PrPane v-for="m in mounted" v-show="m.key === currentKey" :key="m.key" :pr="m.pr" :repo="m.repo" :active="m.key === currentKey" />
        <div v-if="!hasCurrent" class="nothing">{{ state.prsLoading ? 'Loading pull requests…' : 'Pick a pull request' }}</div>
      </section>
    </div>
    <ChatScreen v-if="chatSeen" v-show="state.screen === 'chat'" />
    <Transition name="toast"><div v-if="toast" class="toast">{{ toast }}</div></Transition>
  </div>
</template>