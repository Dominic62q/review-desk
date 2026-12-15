<script setup lang="ts">
import { computed } from 'vue';
import Icon from './Icon.vue';
import { reply, type Ask } from '../chat';
import { ACTION_TITLE } from '../steps';
import { chat } from '../chat';

const props = defineProps<{ ask: Ask }>();
const title = computed(() => ACTION_TITLE[props.ask.action] ?? `Use ${props.ask.action.replace(/^review-desk_/, '').replace(/_/g, ' ')}`);
const home = (s: string) => (chat.home ? s.split(chat.home).join('~') : s);
const canAlways = computed(() => props.ask.choices.includes('always'));
</script>

<template>
  <div class="askc">
    <div class="ask-h">
      <span class="ask-ic"><Icon name="shield" /></span>
      <div class="ask-tt"><b>{{ title }}</b><span>The assistant is waiting for your answer.</span></div>
    </div>
    <div class="ask-res"><code v-for="r in ask.resources" :key="r">{{ home(r) }}</code></div>
    <div v-if="canAlways" class="ask-save">"Always" stops asking for: <code v-for="s in ask.save" :key="s">{{ home(s) }}</code></div>
    <div class="ask-b">
      <button type="button" class="btn ghost" :disabled="ask.sending" @click="reply(ask, 'reject')">Deny</button>
      <button v-if="canAlways" type="button" class="btn ghost" :disabled="ask.sending" @click="reply(ask, 'always')">Always allow</button>
      <button type="button" class="btn" :disabled="ask.sending" @click="reply(ask, 'once')">Allow once</button>
    </div>
  </div>
</template>