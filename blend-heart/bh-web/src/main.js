import { createApp } from "vue";
import "./styles/theme.css";
import "./styles/console-help.css";
import App from "./App.vue";
import router from "./router";

// Element Plus 组件/指令/样式由 unplugin 按需引入（见 vite.config.js）；
// 中文 locale 在 App.vue 用 <el-config-provider> 注入。
createApp(App).use(router).mount("#app");
