<script setup>
import { useRouter } from "vue-router";
import { help } from "../copy/consoleHelp.js";

const router = useRouter();
</script>

<template>
  <div class="help-doc">
    <h2>blend-heart 控制台 · 使用说明</h2>
    <p>{{ help.intro }}</p>

    <h3>术语速查</h3>
    <dl class="help-glossary">
      <template v-for="item in help.glossary" :key="item.term">
        <dt>{{ item.term }}</dt>
        <dd>{{ item.desc }}</dd>
      </template>
    </dl>

    <h3>常用路径</h3>
    <ol>
      <li><strong>研发任务</strong> — 查看题目进度、编辑 topic-progress、加入定时续跑</li>
      <li><strong>定时任务</strong> — 模板 → 我的任务 → 立即执行 / cron → 执行历史</li>
      <li><strong>设置</strong> — Pack 装载、Skills 目录、平台能力、健康检查、AGENTS.md 编辑</li>
    </ol>
    <h3>三条常用路径</h3>
    <ol>
      <li><strong>改进度</strong> — 研发任务 → 详情 → 保存当前进展 / 接下来做什么</li>
      <li><strong>配定时或立即跑</strong> — 研发任务详情顶栏「加入定时」；或从任务模板创建 → 我的任务</li>
      <li><strong>失败后续跑</strong> — 执行历史看报告 → 研发任务改 next → 我的任务再跑</li>
    </ol>
    <h3>定时续跑规则</h3>
    <ul>
      <li>列表「定时续跑」列<strong>仅显示状态</strong>；加入/查看定时在详情页顶栏</li>
      <li>一题只能有一个 <code>continue:true</code> 的 workflow job</li>
      <li>「本题执行历史」仅当已配置续跑或本题已有 Run 时显示</li>
    </ul>
    <h3>快捷入口</h3>
    <p>
      <el-button link type="primary" @click="router.push('/pack/topics')">研发任务</el-button>
      ·
      <el-button link type="primary" @click="router.push('/batch/templates')">任务模板</el-button>
      ·
      <el-button link type="primary" @click="router.push('/config/load')">加载配置</el-button>
      ·
      <el-button link type="primary" @click="router.push('/help/arch')">架构图</el-button>
    </p>
  </div>
</template>

<style scoped>
.help-doc {
  max-width: 720px;
  line-height: 1.6;
}
.help-doc h2 {
  margin-top: 0;
}
</style>
