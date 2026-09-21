import { createRouter, createWebHistory } from "vue-router";

const lazy = (name) => () => import(`./views/${name}.vue`);

const routes = [
  { path: "/", redirect: "/dashboard" },
  { path: "/dashboard", component: lazy("Dashboard"), meta: { title: "Dashboard" } },
  { path: "/pack/topics", component: lazy("PackTopics"), meta: { title: "研发任务" } },
  { path: "/pack/topics/:id", component: lazy("PackTopicDetail"), meta: { title: "研发任务详情" } },
  { path: "/pack/topics/:id/editor", component: lazy("TopicMarkdownEditor"), meta: { title: "Markdown 编辑器" } },
  { path: "/batch/templates", component: lazy("BatchTemplateList"), meta: { title: "任务模板" } },
  { path: "/batch/templates/new", component: lazy("BatchTemplateEdit"), meta: { title: "新建模板" } },
  { path: "/batch/templates/:id", component: lazy("BatchTemplateDetail"), meta: { title: "模板详情" } },
  { path: "/batch/templates/:id/edit", component: lazy("BatchTemplateEdit"), meta: { title: "编辑模板" } },
  { path: "/batch/work-types", component: lazy("BatchWorkTypeList"), meta: { title: "类型维护" } },
  { path: "/batch/jobs", component: lazy("BatchJobList"), meta: { title: "我的任务" } },
  { path: "/batch/jobs/new", component: lazy("BatchJobEdit"), meta: { title: "新建任务" } },
  { path: "/batch/jobs/:id/edit", component: lazy("BatchJobEdit"), meta: { title: "编辑任务" } },
  { path: "/batch/runs", component: lazy("BatchRunsList"), meta: { title: "执行历史" } },
  { path: "/batch/archives", component: lazy("BatchArchiveList"), meta: { title: "归档中心" } },
  { path: "/batch/runs/:id", component: lazy("BatchRunDetail"), meta: { title: "执行详情" } },
  { path: "/batch/supervisor", component: lazy("BatchSupervisorView"), meta: { title: "融融监看" } },
  { path: "/batch/execution-standards", component: lazy("BatchExecutionStandardsView"), meta: { title: "执行规范" } },
  { path: "/agent/companion", component: lazy("CompanionView"), meta: { title: "融融助手" } },
  { path: "/notifications", component: lazy("Notifications"), meta: { title: "通知与待办" } },
  { path: "/bh-control-center", component: lazy("BhControlCenter"), meta: { title: "BH 控制中心" } },
  { path: "/config/packs", component: lazy("ConfigPackList"), meta: { title: "pack列表" } },
  { path: "/config/packs/:id", component: lazy("ConfigPackDetail"), meta: { title: "配置详情" } },
  { path: "/config/load", component: lazy("ConfigLoad"), meta: { title: "加载配置" } },
  { path: "/config/skills", component: lazy("SkillsCatalog"), meta: { title: "Skills管理" } },
  { path: "/config/platform", component: lazy("SystemPlatform"), meta: { title: "平台能力" } },
  { path: "/config/systems", component: lazy("SystemSystems"), meta: { title: "系统仓库" } },
  { path: "/config/doctor", component: lazy("SystemDoctor"), meta: { title: "健康检查" } },
  { path: "/config/env", component: lazy("ConfigEnv"), meta: { title: "本机环境" } },
  { path: "/config/agents-md", component: lazy("AgentsMdView"), meta: { title: "AGENTS.md" } },
  { path: "/config/token-meter", component: lazy("TokenMeterView"), meta: { title: "Token 观测" } },
  { path: "/help/usage", component: lazy("HelpUsage"), meta: { title: "使用说明" } },
  { path: "/help/base-update", redirect: "/base-update/upgrade" },
  { path: "/help/arch", component: lazy("HelpArch"), meta: { title: "架构图" } },
  { path: "/base-update/upgrade", component: lazy("BaseUpdateUpgrade"), meta: { title: "离线升级" } },
  { path: "/base-update/conflicts", redirect: "/base-update/upgrade?tab=conflicts" },
  { path: "/:pathMatch(.*)*", component: lazy("NotFound"), meta: { title: "页面不存在" } },
];

export default createRouter({
  history: createWebHistory(),
  routes,
});
