<template>
  <el-dialog :model-value="true" :title="WinterT('copy')" width="560px" @close="emit('close')">
    <p class="mb-3 break-all">{{ source }}</p>
    <el-form label-position="top">
      <el-form-item :label="WinterT('themes')">
        <el-checkbox-group v-model="themes">
          <el-checkbox v-for="t in contents.themes" :key="t" :value="t" :label="t" />
        </el-checkbox-group>
      </el-form-item>
      <el-form-item v-if="themes.length">
        <el-checkbox v-model="themeOnly">{{ WinterT('themeOnly') }}</el-checkbox>
      </el-form-item>
      <el-form-item v-if="themes.length" :label="WinterT('activate')">
        <el-select v-model="activate" clearable class="w-full">
          <el-option v-for="t in themes" :key="t" :value="t" :label="t" />
        </el-select>
      </el-form-item>
      <el-form-item :label="WinterT('plugins')">
        <el-checkbox-group v-model="plugins">
          <el-checkbox v-for="p in contents.plugins" :key="p" :value="p" :label="p" />
        </el-checkbox-group>
      </el-form-item>
      <el-form-item v-if="contents.media">
        <el-checkbox v-model="media">{{ WinterT('media') }}</el-checkbox>
      </el-form-item>
    </el-form>
    <p class="text-xs text-zinc-500">{{ WinterT('copyHint') }}</p>
    <template #footer>
      <el-button @click="emit('close')">{{ WinterT('cancel') }}</el-button>
      <el-button
        type="primary"
        :disabled="!themes.length && !plugins.length && !media"
        @click="submit"
        >{{ WinterT('copy') }}</el-button
      >
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
  import { ref, watch } from 'vue'
  import type { CopyRequest, ProjectContents } from '../shared'
  import { WinterT } from './lang'

  const props = defineProps<{ source: string; contents: ProjectContents }>()
  const emit = defineEmits<{ close: []; copy: [request: CopyRequest] }>()
  const themes = ref<string[]>([...props.contents.themes])
  const plugins = ref<string[]>([...props.contents.plugins])
  const media = ref(false)
  const themeOnly = ref(true)
  const activate = ref(props.contents.activeTheme ?? '')
  watch(themes, (list) => {
    if (!list.includes(activate.value)) activate.value = ''
  })
  const submit = () =>
    emit('copy', {
      source: props.source,
      themes: [...themes.value],
      plugins: [...plugins.value],
      media: media.value,
      activate: activate.value || undefined,
      themeOnly: themeOnly.value
    })
</script>
