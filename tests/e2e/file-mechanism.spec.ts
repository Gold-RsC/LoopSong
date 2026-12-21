import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { disableFileSystemAccess } from './helpers'

interface SampleProjectOptions {
  name?: string
  blockCount?: number
}

function makeSampleProject(options: SampleProjectOptions = {}) {
  const name = options.name ?? '文件测试工程'
  const blocks = [
    {
      id: 'src',
      type: 'constant',
      name: '常量 1',
      position: { x: 60, y: 140 },
      params: { value: 1 },
    },
    {
      id: 'gain',
      type: 'gain',
      name: '增益',
      position: { x: 300, y: 140 },
      params: { k: 2 },
    },
  ]
  for (let index = 2; index < (options.blockCount ?? 2); index += 1) {
    blocks.push({
      id: `extra-${index}`,
      type: 'constant',
      name: `常量 ${index + 1}`,
      position: { x: 60 + index * 180, y: 320 },
      params: { value: index + 1 },
    })
  }
  return {
    version: 1,
    meta: {
      name,
      createdAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z',
    },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections: [
      {
        id: 'c1',
        from: { blockId: 'src', port: 'v' },
        to: { blockId: 'gain', port: 'u' },
      },
    ],
    components: [],
    functionModules: [],
    functionInstances: [],
  }
}

interface MockFsaHandleSnapshot {
  name: string
  content: string
  lastModified: number
}

interface MockFsaState {
  openCalls: number
  saveCalls: number
  denyWrite: boolean
  nextSaveName: string | null
  handles: Array<{ name: string; _content: string; _lastModified: number }>
}

type MockFsaWindow = Window & { __mockFsa?: MockFsaState }

async function installMockFsa(
  page: Page,
  options: { initialFileName?: string; initialContent?: string } = {},
): Promise<void> {
  await page.addInitScript(
    (seed) => {
      class MockFileHandle {
        kind = 'file'
        name: string
        _content: string
        _lastModified: number

        constructor(name: string, content: string, lastModified: number) {
          this.name = name
          this._content = content
          this._lastModified = lastModified
        }

        async getFile(): Promise<File> {
          return new File([this._content], this.name, {
            type: 'application/json',
            lastModified: this._lastModified,
          })
        }

        async createWritable() {
          let chunks = ''
          return {
            write: async (data: string | Blob | BufferSource) => {
              if (typeof data === 'string') {
                chunks += data
              } else if (data instanceof Blob) {
                chunks += await data.text()
              }
            },
            close: async () => {
              this._content = chunks
              this._lastModified = Date.now() + 1
            },
            abort: async () => {},
          }
        }

        async queryPermission() {
          return state.denyWrite ? 'denied' : 'granted'
        }

        async requestPermission() {
          return state.denyWrite ? 'denied' : 'granted'
        }
      }

      const state: MockFsaState & {
        openHandle: MockFileHandle | null
        saveHandle: MockFileHandle | null
      } = {
        openCalls: 0,
        saveCalls: 0,
        denyWrite: false,
        nextSaveName: null,
        handles: [],
        openHandle: null,
        saveHandle: null,
      }
      if (typeof seed.initialFileName === 'string' && typeof seed.initialContent === 'string') {
        const handle = new MockFileHandle(
          seed.initialFileName,
          seed.initialContent,
          1_700_000_000_000,
        )
        state.openHandle = handle
        state.handles.push(handle)
      }
      Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true })
      const pickerWindow = window as unknown as Window & {
        showOpenFilePicker: (options?: unknown) => Promise<MockFileHandle[]>
        showSaveFilePicker: (options?: { suggestedName?: string }) => Promise<MockFileHandle>
      }
      pickerWindow.showOpenFilePicker = async () => {
        state.openCalls += 1
        if (!state.openHandle) {
          const error = new Error('canceled')
          error.name = 'AbortError'
          throw error
        }
        return [state.openHandle]
      }
      pickerWindow.showSaveFilePicker = async (pickerOptions) => {
        state.saveCalls += 1
        if (state.nextSaveName) {
          const handle = new MockFileHandle(state.nextSaveName, '', Date.now())
          state.saveHandle = handle
          state.handles.push(handle)
          state.nextSaveName = null
          return handle
        }
        if (state.saveHandle) {
          return state.saveHandle
        }
        const handle = new MockFileHandle(
          pickerOptions?.suggestedName ?? 'saved.json',
          '',
          Date.now(),
        )
        state.saveHandle = handle
        state.handles.push(handle)
        return handle
      }
      ;(window as MockFsaWindow).__mockFsa = state
    },
    {
      initialFileName: options.initialFileName ?? null,
      initialContent: options.initialContent ?? null,
    },
  )
}

async function readMockHandles(page: Page): Promise<MockFsaHandleSnapshot[]> {
  return page.evaluate(() => {
    const state = (window as MockFsaWindow).__mockFsa
    return (state?.handles ?? []).map((handle) => ({
      name: handle.name,
      content: handle._content,
      lastModified: handle._lastModified,
    }))
  })
}

async function openFileViaMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: '文件', exact: true }).click()
  await page.getByRole('menuitem', { name: /打开工程/ }).click()
}

async function openFileViaInput(page: Page, name: string, content: string): Promise<void> {
  await page.locator('[data-testid="project-file-input"]').setInputFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(content, 'utf8'),
  })
}

async function loadSample(page: Page, project = makeSampleProject()): Promise<void> {
  await page.goto('/')
  await openFileViaInput(page, 'sample.json', JSON.stringify(project))
  await expect(page.locator('.react-flow__node')).toHaveCount(project.blocks.length)
}

test.describe('工程文件机制 P0', () => {
  test('不支持文件系统 API 时保存下载副本、另存为可用、BOM 可打开且撤销回干净', async ({
    page,
  }, testInfo) => {
    await disableFileSystemAccess(page)
    const project = makeSampleProject()
    const bomContent = `\uFEFF${JSON.stringify(project, null, 2)}`
    await loadSample(page, project)
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)

    // 重新打开带 BOM 的 JSON
    await page.goto('/')
    await openFileViaInput(page, 'bom.json', bomContent)
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)

    // 编辑变脏 → 撤销回已保存内容后恢复干净
    await page.locator('.flow-node[data-block-id="gain"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()
    await expect(page).toHaveTitle(/^● 文件测试工程 — LoopSong$/)
    await page.keyboard.press('Control+z')
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)
    await expect(page).toHaveTitle(/^文件测试工程 — LoopSong$/)

    // 保存：降级为下载副本，并更新 updatedAt
    await page.locator('.flow-node[data-block-id="gain"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: /^保存/ }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe('bom.json')
    const savedPath = testInfo.outputPath('bom-saved.json')
    await download.saveAs(savedPath)
    const saved = JSON.parse(await readFile(savedPath, 'utf8')) as {
      meta: { updatedAt: string }
      blocks: unknown[]
    }
    expect(saved.meta.updatedAt).not.toBe('2026-12-17T00:00:00.000Z')
    expect(saved.blocks).toHaveLength(3)
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)
    await expect(page.locator('.notice-bar')).toContainText('已下载工程副本')

    // 另存为也走下载降级
    const saveAsPromise = page.waitForEvent('download')
    await page.keyboard.press('Control+Shift+S')
    const saveAsDownload = await saveAsPromise
    expect(saveAsDownload.suggestedFilename()).toBe('bom.json')

    // 拒绝非 JSON 文件，当前工程保持不变
    await openFileViaInput(
      page,
      'notes.txt',
      JSON.stringify(makeSampleProject({ name: '不应载入' })),
    )
    await expect(page.locator('.notice-bar')).toContainText('仅支持打开 .json 工程文件')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
  })

  test('文件系统 API 可用时 Ctrl+S 写回原文件、另存为切换绑定且失败保持未保存', async ({
    page,
  }) => {
    const project = makeSampleProject()
    await installMockFsa(page, {
      initialFileName: 'mock-project.json',
      initialContent: JSON.stringify(project, null, 2),
    })
    await page.goto('/')
    await openFileViaMenu(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)
    await expect(page.locator('.toolbar-project')).toHaveAttribute(
      'title',
      /已保存到 mock-project\.json/,
    )

    const downloads: string[] = []
    page.on('download', (download) => downloads.push(download.suggestedFilename()))

    // 编辑后 Ctrl+S：写回同一句柄，不弹保存选择器、不触发下载
    await page.locator('.flow-node[data-block-id="gain"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()
    await page.keyboard.press('Control+s')
    await expect(page.locator('.notice-bar')).toContainText('已保存到「mock-project.json」')
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)
    const afterFirstSave = await readMockHandles(page)
    expect(afterFirstSave[0]?.name).toBe('mock-project.json')
    expect(JSON.parse(afterFirstSave[0]!.content).blocks).toHaveLength(3)
    expect(afterFirstSave[0]!.lastModified).not.toBe(1_700_000_000_000)
    expect(downloads).toHaveLength(0)
    let state = await page.evaluate(() => {
      const mock = (window as MockFsaWindow).__mockFsa
      return { openCalls: mock?.openCalls, saveCalls: mock?.saveCalls }
    })
    expect(state.openCalls).toBe(1)
    expect(state.saveCalls).toBe(0)

    // 另存为：切换绑定到新文件
    await page.evaluate(() => {
      const mock = (window as MockFsaWindow).__mockFsa
      if (mock) {
        mock.nextSaveName = 'renamed.json'
      }
    })
    await page.keyboard.press('Control+Shift+S')
    await expect(page.locator('.notice-bar')).toContainText('已另存为「renamed.json」')
    await page.locator('.flow-node[data-block-id="gain"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(4)
    await page.keyboard.press('Control+s')
    await expect(page.locator('.notice-bar')).toContainText('已保存到「renamed.json」')
    const afterSecondSave = await readMockHandles(page)
    expect(JSON.parse(afterSecondSave[0]!.content).blocks).toHaveLength(3)
    expect(JSON.parse(afterSecondSave[1]!.content).blocks).toHaveLength(4)
    state = await page.evaluate(() => {
      const mock = (window as MockFsaWindow).__mockFsa
      return { openCalls: mock?.openCalls, saveCalls: mock?.saveCalls }
    })
    expect(state.saveCalls).toBe(1)

    // 权限被拒：保存失败并保持未保存修改
    await page.evaluate(() => {
      const mock = (window as MockFsaWindow).__mockFsa
      if (mock) {
        mock.denyWrite = true
      }
    })
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(5)
    await page.keyboard.press('Control+s')
    await expect(page.locator('.notice-bar')).toContainText('没有写入该文件的权限')
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()
    await page.evaluate(() => {
      const mock = (window as MockFsaWindow).__mockFsa
      if (mock) {
        mock.denyWrite = false
      }
    })
    await page.keyboard.press('Control+s')
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)
    const afterRetry = await readMockHandles(page)
    expect(JSON.parse(afterRetry[1]!.content).blocks).toHaveLength(5)
    expect(downloads).toHaveLength(0)
  })

  test('未保存守卫覆盖新建、打开、示例，示例与教程载入后为干净状态', async ({ page }) => {
    await loadSample(page)
    await page.locator('.flow-node[data-block-id="gain"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()

    // 新建：取消保留，不保存则清空
    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: '新建工程', exact: true }).click()
    const guard = page.getByTestId('unsaved-dialog')
    await expect(guard).toBeVisible()
    await expect(guard).toContainText('未保存修改')
    await guard.getByRole('button', { name: '取消', exact: true }).click()
    await expect(guard).toBeHidden()
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()

    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: '新建工程', exact: true }).click()
    await page
      .getByTestId('unsaved-dialog')
      .getByRole('button', { name: '不保存', exact: true })
      .click()
    await expect(page.locator('.react-flow__node')).toHaveCount(0)
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)

    // 打开新文件：取消保留当前工程，不保存才替换
    await openFileViaInput(
      page,
      'first.json',
      JSON.stringify(makeSampleProject({ name: '第一个' })),
    )
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await page.locator('.flow-node[data-block-id="gain"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'second.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(makeSampleProject({ name: '第二个' })), 'utf8'),
    })
    await expect(page.getByTestId('unsaved-dialog')).toBeVisible()
    await page
      .getByTestId('unsaved-dialog')
      .getByRole('button', { name: '取消', exact: true })
      .click()
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(page.locator('.toolbar-project-name')).toHaveText('第一个')
    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'second.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(makeSampleProject({ name: '第二个' })), 'utf8'),
    })
    await page
      .getByTestId('unsaved-dialog')
      .getByRole('button', { name: '不保存', exact: true })
      .click()
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await expect(page.locator('.toolbar-project-name')).toHaveText('第二个')
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)

    // 载入示例：干净工程直接载入，不出现未保存圆点
    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: '打开示例库', exact: true }).click()
    await page.getByRole('button', { name: '载入 单相逆变器 VCM 闭环', exact: true }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(10)
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)

    // 教程演示工程载入后同样为干净状态
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '新手教程', exact: true }).click()
    const card = page.locator('[data-testid="tutorial-card"]')
    await expect(card).toBeVisible()
    await card.locator('.tutorial-chapters').getByRole('button', { name: '触发与作用域' }).click()
    await expect(page.locator('.flow-node[data-block-id="condition"]')).toBeVisible()
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(card).toBeHidden()
  })
})

test.describe('工程文件机制 P1', () => {
  test('自动草稿在刷新后恢复、保留历史备份并可回滚与丢弃', async ({ page }) => {
    await disableFileSystemAccess(page)
    await loadSample(page)
    page.on('dialog', (dialog) => void dialog.accept())

    await page.locator('.flow-node[data-block-id="src"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await page.waitForTimeout(1400)

    await page.locator('.flow-node[data-block-id="gain"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(4)
    await page.waitForTimeout(1400)
    await expect(page.getByTestId('draft-recovery-banner')).toHaveCount(0)

    await page.reload()
    const banner = page.getByTestId('draft-recovery-banner')
    await expect(banner).toBeVisible()
    await expect(banner).toContainText('文件测试工程')
    await page.getByTestId('restore-draft').click()
    await expect(page.locator('.react-flow__node')).toHaveCount(4)
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()
    await expect(banner).toHaveCount(0)

    // 从文件菜单打开草稿与备份，回滚到上一版自动备份（3 个节点）
    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: '恢复草稿与备份…', exact: true }).click()
    const dialog = page.getByTestId('draft-recovery-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.draft-recovery-item')).toHaveCount(2)
    const backupItem = dialog
      .locator('.draft-recovery-item')
      .filter({ hasText: '自动备份' })
      .first()
    await backupItem.getByRole('button', { name: '恢复此备份' }).click()
    await expect(page.getByTestId('unsaved-dialog')).toBeVisible()
    await page
      .getByTestId('unsaved-dialog')
      .getByRole('button', { name: '不保存', exact: true })
      .click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()
    await expect(page.locator('.notice-bar')).toContainText('已恢复自动备份')

    // 再次刷新出现恢复提示；点击丢弃后草稿清除
    await page.reload()
    await expect(banner).toBeVisible()
    await page.getByTestId('discard-draft').click()
    await expect(banner).toHaveCount(0)
    await expect(page.locator('.react-flow__node')).toHaveCount(0)
    await page.reload()
    await expect(page.locator('.react-flow__node')).toHaveCount(0)
    await expect(banner).toHaveCount(0)
  })

  test('最近工程持久化、空画布入口与系统设置本地数据管理', async ({ page }) => {
    await disableFileSystemAccess(page)
    await page.goto('/')

    // 空画布卡片应居中于画布而不是被 React Flow 挤到一侧
    const empty = page.locator('.canvas-empty')
    const canvasBox = await page.locator('.canvas').boundingBox()
    const emptyBox = await empty.boundingBox()
    expect(canvasBox).not.toBeNull()
    expect(emptyBox).not.toBeNull()
    expect(
      Math.abs(emptyBox!.x + emptyBox!.width / 2 - (canvasBox!.x + canvasBox!.width / 2)),
    ).toBeLessThan(6)
    expect(
      Math.abs(emptyBox!.y + emptyBox!.height / 2 - (canvasBox!.y + canvasBox!.height / 2)),
    ).toBeLessThan(6)

    // 空画布快捷入口
    await expect(empty.getByRole('button', { name: '打开工程', exact: true })).toBeVisible()
    await expect(empty.getByRole('button', { name: '打开示例库', exact: true })).toBeVisible()
    await empty.getByRole('button', { name: '打开示例库', exact: true }).click()
    const exampleDialog = page.locator('.example-library')
    await expect(exampleDialog).toBeVisible()
    await exampleDialog.locator('.modal-footer').getByRole('button', { name: '关闭' }).click()
    await expect(exampleDialog).toBeHidden()

    await openFileViaInput(
      page,
      'first.json',
      JSON.stringify(makeSampleProject({ name: '第一个工程' })),
    )
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await page.waitForTimeout(150)
    await openFileViaInput(
      page,
      'second.json',
      JSON.stringify(makeSampleProject({ name: '第二个工程' })),
    )
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await page.waitForTimeout(200)

    // 文件菜单最近工程默认折叠，点击后展开
    await page.getByRole('button', { name: '文件', exact: true }).click()
    const recentToggle = page.getByRole('menuitem', { name: '最近工程', exact: true })
    await expect(recentToggle).toBeVisible()
    await expect(recentToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByRole('menuitem', { name: /第一个工程|第二个工程/ })).toHaveCount(0)
    await recentToggle.click()
    await expect(recentToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('menuitem', { name: /第一个工程/ })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /第二个工程/ })).toBeVisible()
    await page.keyboard.press('Escape')

    // 新建空工程后，空画布显示最近工程快捷入口并可直接载入
    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: '新建工程', exact: true }).click()
    const newConfirm = page.getByRole('dialog', { name: '新建工程' })
    await newConfirm.getByRole('button', { name: '新建空白工程', exact: true }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(0)
    const emptyRecent = page.getByTestId('empty-recent-projects')
    await expect(emptyRecent).toBeVisible()
    const actionsBox = await page.locator('.canvas-empty-actions').boundingBox()
    const recentBox = await emptyRecent.boundingBox()
    expect(actionsBox).not.toBeNull()
    expect(recentBox).not.toBeNull()
    expect(recentBox!.y - (actionsBox!.y + actionsBox!.height)).toBeGreaterThanOrEqual(8)
    await emptyRecent.getByRole('button', { name: '第一个工程' }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await expect(page.locator('.toolbar-project-name')).toHaveText('第一个工程')
    await expect(page.locator('.notice-bar')).toContainText('已从本地副本打开')

    // 未保存时从最近工程打开走守卫
    await page.locator('.flow-node[data-block-id="gain"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: '最近工程', exact: true }).click()
    await page.getByRole('menuitem', { name: /第二个工程/ }).click()
    const guard = page.getByTestId('unsaved-dialog')
    await expect(guard).toBeVisible()
    await guard.getByRole('button', { name: '取消', exact: true }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: '最近工程', exact: true }).click()
    await page.getByRole('menuitem', { name: /第二个工程/ }).click()
    await page
      .getByTestId('unsaved-dialog')
      .getByRole('button', { name: '不保存', exact: true })
      .click()
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await expect(page.locator('.toolbar-project-name')).toHaveText('第二个工程')
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)

    // 刷新后最近记录保留在 IndexedDB，文件菜单可展开并打开
    await page.reload()
    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: '最近工程', exact: true }).click()
    await expect(page.getByRole('menuitem', { name: /第一个工程/ })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /第二个工程/ })).toBeVisible()
    await page.getByRole('menuitem', { name: /第一个工程/ }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await page.locator('.flow-node[data-block-id="gain"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await page.waitForTimeout(1400)

    // 最近工程与恢复草稿与备份相邻放在打开工程区域
    await page.getByRole('button', { name: '文件', exact: true }).click()
    const recentEntry = page.getByRole('menuitem', { name: '最近工程', exact: true })
    const draftRecoveryEntry = page.getByRole('menuitem', { name: '恢复草稿与备份…', exact: true })
    await expect(recentEntry).toBeVisible()
    await expect(draftRecoveryEntry).toBeVisible()
    const recentEntryBox = await recentEntry.boundingBox()
    const draftRecoveryBox = await draftRecoveryEntry.boundingBox()
    expect(recentEntryBox).not.toBeNull()
    expect(draftRecoveryBox).not.toBeNull()
    expect(draftRecoveryBox!.y).toBeGreaterThan(recentEntryBox!.y)
    await page.keyboard.press('Escape')

    // 系统设置：自动草稿开关、本地数据摘要与清除确认
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
    const settings = page.getByRole('dialog', { name: '系统设置' })
    const summary = settings.getByTestId('local-data-summary')
    await expect(summary).toContainText('最近工程 2 条')
    await expect(summary).toContainText('有当前草稿')
    const draftToggle = settings.getByTestId('auto-draft-toggle')
    await expect(draftToggle).toHaveAttribute('aria-pressed', 'true')
    await draftToggle.click()
    await settings.getByRole('button', { name: '应用', exact: true }).click()
    expect(await page.evaluate(() => localStorage.getItem('loopsong.autoDraftEnabled'))).toBe(
      'false',
    )

    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
    const settingsAgain = page.getByRole('dialog', { name: '系统设置' })
    await settingsAgain.getByTestId('clear-recent-projects').click()
    await expect(settingsAgain.getByTestId('confirm-clear-local-data')).toBeVisible()
    await settingsAgain.getByTestId('confirm-clear-local-data').click()
    await expect(settingsAgain.getByTestId('local-data-summary')).toContainText('最近工程 0 条')
    await settingsAgain.getByTestId('clear-draft-data').click()
    await settingsAgain.getByTestId('confirm-clear-local-data').click()
    await expect(settingsAgain.getByTestId('local-data-summary')).not.toContainText('有当前草稿')
    await settingsAgain.getByRole('button', { name: '关闭', exact: true }).click()
    await page.getByRole('button', { name: '文件', exact: true }).click()
    await expect(page.getByRole('menuitem', { name: '最近工程', exact: true })).toHaveCount(0)
    await expect(page.getByRole('menuitem', { name: /第一个工程/ })).toHaveCount(0)
  })

  test('拖放 JSON 打开工程并拒绝多文件；教程关闭后恢复原工程与脏状态', async ({ page }) => {
    await disableFileSystemAccess(page)
    await page.goto('/')
    const content = JSON.stringify(makeSampleProject({ name: '拖放工程' }))
    const dataTransfer = await page.evaluateHandle((text) => {
      const dt = new DataTransfer()
      dt.items.add(new File([text], 'dropped.json', { type: 'application/json' }))
      return dt
    }, content)
    await page.dispatchEvent('.app', 'dragenter', { dataTransfer })
    await expect(page.getByTestId('file-drop-overlay')).toBeVisible()
    await page.dispatchEvent('.app', 'drop', { dataTransfer })
    await expect(page.getByTestId('file-drop-overlay')).toHaveCount(0)
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await expect(page.locator('.toolbar-project-name')).toHaveText('拖放工程')

    // 多文件拖放提示且不替换当前工程
    const multiTransfer = await page.evaluateHandle((text) => {
      const dt = new DataTransfer()
      dt.items.add(new File([text], 'a.json', { type: 'application/json' }))
      dt.items.add(new File([text], 'b.json', { type: 'application/json' }))
      return dt
    }, content)
    await page.dispatchEvent('.app', 'drop', { dataTransfer: multiTransfer })
    await expect(page.locator('.notice-bar')).toContainText('一次只能打开一个工程文件')
    await expect(page.locator('.react-flow__node')).toHaveCount(2)

    // 非 JSON 文件拒绝
    const badTransfer = await page.evaluateHandle(() => {
      const dt = new DataTransfer()
      dt.items.add(new File(['hello'], 'notes.txt', { type: 'text/plain' }))
      return dt
    })
    await page.dispatchEvent('.app', 'drop', { dataTransfer: badTransfer })
    await expect(page.locator('.notice-bar')).toContainText('仅支持打开 .json 工程文件')
    await expect(page.locator('.react-flow__node')).toHaveCount(2)

    // 脏工程进入教程：暂存原工程；教程关闭后恢复原工程与未保存状态
    await page.locator('.flow-node[data-block-id="src"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '新手教程', exact: true }).click()
    const card = page.locator('[data-testid="tutorial-card"]')
    await expect(card).toBeVisible()
    await expect(page.locator('.notice-bar')).toContainText('已暂存当前工程')
    await card.locator('.tutorial-chapters').getByRole('button', { name: '触发与作用域' }).click()
    await expect(page.locator('.flow-node[data-block-id="condition"]')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(card).toBeHidden()
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(page.locator('.toolbar-project-name')).toHaveText('拖放工程')
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()
  })
})

test.describe('工程文件机制 P2', () => {
  test('外部修改冲突检测支持取消、另存为与覆盖保存', async ({ page }) => {
    const project = makeSampleProject()
    await installMockFsa(page, {
      initialFileName: 'mock-project.json',
      initialContent: JSON.stringify(project, null, 2),
    })
    await page.goto('/')
    await openFileViaMenu(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(2)

    // 模拟其他程序修改了磁盘文件
    await page.evaluate(() => {
      const mock = (window as MockFsaWindow).__mockFsa
      const handle = mock?.handles.find((entry) => entry.name === 'mock-project.json')
      if (handle) {
        handle._lastModified += 5000
        handle._content = '{"external":true}'
      }
    })
    await page.locator('.flow-node[data-block-id="gain"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await page.keyboard.press('Control+s')

    const conflictDialog = page.getByTestId('file-conflict-dialog')
    await expect(conflictDialog).toBeVisible()
    await expect(conflictDialog).toContainText('mock-project.json')
    await conflictDialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(conflictDialog).toBeHidden()
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()
    let handles = await readMockHandles(page)
    expect(handles[0]!.content).toBe('{"external":true}')

    // 另存为：写入新文件并切换绑定，原文件保持不变
    await page.evaluate(() => {
      const mock = (window as MockFsaWindow).__mockFsa
      if (mock) {
        mock.nextSaveName = 'branch.json'
      }
    })
    await page.keyboard.press('Control+s')
    await expect(conflictDialog).toBeVisible()
    await conflictDialog.getByRole('button', { name: '另存为', exact: true }).click()
    await expect(page.locator('.notice-bar')).toContainText('已保存到「branch.json」')
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)
    handles = await readMockHandles(page)
    expect(handles[0]!.content).toBe('{"external":true}')
    const branchHandle = handles.find((entry) => entry.name === 'branch.json')
    expect(branchHandle).toBeDefined()
    expect(JSON.parse(branchHandle!.content).blocks).toHaveLength(3)

    // 覆盖保存：确认后写回当前绑定文件
    await page.evaluate(() => {
      const mock = (window as MockFsaWindow).__mockFsa
      const handle = mock?.handles.find((entry) => entry.name === 'branch.json')
      if (handle) {
        handle._lastModified += 5000
      }
    })
    await page.locator('.flow-node[data-block-id="src"] .flow-node-title').click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(4)
    await page.keyboard.press('Control+s')
    await expect(conflictDialog).toBeVisible()
    await conflictDialog.getByRole('button', { name: '覆盖保存', exact: true }).click()
    await expect(conflictDialog).toBeHidden()
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)
    handles = await readMockHandles(page)
    expect(handles[0]!.content).toBe('{"external":true}')
    const updatedBranch = handles.find((entry) => entry.name === 'branch.json')
    expect(JSON.parse(updatedBranch!.content).blocks).toHaveLength(4)
  })

  test('统一导出 helper 在支持文件系统 API 时通过另存为写报告', async ({ page }) => {
    await installMockFsa(page, {
      initialFileName: 'report-source.json',
      initialContent: JSON.stringify(makeSampleProject(), null, 2),
    })
    await page.goto('/')
    await openFileViaMenu(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: /导出工程报告 \(Markdown\)/ }).click()
    await expect(page.locator('.notice-bar')).toContainText('已保存工程报告到')
    const handles = await readMockHandles(page)
    const reportHandle = handles.find((entry) => entry.name.endsWith('-工程报告.md'))
    expect(reportHandle).toBeDefined()
    expect(reportHandle!.content).toContain('工程报告')
    expect(reportHandle!.content).toContain('## 顶层元件')
    const state = await page.evaluate(() => {
      const mock = (window as MockFsaWindow).__mockFsa
      return { saveCalls: mock?.saveCalls }
    })
    expect(state.saveCalls).toBe(1)
  })
})
