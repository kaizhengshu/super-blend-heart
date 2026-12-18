export async function readPreferences() { return request('GET'); }
export async function savePreferences(value) { return request('PATCH',value); }
async function request(method, value) {
  const response = await fetch('/api/v1/agent/personal/preferences',{method,headers:{'Content-Type':'application/json'},body:value?JSON.stringify(value):undefined,signal:AbortSignal.timeout(10000)});
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || '融融偏好未能保存');
  return data;
}
