<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import Icon from './Icon.vue';
import ChatThread from './ChatThread.vue';
import RunPanel from './RunPanel.vue';
import Resizer from './Resizer.vue';
import { byId, chat, deleteChat, openChat, startNewChat } from '../chat';
import { modelName } from '../format';
import { state } from '../store';
import { useNow } from '../ui';

const now = useNow();
const filter = ref('');
const panelOpen = ref(localStorage.getItem('rd.chatPanel') !== '0');
const threadRef = ref<InstanceType<typeof ChatThread> | null>(null);

function togglePanel() {
  panelOpen.value = !panelOpen.value;
  localStorage.setItem('rd.chatPanel', panelOpen.value ? '1' : '0');
}

function newChat() {
  startNewChat();
  threadRef.value?.focusComposer();
}

const shown = computed(() => {
  const f = filter.value.trim().toLowerCase();
  return chat.list.filter((c) => !f || (c.title || 'New chat').toLowerCase().includes(f));
});
const current = computed(() => byId(chat.current));
const panelActive = computed(() => !!current.value?.busy || chat.reviews.some((r) => r.chatSession === current.value?.id && (r.status === 'running' || r.status === 'queued')));

const short = (ms: number) => {
  const s = (now.value - ms) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
};
// Delete asks once more on the same button, then gives up after 3 seconds.
const confirming = ref('');
function del(id: string) {
  if (confirming.value === id) {
    confirming.value = '';
    void deleteChat(id);
    return;
  }
  confirming.value = id;
  setTimeout(() => confirming.value === id && (confirming.value = ''), 3000);
}

function onKey(e: KeyboardEvent) {
  if (state.screen !== 'chat') return;
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    newChat();
  }
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="chatv" :class="{ collapsed: !panelOpen }">
    <aside class="cv-side">
      <button type="button" class="cv-new" :class="{ on: !chat.current }" @click="newChat">
        <Icon name="compose" /><span>New chat</span><kbd class="kbd">⌘N</kbd>
      </button>
      <input v-if="chat.list.length > 6" v-model="filter" class="pfilter" placeholder="Search chats" />
      <div class="sec">Recent</div>
      <div class="cv-list">
        <div v-if="chat.listLoading && !chat.list.length" class="skel" style="height: 46px" />
        <div v-else-if="!chat.list.length" class="cv-none">No chats yet.</div>
        <div
          v-for="c in shown"
          :key="c.id"
          class="sess"
          :class="{ on: c.id === chat.current, confirming: confirming === c.id }"
          role="button"
          tabindex="0"
          @click="openChat(c.id)"
          @keydown.enter="openChat(c.id)"
        >
          <b>{{ c.title || 'New chat' }}</b>
          <span>
            <em v-if="c.asks.length" class="wait">Waiting for you</em>
            <em v-else>{{ c.model ? modelName(c.model) : 'Desk agent' }}</em>
            <span class="rt">
              <i class="now" :class="{ off: c.busy }">{{ short(c.updated) }}</i>
              <i class="spn" :class="{ on: c.busy }"><Icon name="spin" /></i>
            </span>
          </span>
          <button type="button" class="del" :class="{ sure: confirming === c.id }" :title="confirming === c.id ? 'Click again to delete' : 'Delete chat'" @click.stop="del(c.id)">
            <span v-if="confirming === c.id">Delete?</span><Icon v-else name="trash" />
          </button>
        </div>
      </div>
      <div v-if="!chat.online" class="cv-off"><i />Chat server offline. Retrying…</div>
    </aside>
    <ChatThread ref="threadRef" :chat="current" :panel-open="panelOpen" :panel-active="panelActive" @toggle-panel="togglePanel" />
    <RunPanel v-show="panelOpen" :chat="current" />
    <Resizer name="csess" label="Resize the chat list" :min="190" :max="380" :initial="250" style="left: calc(var(--w-csess) - 4px)" />
    <Resizer v-show="panelOpen" name="cpanel" label="Resize the run panel" side="left" :min="320" :max="640" :initial="400" style="right: calc(var(--w-cpanel) - 4px)" />
  </div>
</template>
