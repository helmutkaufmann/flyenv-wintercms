<template>
  <div class="soft-index-panel main-right-panel wintercms-page">
    <div class="flex flex-shrink-0 items-center justify-between gap-4 py-3">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold">Winter CMS</h2>
        <p class="text-sm text-zinc-500">{{ WinterT('subtitle') }}</p>
      </div>
      <div class="flex flex-shrink-0">
        <el-button :disabled="state.running" @click="addExisting">{{
          WinterT('addExisting')
        }}</el-button>
        <el-button type="primary" :disabled="state.running" @click="creating = true">{{
          WinterT('create')
        }}</el-button>
      </div>
    </div>

    <div class="main-block">
      <el-scrollbar>
        <el-empty v-if="state.loaded && !state.instances.length" :description="WinterT('empty')" />
        <el-card v-for="item in state.instances" :key="item.id" class="mb-3">
          <div class="break-all font-semibold">{{ item.path }}</div>
          <el-select
            v-model="item.phpBin"
            class="my-2 w-full"
            :no-data-text="WinterT('noPhp')"
            @change="save"
          >
            <el-option v-for="p in phpList" :key="p.bin" :label="p.label" :value="p.bin" />
          </el-select>
          <div class="flex flex-wrap gap-y-2">
            <el-button
              v-for="action in actions"
              :key="action"
              size="small"
              :disabled="state.running || !item.phpBin"
              @click="act(item, action)"
              >{{ WinterT(action) }}</el-button
            >
            <el-button size="small" :disabled="state.running" @click="remove(item)">{{
              WinterT('remove')
            }}</el-button>
          </div>
        </el-card>
        <template v-if="state.output">
          <div class="my-2 font-semibold">{{ WinterT('output') }}</div>
          <pre class="whitespace-pre-wrap break-all text-xs">{{ state.output }}</pre>
        </template>
      </el-scrollbar>
    </div>

    <el-dialog
      :model-value="!!restoring"
      :title="WinterT('restore')"
      width="480px"
      @close="restoring = undefined"
    >
      <p class="mb-3 break-all">{{ WinterT('restoreConfirm', { path: restoring?.path ?? '' }) }}</p>
      <el-select v-model="backupName" class="w-full" :no-data-text="WinterT('noBackups')">
        <el-option v-for="name in backups" :key="name" :label="name" :value="name" />
      </el-select>
      <template #footer>
        <el-button @click="restoring = undefined">{{ WinterT('cancel') }}</el-button>
        <el-button type="danger" :disabled="!backupName" @click="restore">{{
          WinterT('restore')
        }}</el-button>
      </template>
    </el-dialog>

    <CopyDialog
      v-if="copying"
      :source="copying.source"
      :contents="copying.contents"
      @close="copying = undefined"
      @copy="copy"
    />

    <CreateDialog v-if="creating" :php-list="phpList" @close="creating = false" @create="create" />
  </div>
</template>

<script lang="ts" setup>
  import { onMounted, ref } from 'vue'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import { dialog } from '@/util/NodeFn'
  import {
    DOMAIN_PATTERN,
    PACKAGE_PATTERN,
    type InstanceInfo,
    type WinterInstance
  } from '../shared'
  import CreateDialog from './CreateDialog.vue'
  import CopyDialog from './CopyDialog.vue'
  import type { CopyRequest, ProjectContents } from '../shared'
  import { addFlyEnvSite, call, errorText, load, save, state } from './manager'
  import { usePhpList } from './php'
  import { WinterT } from './lang'

  const actions = [
    'info',
    'migrate',
    'cacheClear',
    'backup',
    'restore',
    'update',
    'require',
    'import',
    'copy',
    'mailpit',
    'site'
  ] as const
  const creating = ref(false)
  const copying = ref<{ item: WinterInstance; source: string; contents: ProjectContents }>()
  const restoring = ref<WinterInstance>()
  const backups = ref<string[]>([])
  const backupName = ref('')
  const phpList = usePhpList()
  onMounted(load)

  const exclusive = async (work: () => Promise<void>) => {
    if (state.running) return
    state.running = true
    state.output = ''
    try {
      await work()
    } catch (error) {
      ElMessage.error({ message: errorText(error).slice(0, 600), duration: 8000 })
      state.output += `\n${errorText(error)}`
    } finally {
      state.running = false
    }
  }

  const remember = async (path: string, phpBin: string) => {
    if (!state.instances.some((i) => i.path === path)) {
      state.instances.push({ id: crypto.randomUUID(), path, phpBin })
      await save()
    }
  }

  const addExisting = async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    const path = result.filePaths?.[0]
    if (result.canceled || !path) return
    await exclusive(async () => {
      if (!(await call<boolean>('check', path))) throw new Error('notWinterProject')
      await remember(path, phpList.value[0]?.bin ?? '')
    })
  }

  const create = async (form: any) => {
    creating.value = false
    await exclusive(async () => {
      const { path, phpBin, domain, addSite, adminLogin, adminEmail, adminPassword } = form
      const composerFile = form.composerFile || undefined
      const mailpit = !!form.mailpit
      const url = `http://${domain}`
      await call('create', {
        path,
        phpBin,
        url,
        adminLogin,
        adminEmail,
        adminPassword,
        composerFile,
        mailpit
      })
      await remember(path, phpBin)
      if (addSite) {
        try {
          const num = phpList.value.find((p) => p.bin === phpBin)?.num
          await addFlyEnvSite(domain, `${path}/public`, num)
          ElMessage.success(WinterT('siteHint'))
        } catch (error) {
          ElMessage.warning(WinterT('siteFailed', { message: errorText(error) }))
        }
      } else ElMessage.success(WinterT('done'))
    })
  }

  const act = async (item: WinterInstance, action: (typeof actions)[number]) => {
    let arg: string | undefined
    try {
      if (action === 'update') {
        await ElMessageBox.confirm(WinterT('updateConfirm', { path: item.path }), {
          type: 'warning'
        })
      }
      if (action === 'require') {
        const result = await ElMessageBox.prompt(WinterT('packagePrompt'), {
          inputPattern: PACKAGE_PATTERN,
          inputErrorMessage: WinterT('required')
        })
        arg = result.value.trim()
      }
      if (action === 'import') {
        const result = await dialog.showOpenDialog({
          properties: ['openFile'],
          filters: [{ name: 'composer.json', extensions: ['json'] }]
        })
        arg = result.filePaths?.[0]
        if (result.canceled || !arg) return
        await ElMessageBox.confirm(WinterT('importConfirm', { file: arg, path: item.path }), {
          type: 'warning'
        })
      }
      if (action === 'mailpit') {
        await ElMessageBox.confirm(WinterT('mailpitConfirm', { path: item.path }), {
          type: 'warning'
        })
      }
    } catch {
      return
    }
    if (action === 'restore') {
      restoring.value = item
      backups.value = await call<string[]>('backups', item.path)
      backupName.value = backups.value[0] ?? ''
      return
    }
    if (action === 'site') return createSite(item)
    if (action === 'copy') {
      const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
      const source = result.filePaths?.[0]
      if (result.canceled || !source) return
      await exclusive(async () => {
        const contents = await call<ProjectContents>('contents', item.phpBin, source)
        copying.value = { item, source, contents }
      })
      return
    }
    await exclusive(async () => {
      if (action === 'info') {
        const info = await call<InstanceInfo>('info', item.phpBin, item.path)
        state.output = [
          `${WinterT('version')}: ${info.winterVersion}`,
          `${WinterT('database')}: ${info.database}`,
          `${WinterT('plugins')}:`,
          ...info.plugins.map((p) => `  ${p}`)
        ].join('\n')
        return
      }
      await call('action', action, item.phpBin, item.path, arg)
      ElMessage.success(WinterT('done'))
    })
  }

  const copy = async (request: CopyRequest) => {
    const { item } = copying.value!
    copying.value = undefined
    await exclusive(async () => {
      await call('action', 'copy', item.phpBin, item.path, JSON.stringify(request))
      ElMessage.success(WinterT('done'))
    })
  }

  const restore = async () => {
    const item = restoring.value!
    const name = backupName.value
    restoring.value = undefined
    await exclusive(async () => {
      await call('action', 'restore', item.phpBin, item.path, name)
      ElMessage.success(WinterT('done'))
    })
  }

  const createSite = async (item: WinterInstance) => {
    let domain = ''
    try {
      const result = await ElMessageBox.prompt(WinterT('sitePrompt'), {
        inputPattern: DOMAIN_PATTERN,
        inputErrorMessage: WinterT('required')
      })
      domain = result.value.trim()
    } catch {
      return
    }
    await exclusive(async () => {
      await call('mirror', item.phpBin, item.path)
      const num = phpList.value.find((p) => p.bin === item.phpBin)?.num
      await addFlyEnvSite(domain, `${item.path}/public`, num)
      ElMessage.success(WinterT('siteHint'))
    })
  }

  const remove = async (item: WinterInstance) => {
    try {
      await ElMessageBox.confirm(WinterT('removeConfirm', { path: item.path }), { type: 'warning' })
    } catch {
      return
    }
    state.instances = state.instances.filter((i) => i.id !== item.id)
    await save()
  }
</script>

<style scoped>
  .wintercms-page > .main-block {
    min-height: 0;
  }
</style>
