<template>
  <div class="shell">
    <aside class="sidebar">
      <div class="sidebar-brand">
        <div class="sidebar-title">商城后管</div>
        <div class="sidebar-sub">storeweb-test</div>
      </div>
      <nav class="menu">
        <div class="menu-group">商品中心</div>
        <router-link
          class="menu-item"
          to="/"
          :class="{ active: route.path === '/' || route.path.startsWith('/products') }"
        >
          商品管理
        </router-link>
        <div class="menu-group">基础数据</div>
        <router-link
          class="menu-item"
          to="/brands"
          :class="{ active: route.path.startsWith('/brands') }"
        >
          品牌
        </router-link>
        <router-link
          class="menu-item"
          to="/categories"
          :class="{ active: route.path.startsWith('/categories') }"
        >
          类目
        </router-link>
        <div class="menu-group">工具</div>
        <router-link
          class="menu-item"
          to="/test"
          :class="{ active: route.path === '/test' }"
        >
          连通测试
        </router-link>
      </nav>
    </aside>
    <div class="main">
      <header class="topbar">
        <span class="crumb">{{ crumb }}</span>
      </header>
      <main class="content">
        <router-view />
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

const route = useRoute()

const crumb = computed(() => {
  if (route.path.startsWith('/brands')) return '基础数据 / 品牌'
  if (route.path.startsWith('/categories')) return '基础数据 / 类目'
  if (route.path === '/test') return '工具 / 连通测试'
  if (route.path === '/products/new') return '商品中心 / 新建商品'
  if (route.path.includes('/edit')) return '商品中心 / 编辑商品'
  return '商品中心 / 商品管理'
})
</script>

