<script setup>
import {stateText,toneOf} from '../present.js'
defineProps({state:{type:Object,required:true},node:Object})
</script>
<template>
<span class="wf-pill" :data-tone="toneOf(state)"><i aria-hidden="true"></i>{{stateText(state,node)}}</span>
</template>
