import http from './http'

export interface Brand {
  id: number
  name: string
}

export interface Category {
  id: number
  name: string
}

export type ProductStatus = 'ON' | 'OFF' | string

export interface Product {
  id: number
  name: string
  brandId: number
  categoryId: number
  price: number
  status: ProductStatus
  /** 库存数量（列表/详情可由 storegoods-test 附带） */
  quantity?: number
  stockQty?: number
  createdAt?: string
  updatedAt?: string
}

export interface CreateProductPayload {
  name: string
  brandId: number
  categoryId: number
  price: number
  status?: ProductStatus
  initialQty?: number
}

export interface UpdateProductPayload {
  name: string
  brandId: number
  categoryId: number
  price: number
  status?: ProductStatus
  quantity?: number
}

function unwrapList<T>(data: unknown): T[] {
  if (Array.isArray(data)) {
    return data as T[]
  }
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>
    if (Array.isArray(obj.items)) return obj.items as T[]
    if (Array.isArray(obj.content)) return obj.content as T[]
    if (Array.isArray(obj.data)) return obj.data as T[]
    if (Array.isArray(obj.records)) return obj.records as T[]
  }
  return []
}

export function stockOf(product: Product): number | undefined {
  if (typeof product.quantity === 'number') return product.quantity
  if (typeof product.stockQty === 'number') return product.stockQty
  return undefined
}

export async function listBrands(): Promise<Brand[]> {
  const { data } = await http.get<unknown>('/brands')
  return unwrapList<Brand>(data)
}

export async function listCategories(): Promise<Category[]> {
  const { data } = await http.get<unknown>('/categories')
  return unwrapList<Category>(data)
}

export async function listProducts(): Promise<Product[]> {
  const { data } = await http.get<unknown>('/products')
  return unwrapList<Product>(data)
}

/** 低库存商品：经 storegoods-test → storestock-test alerts */
export async function listLowStockProducts(threshold = 10): Promise<Product[]> {
  const { data } = await http.get<unknown>('/products/low-stock', {
    params: { threshold },
  })
  return unwrapList<Product>(data)
}

export async function getProduct(id: number): Promise<Product> {
  const { data } = await http.get<Product>(`/products/${id}`)
  return data
}

export async function createProduct(payload: CreateProductPayload): Promise<Product> {
  const { data } = await http.post<Product>('/products', payload)
  return data
}

export async function updateProduct(
  id: number,
  payload: UpdateProductPayload,
): Promise<Product> {
  const { data } = await http.put<Product>(`/products/${id}`, payload)
  return data
}

export async function deleteProduct(id: number): Promise<void> {
  await http.delete(`/products/${id}`)
}

