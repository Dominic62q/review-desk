<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Icon from './Icon.vue';
import type { Agent, Step } from '../run';
import { fmtT, modelColor, modelName } from '../format';

const props = defineProps<{ agent: Agent; now: number; live: boolean; result?: { text: string; tone: '' | 'warn' | 'bad' | 'idle' } }>();
const open = ref(props.agent.state === 'run');
const fin = computed(() => props.agent.state !== 'run');
watch(fin, (f) => {
  if (f && props.live) setTimeout(() => (open.value = false), 700);
  else if (!f) open.value = true;
});
const toggle = () => {
  if (fin.value) open.value = !open.value;
};
const time = computed(() => fmtT((props.agent.t1 ?? props.now) - props.agent.t0));

const VERB: Record<string, [string, string]> = {
  read: ['Reading', 'file'], grep: ['Searching', 'search'], glob: ['Finding files', 'search'], list: ['Listing', 'file'], retry: ['', 'warn'],
};
// Agents work in a temporary copy of the repo; show paths relative to it.
const tidy = (d: string) => d.replace(/\/\S*?\/\.review-desk\/work\/[^/\s"]+\/?/g, '').replace(/ in $/, ' in the repo') || 'the repo';
const stepText = (s: Step) => {
  if (s.verb !== undefined) return { verb: s.verb, code: s.detail, plain: '', icon: s.icon ?? 'term' };
  const tool = s.tool;
  const detail = tidy(s.detail);
  const v = VERB[tool];
  return v ? { verb: v[0], code: tool === 'retry' ? '' : detail, plain: tool === 'retry' ? detail : '', icon: v[1] } : { verb: tool, code: detail, plain: '', icon: 'term' };
};
const earlier = computed(() => props.agent.nSteps - props.agent.steps.length);
</script>

<template>
  <div class="agent" :class="{ fin, open }">
    <button class="a-head" type="button" @click="toggle">
      <span v-if="agent.state === 'run'" class="a-ico"><Icon name="spin" /></span>
      <span v-else-if="agent.state === 'done'" class="a-ico ok"><Icon name="check" /></span>
      <span v-else-if="agent.state === 'failed'" class="a-ico bad"><Icon name="x" /></span>
      <span v-else class="a-ico idle"><Icon name="ring" /></span>
      <span class="a-tt">
        <b>{{ agent.title }}</b>
        <span class="a-sub"><span class="mdl"><i :style="{ background: modelColor(agent.model) }" />{{ modelName(agent.model) }}</span><span v-if="agent.nSteps">· {{ agent.nSteps }} tool {{ agent.nSteps === 1 ? 'call' : 'calls' }}</span></span>
      </span>
      <span class="a-time">{{ time }}</span>
      <span class="chev"><Icon name="chev" /></span>
    </button>
    <div class="a-body">
      <div class="in">
        <div v-if="earlier > 0" class="step more">{{ earlier }} earlier {{ earlier === 1 ? 'step' : 'steps' }}</div>
        <TransitionGroup :name="live ? 'steps' : ''" tag="div" style="position: relative">
          <div
            v-for="(s, i) in agent.steps"
            :key="s.k"
            class="step"
            :class="s.state ?? (s.tool === 'retry' ? 'warn' : agent.state === 'run' && i === agent.steps.length - 1 ? 'run' : 'done')"
          >
            <span class="sic"><Icon :name="stepText(s).icon" /></span>
            <span class="t">{{ stepText(s).verb }} <code v-if="stepText(s).code">{{ stepText(s).code }}</code>{{ stepText(s).plain }}</span>
            <span class="ok"><Icon name="check" /></span>
          </div>
        </TransitionGroup>
        <slot />
      </div>
    </div>
    <div v-if="fin && result" class="a-res" :class="result.tone">
      <Icon :name="result.tone === 'bad' ? 'x' : result.tone === 'warn' ? 'warn' : result.tone === 'idle' ? 'ring' : 'check'" />
      <span>{{ result.text }}</span>
    </div>
  </div>
</template>