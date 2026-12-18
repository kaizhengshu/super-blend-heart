import { createApp } from "vue";
// 手动调用 ElMessageBox 不会触发组件自动导入，直接访问路由也要有完整弹窗样式。
import "element-plus/es/components/message-box/style/css";
import "./styles/theme.css";
import "./ui/theme/index.css";
import { initializeThemes } from "./ui/theme/theme.js";
import "./styles/console-help.css";
import App from "./App.vue";
import router from "./router";

// Element Plus 组件/指令/样式由 unplugin 按需引入（见 vite.config.js）；
// 中文 locale 在 App.vue 用 <el-config-provider> 注入。
initializeThemes();
createApp(App).use(router).mount("#app");
