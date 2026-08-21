import { createRouter, createWebHistory } from "vue-router";

import PackTopics from "./views/PackTopics.vue";
import PackTopicDetail from "./views/PackTopicDetail.vue";
import BatchTemplateList from "./views/BatchTemplateList.vue";
import BatchTemplateDetail from "./views/BatchTemplateDetail.vue";
import BatchTemplateEdit from "./views/BatchTemplateEdit.vue";
import BatchJobList from "./views/BatchJobList.vue";
import BatchJobEdit from "./views/BatchJobEdit.vue";
import BatchRunsList from "./views/BatchRunsList.vue";
import BatchRunDetail from "./views/BatchRunDetail.vue";
import ConfigPackList from "./views/ConfigPackList.vue";
import ConfigPackDetail from "./views/ConfigPackDetail.vue";
import ConfigLoad from "./views/ConfigLoad.vue";
import SkillsCatalog from "./views/SkillsCatalog.vue";
import SystemPlatform from "./views/SystemPlatform.vue";
import SystemSystems from "./views/SystemSystems.vue";
import SystemDoctor from "./views/SystemDoctor.vue";
import HelpUsage from "./views/HelpUsage.vue";
import HelpArch from "./views/HelpArch.vue";
import CompanionView from "./views/CompanionView.vue";
import BatchSupervisorView from "./views/BatchSupervisorView.vue";

const routes = [
  { path: "/", redirect: "/pack/topics" },
  { path: "/pack/topics", component: PackTopics, meta: { title: "研发任务" } },
  { path: "/pack/topics/:id", component: PackTopicDetail, meta: { title: "研发任务详情" } },
  { path: "/batch/templates", component: BatchTemplateList, meta: { title: "任务模板" } },
  { path: "/batch/templates/new", component: BatchTemplateEdit, meta: { title: "新建模板" } },
  { path: "/batch/templates/:id", component: BatchTemplateDetail, meta: { title: "模板详情" } },
  { path: "/batch/templates/:id/edit", component: BatchTemplateEdit, meta: { title: "编辑模板" } },
  { path: "/batch/jobs", component: BatchJobList, meta: { title: "我的任务" } },
  { path: "/batch/jobs/new", component: BatchJobEdit, meta: { title: "新建任务" } },
  { path: "/batch/jobs/:id/edit", component: BatchJobEdit, meta: { title: "编辑任务" } },
  { path: "/batch/runs", component: BatchRunsList, meta: { title: "执行历史" } },
  { path: "/batch/runs/:id", component: BatchRunDetail, meta: { title: "执行详情" } },
  { path: "/batch/supervisor", component: BatchSupervisorView, meta: { title: "融融监看" } },
  { path: "/agent/companion", component: CompanionView, meta: { title: "融融助手" } },
  { path: "/config/packs", component: ConfigPackList, meta: { title: "pack列表" } },
  { path: "/config/packs/:id", component: ConfigPackDetail, meta: { title: "配置详情" } },
  { path: "/config/load", component: ConfigLoad, meta: { title: "加载配置" } },
  { path: "/config/skills", component: SkillsCatalog, meta: { title: "Skills" } },
  { path: "/config/platform", component: SystemPlatform, meta: { title: "平台能力" } },
  { path: "/config/systems", component: SystemSystems, meta: { title: "系统仓库" } },
  { path: "/config/doctor", component: SystemDoctor, meta: { title: "健康检查" } },
  { path: "/help/usage", component: HelpUsage, meta: { title: "使用说明" } },
  { path: "/help/arch", component: HelpArch, meta: { title: "架构图" } },
];

export default createRouter({
  history: createWebHistory(),
  routes,
});
