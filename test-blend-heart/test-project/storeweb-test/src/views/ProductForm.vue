<template>
  <section>
    <div class="page-header">
      <h1>{{ isEdit ? '编辑商品' : '新建商品' }}</h1>
      <div class="actions">
        <router-link class="btn" to="/">返回列表</router-link>
      </div>
    </div>

    <div v-if="error" class="error-banner">{{ error }}</div>

    <div class="panel">
      <form class="form" @submit.prevent="onSubmit">
        <div class="field">
          <label for="name">名称</label>
          <input
            id="name"
            v-model.trim="form.name"
            type="text"
            required
            maxlength="120"
            placeholder="商品名称"
          />
        </div>

        <div class="field">
          <label for="brandId">品牌</label>
          <select id="brandId" v-model.number="form.brandId" required>
            <option disabled :value="0">请选择品牌</option>
            <option v-for="b in brands" :key="b.id" :value="b.id">{{ b.name }}</option>
          </select>
        </div>

        <div class="field">
          <label for="categoryId">类目</label>
          <select id="categoryId" v-model.number="form.categoryId" required>
            <option disabled :value="0">请选择类目</option>
            <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
        </div>

        <div class="field">
          <label for="price">价格</label>
          <input
            id="price"
            v-model.number="form.price"
            type="number"
            required
            min="0"
            step="0.01"
            placeholder="0.00"
          />
        </div>

        <div v-if="!isEdit" class="field">
          <label for="initialQty">
            初始库存
            <span class="hint">（创建时写入 storestock-test）</span>
          </label>
          <input
            id="initialQty"
            v-model.number="form.initialQty"
            type="number"
            min="0"
            step="1"
          />
        </div>

        <div v-else class="field">
          <label for="quantity">
            库存数量
            <span class="hint">（可选，留空则不改库存）</span>
          </label>
          <input
            id="quantity"
            v-model="quantityInput"
            type="number"
            min="0"
            step="1"
            placeholder="不修改"
          />
        </div>

        <div class="field">
          <label for="status">状态</label>
          <select id="status" v-model="form.status">
            <option value="ON">上架</option>
            <option value="OFF">下架</option>
          </select>
        </div>

        <div class="form-actions">
          <button class="btn btn-primary" type="submit" :disabled="saving || loadingMeta">
            {{ saving ? '保存中…' : '保存' }}
          </button>
          <router-link class="btn" to="/">取消</router-link>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  type Brand,
  type Category,
  type ProductStatus,
  createProduct,
  getProduct,
  listBrands,
  listCategories,
  stockOf,
  updateProduct,
} from '@/api/product'

const props = defineProps<{
  mode: 'create' | 'edit'
  id?: number
}>()

const router = useRouter()
const isEdit = computed(() => props.mode === 'edit')

const brands = ref<Brand[]>([])
const categories = ref<Category[]>([])
const loadingMeta = ref(false)
const saving = ref(false)
const error = ref('')
/** 编辑态：空字符串表示不改库存 */
const quantityInput = ref<string>('')

const form = reactive({
  name: '',
  brandId: 0,
  categoryId: 0,
  price: 0,
  initialQty: 0,
  status: 'ON' as ProductStatus,
})

async function loadMeta() {
  loadingMeta.value = true
  error.value = ''
  try {
    const [brandList, categoryList] = await Promise.all([listBrands(), listCategories()])
    brands.value = brandList
    categories.value = categoryList
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载品牌/类目失败'
  } finally {
    loadingMeta.value = false
  }
}

async function loadProduct(id: number) {
  error.value = ''
  try {
    const p = await getProduct(id)
    form.name = p.name
    form.brandId = p.brandId
    form.categoryId = p.categoryId
    form.price = p.price
    form.status = (p.status || 'ON') as ProductStatus
    const qty = stockOf(p)
    quantityInput.value = qty === undefined ? '' : String(qty)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载商品失败'
  }
}

async function onSubmit() {
  if (!form.name) {
    error.value = '请填写名称'
    return
  }
  if (!form.brandId || !form.categoryId) {
    error.value = '请选择品牌和类目'
    return
  }
  if (form.price < 0 || Number.isNaN(form.price)) {
    error.value = '价格无效'
    return
  }

  saving.value = true
  error.value = ''
  try {
    if (isEdit.value) {
      if (!props.id) throw new Error('缺少商品 ID')
      const payload: {
        name: string
        brandId: number
        categoryId: number
        price: number
        status: ProductStatus
        quantity?: number
      } = {
        name: form.name,
        brandId: form.brandId,
        categoryId: form.categoryId,
        price: form.price,
        status: form.status,
      }
      const raw = quantityInput.value.trim()
      if (raw !== '') {
        const qty = Number(raw)
        if (!Number.isInteger(qty) || qty < 0) {
          throw new Error('库存数量须为非负整数')
        }
        payload.quantity = qty
      }
      await updateProduct(props.id, payload)
    } else {
      await createProduct({
        name: form.name,
        brandId: form.brandId,
        categoryId: form.categoryId,
        price: form.price,
        status: form.status,
        initialQty: form.initialQty ?? 0,
      })
    }
    await router.push('/')
  } catch (e) {
    const msg = e instanceof Error ? e.message : '保存失败'
    error.value = msg
    window.alert(msg)
  } finally {
    saving.value = false
  }
}

watch(
  () => [props.mode, props.id] as const,
  async ([mode, id]) => {
    await loadMeta()
    if (mode === 'edit' && id) {
      await loadProduct(id)
    } else if (mode === 'create') {
      form.name = ''
      form.brandId = 0
      form.categoryId = 0
      form.price = 0
      form.initialQty = 0
      form.status = 'ON'
      quantityInput.value = ''
    }
  },
  { immediate: true },
)
</script>

