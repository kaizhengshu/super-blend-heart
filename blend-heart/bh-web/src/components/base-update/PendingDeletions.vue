<script setup>
import { ref } from "vue";
import {
  resolveBaseUpdateDeletions,
  getBaseUpdateFileContent,
  revealBaseUpdateFile,
} from "../../api.js";

const props = defineProps({
  pending: { type: Array, default: () => [] },
  kept: { type: Array, default: () => [] },
});
const emit = defineEmits(["changed"]);

const busy = ref(false);
const diffDialog = ref({ show: false, rel: "", content: "" });
const viewDialog = ref({ show: false, rel: "", content: "" });

async function act(rel, action) {
  if (action === "delete") {
    try {
      await ElMessageBox.confirm(
        `确认删除 ${rel}？文件会先备份到 .bh-base/conflicts/<rel>.deleted，可找回。`,
        "确认删除",
        { type: "warning", confirmButtonText: "确认删除", cancelButtonText: "取消" }
      );
    } catch {
      return;
    }
  }
  busy.value = true;
  try {
    await resolveBaseUpdateDeletions({ path: rel, action });
    ElMessage.success(action === "keep" ? "已保留并记住（本机保留清单）" : "已删除（备份在 .bh-base/conflicts/）");
    emit("changed");
  } catch (e) {
    ElMessage.error("操作失败：" + (e.message || e));
  } finally {
    busy.value = false;
  }
}

async function actAll(action) {
  const label = action === "keep" ? "全部保留" : "全部删除";
  try {
    await ElMessageBox.confirm(
      `将把 ${props.pending.length} 个待确认删除文件${action === "keep" ? "全部保留并记住（本机保留清单）" : "全部删除（先备份到 .bh-base/conflicts/）"}，确定？`,
      label,
      { type: "warning", confirmButtonText: label, cancelButtonText: "取消" }
    );
  } catch {
    return;
  }
  busy.value = true;
  try {
    const r = await resolveBaseUpdateDeletions({ action });
    ElMessage.success(`${label}完成（${r.resolved?.length || 0} 个）`);
    emit("changed");
  } catch (e) {
    ElMessage.error("操作失败：" + (e.message || e));
  } finally {
    busy.value = false;
  }
}

async function openDiff(rel) {
  try {
    const r = await getBaseUpdateFileContent(rel);
    diffDialog.value = { show: true, rel, content: r.content };
  } catch (e) {
    ElMessage.error("读取文件失败：" + (e.message || e));
  }
}

async function openView(rel) {
  try {
    const r = await getBaseUpdateFileContent(rel);
    viewDialog.value = { show: true, rel, content: r.content };
  } catch (e) {
    ElMessage.error("读取文件失败：" + (e.message || e));
  }
}

async function reveal(rel) {
  try {
    const r = await revealBaseUpdateFile(rel);
    if (r.interactive === false) {
      ElMessage.warning("当前控制台在隔离会话，资源管理器未能弹出；路径：" + r.opened);
    } else {
      ElMessage.success("已定位：" + rel);
    }
  } catch (e) {
    ElMessage.error("定位失败：" + (e.message || e));
  }
}
</script>

<template>
  <div class="pending-deletions">
    <el-empty
      v-if="!pending.length && !kept.length"
      description="没有待确认删除项，也没有本机保留文件 🎉"
    />

    <template v-else>
      <div v-if="pending.length" class="sec">
        <div class="sec-head">
          <h3>待确认删除（{{ pending.length }}）</h3>
          <span>
            <el-button size="small" :disabled="busy" @click="actAll('keep')">全部保留</el-button>
            <el-button size="small" type="danger" plain :disabled="busy" @click="actAll('delete')">全部删除</el-button>
          </span>
        </div>
        <p class="muted">
          以下文件在升级包中已不存在（可能是其他用户打的包缺失），升级未自动删除；请确认「保留」或「删除」。
        </p>
        <div v-for="f in pending" :key="f.rel" class="pdl-row">
          <div class="pdl-info">
            <div class="pdl-rel">{{ f.rel }}</div>
            <div class="pdl-meta">
              <el-tag v-if="f.modified" size="small" type="warning">本地已修改</el-tag>
              <span v-if="f.sinceVersion" class="muted">自 v{{ f.sinceVersion }}</span>
            </div>
          </div>
          <span class="pdl-actions">
            <el-button size="small" @click="openDiff(f.rel)">查看差异</el-button>
            <el-button size="small" :disabled="busy" @click="act(f.rel, 'keep')">保留</el-button>
            <el-button size="small" type="danger" plain :disabled="busy" @click="act(f.rel, 'delete')">确认删除</el-button>
          </span>
        </div>
      </div>

      <div v-if="kept.length" class="sec">
        <h3>本机保留文件（{{ kept.length }}）</h3>
        <p class="muted">以下文件因「保留」决定被记住，升级不会再提示、不会删除或覆盖。</p>
        <div v-for="rel in kept" :key="rel" class="pdl-row">
          <div class="pdl-info">
            <div class="pdl-rel">{{ rel }}</div>
          </div>
          <span class="pdl-actions">
            <el-button size="small" @click="openView(rel)">查看</el-button>
            <el-button size="small" @click="reveal(rel)">定位</el-button>
          </span>
        </div>
      </div>
    </template>

    <!-- 待删除差异：左 = 升级包已移除，右 = 本地全文 -->
    <el-dialog v-model="diffDialog.show" :title="'查看差异：' + diffDialog.rel" width="780px">
      <div class="side-diff">
        <div class="side-col">
          <div class="pane-title">升级包（该文件已移除）</div>
          <div class="side-lines diff-empty">
            <div class="diff-line"><span class="tx">— 新升级包中已不存在此文件 —</span></div>
          </div>
        </div>
        <div class="side-col">
          <div class="pane-title">本地文件</div>
          <pre class="side-lines pre">{{ diffDialog.content }}</pre>
        </div>
      </div>
    </el-dialog>

    <!-- 本机保留文件内容预览 -->
    <el-dialog v-model="viewDialog.show" :title="'查看：' + viewDialog.rel" width="720px">
      <pre class="side-lines pre">{{ viewDialog.content }}</pre>
    </el-dialog>
  </div>
</template>

<style scoped>
.pending-deletions {
  padding: 4px;
}
.sec {
  margin-bottom: 18px;
}
.sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.sec h3 {
  margin: 0 0 6px;
}
.muted {
  color: #909399;
  font-size: 12px;
  line-height: 1.6;
  margin: 0 0 8px;
}
.pdl-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border: 1px solid #e4e7ed;
  border-radius: 6px;
  padding: 8px 10px;
  margin-bottom: 6px;
}
.pdl-rel {
  font-size: 13px;
  word-break: break-all;
}
.pdl-meta {
  margin-top: 4px;
  display: flex;
  gap: 8px;
  align-items: center;
}
.pdl-actions {
  flex: none;
  margin-left: 10px;
}
.side-diff {
  display: flex;
  gap: 8px;
}
.side-col {
  flex: 1;
  min-width: 0;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  overflow: hidden;
}
.pane-title {
  font-weight: 600;
  padding: 6px 8px;
  font-size: 12px;
  color: #606266;
  border-bottom: 1px solid #e4e7ed;
}
.side-lines {
  max-height: 420px;
  overflow: auto;
  background: #fff;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  margin: 0;
  padding: 6px 8px;
}
.pre {
  white-space: pre-wrap;
  word-break: break-word;
}
.diff-empty {
  color: #909399;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 80px;
}
.diff-line {
  display: flex;
  padding: 0 6px;
}
</style>
