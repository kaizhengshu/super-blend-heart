import { computed } from "vue";

export const SYSTEM_WORK_TYPE_ROOT = "system";

export function useWorkTypeFilter(workTypes) {
  const workTypeOptions = computed(() => {
    const rows = [];
    const walk = (node, depth, parentId) => {
      const id = String(node.id);
      rows.push({
        id,
        label: node.label,
        depth,
        parentId: node.parentId != null ? String(node.parentId) : parentId,
      });
      for (const child of node.children || []) walk(child, depth + 1, id);
    };
    for (const group of workTypes.value) walk(group, 0, null);
    return rows;
  });

  const typeMap = computed(() => new Map(workTypeOptions.value.map((item) => [item.id, item])));

  function typeMatches(rowType, filterId) {
    const id = String(rowType || "other");
    const target = String(filterId);
    if (target === "other") return id === "other" || !typeMap.value.has(id);
    if (id === target) return true;
    let cur = typeMap.value.get(id);
    const seen = new Set();
    while (cur?.parentId && !seen.has(String(cur.id))) {
      seen.add(String(cur.id));
      if (String(cur.parentId) === target) return true;
      cur = typeMap.value.get(String(cur.parentId));
    }
    return false;
  }

  return { workTypeOptions, typeMap, typeMatches };
}
