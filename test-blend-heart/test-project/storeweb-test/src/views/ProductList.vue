<template>
  <section>
    <div class="page-header">
      <h1>商品管理</h1>
      <div class="actions">
        <label class="threshold-label">
          低库存阈值
          <input
            v-model.number="threshold"
            class="threshold-input"
            type="number"
            min="0"
            step="1"
            @change="loadAll"
          />
        </label>
        <button class="btn" type="button" :disabled="loading" @click="loadAll">
          刷新
        </button>
        <router-link class="btn btn-primary" to="/products/new">新建商品</router-link>
      </div>
    </div>

    <div v-if="error" class="error-banner">{{ error }}</div>

    <div v-if="lowStock.length" class="warn-banner" role="status">
      <strong>低库存预警</strong>
      ：有 {{ lowStock.length }} 个商品库存 ≤ {{ threshold }}
      （数据流：storeweb-test → storegoods-test → storestock-test）。
      <span class="warn-names">
        {{ lowStock.map((p) => `${p.name}(${stockOf(p) ?? '-'})`).join('、') }}
      </span>
    </div>

    <div class="panel table-wrap">
      <table v-if="products.length" class="data">
        <thead>
          <tr>
            <th>ID</th>
            <th>名称</th>
            <th>品牌</th>
            <th>类目</th>
            <th>价格</th>
            <th>库存</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in products" :key="p.id">
            <td>{{ p.id }}</td>
            <td>{{ p.name }}</td>
            <td>{{ brandName(p.brandId) }}</td>
            <td>{{ categoryName(p.categoryId) }}</td>
            <td>{{ formatPrice(p.price) }}</td>
            <td>
              <span
                class="stock-pill"
                :class="{ 'stock-pill--low': isLow(p) }"
              >
                {{ formatStock(p) }}
              </span>
            </td>
            <td>{{ statusLabel(p.status) }}</td>
            <td>
              <router-link class="btn-link" :to="`/products/${p.id}/edit`">编辑</router-link>
              <button class="btn-link danger" type="button" @click="onDelete(p)">
                删除
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-else-if="!loading" class="empty">暂无商品，点击「新建商品」添加。</div>
      <div v-else class="empty muted">加载中…</div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  type Brand,
  type Category,
  type Product,
  deleteProduct,
  listBrands,
  listCategories,
  listLowStockProducts,
  listProducts,
  stockOf,
} from '@/api/product'

const products = ref<Product[]>([])
const lowStock = ref<Product[]>([])
const brands = ref<Brand[]>([])
const categories = ref<Category[]>([])
const loading = ref(false)
const error = ref('')
const threshold = ref(10)

const lowIdSet = computed(() => new Set(lowStock.value.map((p) => p.id)))

const brandMap = () => new Map(brands.value.map((b) => [b.id, b.name]))
const categoryMap = () => new Map(categories.value.map((c) => [c.id, c.name]))

function brandName(id: number): string {
  return brandMap().get(id) ?? String(id)
}

function categoryName(id: number): string {
  return categoryMap().get(id) ?? String(id)
}

function formatPrice(price: number): string {
  if (typeof price !== 'number' || Number.isNaN(price)) return '-'
  return price.toFixed(2)
}

function formatStock(p: Product): string {
  const qty = stockOf(p)
  return qty === undefined ? '-' : String(qty)
}

function isLow(p: Product): boolean {
  return lowIdSet.value.has(p.id)
}

function statusLabel(status: string): string {
  if (status === 'ON' || status === '1' || status === 'ENABLED') return '上架'
  if (status === 'OFF' || status === '0' || status === 'DISABLED') return '下架'
  return status || '-'
}

async function loadAll() {
  loading.value = true
  error.value = ''
  try {
    const t = Number.isFinite(threshold.value) ? Math.max(0, Math.floor(threshold.value)) : 10
    threshold.value = t
    const [productList, lowList, brandList, categoryList] = await Promise.all([
      listProducts(),
      listLowStockProducts(t),
      listBrands(),
      listCategories(),
    ])
    products.value = productList
    lowStock.value = lowList
    brands.value = brandList
    categories.value = categoryList
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败'
  } finally {
    loading.value = false
  }
}

async function onDelete(p: Product) {
  const ok = window.confirm(`删除确认：确定删除商品「${p.name}」（ID ${p.id}）？`)
  if (!ok) return
  error.value = ''
  try {
    await deleteProduct(p.id)
    await loadAll()
  } catch (e) {
    const msg = e instanceof Error ? e.message : '删除失败'
    error.value = msg
    window.alert(msg)
  }
}

onMounted(() => {
  void loadAll()
})
</script>

