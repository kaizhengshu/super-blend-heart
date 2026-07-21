/**
 * bh-compaction-preserve — 非生产 Stub（勿注册）
 *
 * 做什么：无。导出空 server，仅为兼容旧路径保留文件名。
 * 原「会话压缩时保全题面」能力已并入 bh-dev-runtime
 * （config/bh-dev-assist.yaml → features.compaction_preserve）。
 *
 * 不要写入 opencode.json 的 plugin 列表；doctor 会核对 HOST_PLUGINS。
 */
export default {
  id: "bh.compaction-preserve.stub",
  server: async () => ({}),
};
