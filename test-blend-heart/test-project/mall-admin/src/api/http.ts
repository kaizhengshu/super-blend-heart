import axios from 'axios'

const http = axios.create({
  baseURL: '/api',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
})

http.interceptors.response.use(
  (response) => response,
  (error) => {
    const message =
      error.response?.data?.message ||
      error.response?.data?.error ||
      error.message ||
      '请求失败'
    return Promise.reject(new Error(typeof message === 'string' ? message : '请求失败'))
  },
)

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return '请求失败'
}

export default http
