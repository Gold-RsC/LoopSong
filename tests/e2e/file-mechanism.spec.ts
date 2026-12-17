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
    await page.locator('.toolbar').getByRole('button', { name: '新手教程', exact: true }).click()
    const card = page.locator('[data-testid="tutorial-card"]')
    await expect(card).toBeVisible()
    await card.locator('.tutorial-chapters').getByRole('button', { name: '触发与作用域' }).click()
    await expect(page.locator('.flow-node[data-block-id="condition"]')).toBeVisible()
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(card).toBeHidden()
  })
})
