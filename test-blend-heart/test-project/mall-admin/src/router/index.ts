import { createRouter, createWebHistory } from 'vue-router'
import ProductList from '@/views/ProductList.vue'
import ProductForm from '@/views/ProductForm.vue'
import BrandList from '@/views/BrandList.vue'
import CategoryList from '@/views/CategoryList.vue'
import TestPage from '@/views/TestPage.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'product-list',
      component: ProductList,
    },
    {
      path: '/products/new',
      name: 'product-create',
      component: ProductForm,
      props: { mode: 'create' },
    },
    {
      path: '/products/:id/edit',
      name: 'product-edit',
      component: ProductForm,
      props: (route) => ({
        mode: 'edit',
        id: Number(route.params.id),
      }),
    },
    {
      path: '/brands',
      name: 'brand-list',
      component: BrandList,
    },
    {
      path: '/categories',
      name: 'category-list',
      component: CategoryList,
    },
    {
      path: '/test',
      name: 'test',
      component: TestPage,
    },
  ],
})

export default router
