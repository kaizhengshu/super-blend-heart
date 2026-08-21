import { createApp } from "vue";
import { createRouter, createWebHashHistory } from "vue-router";
import ElementPlus from "element-plus";
import "element-plus/dist/index.css";
import App from "./App.vue";
import Hub from "./hub/Hub.vue";
import DualAiMonitor from "./monitors/dual-ai/DualAiMonitor.vue";
import RunLogMonitor from "./monitors/run-log/RunLogMonitor.vue";
import SchedulerMonitor from "./monitors/scheduler/SchedulerMonitor.vue";
import OpencodeMonitor from "./monitors/opencode/OpencodeMonitor.vue";

const routes = [
  { path: "/", component: Hub },
  { path: "/monitor/dual-ai", component: DualAiMonitor },
  { path: "/monitor/run-log", component: RunLogMonitor },
  { path: "/monitor/scheduler", component: SchedulerMonitor },
  { path: "/monitor/opencode", component: OpencodeMonitor },
];

createApp(App)
  .use(createRouter({ history: createWebHashHistory(), routes }))
  .use(ElementPlus)
  .mount("#app");
