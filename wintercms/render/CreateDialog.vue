<template>
  <el-dialog
    :model-value="true"
    :title="WinterT('create')"
    width="560px"
    :close-on-click-modal="false"
    @close="emit('close')"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-position="top">
      <el-form-item :label="WinterT('path')" prop="path">
        <el-input v-model="form.path">
          <template #append>
            <el-button @click="choose">{{ WinterT('choose') }}</el-button>
          </template>
        </el-input>
      </el-form-item>
      <el-form-item :label="WinterT('php')" prop="phpBin">
        <el-select v-model="form.phpBin" :no-data-text="WinterT('noPhp')" class="w-full">
          <el-option v-for="p in phpList" :key="p.bin" :label="p.label" :value="p.bin" />
        </el-select>
      </el-form-item>
      <el-form-item :label="WinterT('domain')" prop="domain">
        <el-input v-model="form.domain" placeholder="mysite.test" />
      </el-form-item>
      <el-form-item :label="WinterT('composerFile')">
        <el-input v-model="form.composerFile" clearable>
          <template #append>
            <el-button @click="chooseComposer">{{ WinterT('choose') }}</el-button>
          </template>
        </el-input>
        <div class="text-xs text-zinc-500">{{ WinterT('composerHint') }}</div>
      </el-form-item>
      <el-form-item>
        <el-checkbox v-model="form.addSite">{{ WinterT('addSite') }}</el-checkbox>
      </el-form-item>
      <el-form-item>
        <el-checkbox v-model="form.mailpit">{{ WinterT('useMailpit') }}</el-checkbox>
      </el-form-item>
      <el-form-item :label="WinterT('adminLogin')" prop="adminLogin">
        <el-input v-model="form.adminLogin" />
      </el-form-item>
      <el-form-item :label="WinterT('adminEmail')" prop="adminEmail">
        <el-input v-model="form.adminEmail" />
      </el-form-item>
      <el-form-item :label="WinterT('adminPassword')" prop="adminPassword">
        <el-input v-model="form.adminPassword" type="password" show-password />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="emit('close')">{{ WinterT('cancel') }}</el-button>
      <el-button type="primary" @click="submit">{{ WinterT('start') }}</el-button>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
  import { reactive, ref } from 'vue'
  import type { FormInstance, FormRules } from 'element-plus'
  import { dialog } from '@/util/NodeFn'
  import { DOMAIN_PATTERN, LOGIN_PATTERN } from '../shared'
  import type { PhpChoice } from './php'
  import { WinterT } from './lang'

  const props = defineProps<{ phpList: PhpChoice[] }>()
  const emit = defineEmits<{ close: []; create: [form: any] }>()
  const formRef = ref<FormInstance>()
  const form = reactive({
    path: '',
    phpBin: props.phpList[0]?.bin ?? '',
    domain: '',
    addSite: true,
    adminLogin: 'admin',
    adminEmail: '',
    adminPassword: '',
    composerFile: '',
    mailpit: true
  })
  const rule = (extra: Record<string, unknown> = {}) => [
    { required: true, message: WinterT('required'), trigger: 'blur', ...extra }
  ]
  const rules: FormRules = {
    path: rule(),
    phpBin: rule(),
    domain: rule({ pattern: DOMAIN_PATTERN }),
    adminLogin: rule({ pattern: LOGIN_PATTERN }),
    adminEmail: rule({ type: 'email' }),
    adminPassword: rule({ min: 8 })
  }
  const choose = async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory']
    })
    if (!result.canceled && result.filePaths[0]) form.path = result.filePaths[0]
  }
  const chooseComposer = async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'composer.json', extensions: ['json'] }]
    })
    if (!result.canceled && result.filePaths[0]) form.composerFile = result.filePaths[0]
  }
  const submit = async () => {
    if (await formRef.value?.validate().catch(() => false)) emit('create', { ...form })
  }
</script>
