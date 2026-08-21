import http from './http'

export interface HealthStatus {
  status: string
}

export async function checkHealth(): Promise<HealthStatus> {
  const { data } = await http.get<HealthStatus>('/health')
  return data
}
