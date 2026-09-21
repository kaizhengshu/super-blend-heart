import { ElMessageBox } from "element-plus";

export async function confirmMaintenanceDisable(job) {
  const base = job.scope === "base" || job.managedBy === "base" || job.baseProtection === true
    || (job.scope !== "user" && job.managedBy !== "user" && job.sourceTemplateId === "bh-pull-base-notifications");
  if (!base && job.type !== "system-maintenance") return {};
  const risks = {
    "bh-archive-runs": "执行历史和观测事件将不再定时归档，历史数据与产物会持续累积并占用磁盘空间。",
    "bh-usage-daily-push": "使用情况将不再自动推送，接收端的使用统计可能无法及时更新。",
    "bh-pull-base-notifications": "将停止自动拉取底座通知，可能错过维护通知和版本更新提醒。",
  };
  const risk = risks[job.sourceTemplateId] || "将停止该任务的自动维护，可能影响系统通知、统计或历史数据清理。";
  try {
    await ElMessageBox.confirm(`关闭「${job.name}」后，${risk}确认关闭吗？`, "关闭系统维护任务", {
      type: "warning", confirmButtonText: "确认关闭", cancelButtonText: "保持启用",
    });
    return base ? { confirmBaseImpact: true } : { confirmSystemMaintenance: true };
  } catch { return null; }
}
