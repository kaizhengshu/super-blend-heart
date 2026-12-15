<script setup>
import { computed } from "vue";

const props = defineProps({
  /** @type {'loading'|'stub'|'ok'|'down'} */
  state: { type: String, required: true },
});

const redOn = computed(() => props.state === "down");
const yellowOn = computed(() => props.state === "stub" || props.state === "loading");
const greenOn = computed(() => props.state === "ok");
const yellowPulse = computed(() => props.state === "loading");
</script>

<template>
  <div
    class="traffic-light traffic-light--horizontal"
    :class="{ 'traffic-light--loading': yellowPulse }"
    role="img"
    :aria-label="state"
  >
    <span class="traffic-light__lamp traffic-light__lamp--red" :class="{ on: redOn }" />
    <span class="traffic-light__lamp traffic-light__lamp--yellow" :class="{ on: yellowOn }" />
    <span class="traffic-light__lamp traffic-light__lamp--green" :class="{ on: greenOn }" />
  </div>
</template>
