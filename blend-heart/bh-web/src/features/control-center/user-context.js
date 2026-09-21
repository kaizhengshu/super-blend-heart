// Windows 身份由本机 Node 服务提供，浏览器不直接读取操作系统用户信息。
export async function getCurrentUm() {
  const response = await fetch("/api/v1/control-center/identity");
  if (!response.ok) throw new Error("无法获取本机 UM");
  const data = await response.json();
  if (!data.um) throw new Error("本机 UM 为空");
  return String(data.um);
}
