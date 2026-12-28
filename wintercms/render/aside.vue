<template>
  <li
    v-if="showItem !== false"
    :class="['non-draggable', { active: currentPage === '/wintercms' }]"
    @click="nav"
  >
    <div class="left">
      <div class="icon-block">
        <yb-icon :svg="import('./wintercms.svg?raw')" style="padding: 6px" width="30" height="30" />
      </div>
      <span class="title">Winter CMS</span>
    </div>
  </li>
</template>

<script lang="ts" setup>
  import { AsideSetup } from '@/core/ASide'
  import type { AllAppModule } from '@/core/type'

  const { showItem, currentPage, nav } = AsideSetup('wintercms' as AllAppModule)
</script>
