<script setup lang="ts">
import { computed, ref } from 'vue';
import Icon from './Icon.vue';
import ChatThread from './ChatThread.vue';
import RunPanel from './RunPanel.vue';
import Resizer from './Resizer.vue';
import { byId, chat, deleteChat, openChat, startNewChat } from '../chat';
import { modelName } from '../format';
import { useNow } from '../ui';

const now = useNow();
const filter = ref('');
const shown = computed(() => {
  const f = filter.value.trim().toLowerCase();
  return chat.list.filter((c) => !f || (c.title || 'New chat').toLowerCase().includes(f));
});
const current = computed(() => byId(chat.current));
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
</script>

<template>
  <div class="chatv">
    <aside class="cv-side">
      <button type="button" class="cv-new" :class="{ on: !chat.current }" @click="startNewChat()"><Icon name="compose" />New chat</button>
      <input v-if="chat.list.length > 6" v-model="filter" class="pfilter" placeholder="Search chats" />
      <div class="sec">Recent</div>
      <div class="cv-list">
        <div v-if="chat.listLoading && !chat.list.length" class="skel" style="height: 46px" />
        <div v-else-if="!chat.list.length" class="cv-none">No chats yet.</div>
        <div
          v-for="c in shown"
          :key="c.id"
          class="sess"
          :class="{ on: c.id === chat.current }"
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
    <ChatThread :chat="current" />
    <RunPanel :chat="current" />
    <Resizer name="csess" label="Resize the chat list" :min="190" :max="380" :initial="250" class="gap" style="left: calc(6px + var(--w-csess) - 1px)" />
    <Resizer name="cpanel" label="Resize the run panel" side="left" :min="340" :max="680" :initial="440" class="gap" style="right: calc(6px + var(--w-cpanel) - 1px)" />
  </div>
</template>