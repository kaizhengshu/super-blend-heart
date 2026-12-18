<script setup>
import { computed, ref, watch } from 'vue';
import { appearanceCatalog, resolveAppearance, useRongrongAppearance } from './appearance.js';
import PetContextMenu from './PetContextMenu.vue';

const props = defineProps({ state: { type: String, default: 'idle' }, size: { type: Number, default: 96 }, interactive: { type: Boolean, default: false }, appearance: { type: [String, Object], default: null }, animated: { type: Boolean, default: null } });
const emit = defineEmits(['press']);
const preferences = useRongrongAppearance();
const menu = ref(null);
const failedImage = ref(false);
const requestedVisual = computed(() => resolveAppearance(props.appearance || preferences.selected.value));
const visual = computed(() => failedImage.value ? appearanceCatalog.find(item => item.id === 'fox') : requestedVisual.value);
const motionEnabled = computed(() => props.animated ?? preferences.animated.value);
watch(() => requestedVisual.value.src, () => { failedImage.value = false; });
const mood = computed(() => props.state);
const pose = computed(() => ({ idle: 0, thinking: 1, connecting: 1, waiting: 1, error: 1, working: 2, answering: 2, happy: 3, done: 3 }[mood.value] ?? 0));
const description = computed(() => ({ idle: visual.value.id === 'toolbox' ? '融融捧着工具宝盒' : '融融在陪着你', thinking: '融融正在思考', connecting: '融融正在连接', working: '融融正在处理事项', answering: '融融正在回复', happy: '融融开心地和你打招呼', done: '融融完成了', error: '融融在等待处理', waiting: '融融在等待处理' }[mood.value] || '融融'));
function contextMenu(event) {
  if (props.interactive) menu.value?.open(event, event.currentTarget);
}
function keyboardMenu(event) {
  if (props.interactive && (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey)) contextMenu(event);
}
</script>

<template>
  <component :is="interactive ? 'button' : 'span'" class="rongrong-pet" :class="[`pet-${mood}`, { 'pet-interactive': interactive, 'pet-no-motion': !motionEnabled }]" :style="{ '--pet-size': `${size}px`, '--pet-row': `${pose * 100 / 3}%` }" :type="interactive ? 'button' : undefined" :aria-label="interactive ? '打开融融宝箱' : description" :role="interactive ? undefined : 'img'" :title="interactive ? '打开宝箱；右键可换形象和调整设置' : description" :aria-haspopup="interactive ? 'dialog' : undefined" @click="interactive && emit('press')" @contextmenu="contextMenu" @keydown="keyboardMenu">
    <img v-if="visual.kind === 'portrait'" class="rongrong-pet-portrait" :src="visual.src" alt="" aria-hidden="true" draggable="false" @error="failedImage = true" />
    <template v-else><span class="rongrong-pet-sprite" :style="{ backgroundImage: `url(${visual.src})` }" aria-hidden="true" /><img class="rongrong-pet-preload" :src="visual.src" alt="" aria-hidden="true" @error="failedImage = true" /></template>
    <PetContextMenu v-if="interactive" ref="menu" toolbox @toolbox="emit('press')" />
  </component>
</template>

<style scoped>
.rongrong-pet { width: var(--pet-size); height: var(--pet-size); display: inline-block; position: relative; flex: none; border: 0; padding: 0; background: transparent; vertical-align: middle; -webkit-tap-highlight-color: transparent; }
.rongrong-pet-sprite { display: block; width: 100%; height: 100%; background-repeat: no-repeat; background-size: 400% 400%; background-position: 0% var(--pet-row); image-rendering: pixelated; animation: pet-frames 2.8s steps(4, end) infinite; }
.rongrong-pet-portrait { display: block; width: 100%; height: 100%; object-fit: contain; user-select: none; transform-origin: 50% 82%; }
.pet-thinking .rongrong-pet-portrait,.pet-connecting .rongrong-pet-portrait { animation: portrait-thinking 2s ease-in-out infinite; }
.pet-working .rongrong-pet-portrait,.pet-answering .rongrong-pet-portrait { animation: portrait-working 1.5s ease-in-out infinite; }
.pet-happy .rongrong-pet-portrait,.pet-done .rongrong-pet-portrait { animation: portrait-working 1s ease-in-out infinite; }
.rongrong-pet-preload { display: none !important; }
.pet-thinking .rongrong-pet-sprite,.pet-connecting .rongrong-pet-sprite { animation-duration: 1.4s; }
.pet-working .rongrong-pet-sprite,.pet-answering .rongrong-pet-sprite { animation-duration: .72s; }
.pet-happy .rongrong-pet-sprite,.pet-done .rongrong-pet-sprite { animation-duration: 1s; }
.pet-error .rongrong-pet-sprite,.pet-waiting .rongrong-pet-sprite { animation-duration: 3.2s; }
.pet-no-motion .rongrong-pet-sprite { animation: none !important; }
.pet-no-motion .rongrong-pet-portrait { animation: none !important; }
.pet-no-motion.pet-interactive:hover,.pet-no-motion.pet-interactive:active { transform: none; }
.pet-interactive { cursor: pointer; transition: transform .18s ease; }
.pet-interactive:hover { transform: translateY(-3px); }
.pet-interactive:active { transform: translateY(1px) scale(.96); }
.pet-interactive:focus-visible { outline: 2px solid #267d69; outline-offset: 2px; border-radius: 22%; }
@keyframes pet-frames { to { background-position-x: 133.333333%; } }
@keyframes portrait-thinking { 50% { transform: rotate(-3deg); } }
@keyframes portrait-working { 50% { transform: translateY(-2px); } }
@media (prefers-reduced-motion: reduce) { .rongrong-pet-sprite,.rongrong-pet-portrait { animation: none !important; } .pet-interactive { transition: none; } .pet-interactive:hover,.pet-interactive:active { transform: none; } }
</style>
