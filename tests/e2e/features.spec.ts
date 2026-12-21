import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import {
  disableFileSystemAccess,
  loadExample,
  openAbout,
  saveProject,
  toggleTheme,
} from './helpers'

const invalidProject = {
  version: 1,
  meta: {
    name: 'M6 校验错误',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  global: { tickRate: 20000, mode: 'realtime' },
  blocks: [
    {
      id: 'gain',
      type: 'gain',
      name: '孤立增益',
      position: { x: 120, y: 160 },
      params: { k: 1 },
    },
  ],
  connections: [],
}

const runnableProject = {
  version: 1,
  meta: {
    name: 'M6 FPS',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  global: { tickRate: 20000, mode: 'realtime' },
  blocks: [
    {
      id: 'fn',
      type: 'function',
      name: '正弦源',
      position: { x: 80, y: 160 },
      params: { waveform: 'sine', amplitude: 1, frequency: 50 },
    },
    {
      id: 'scope',
      type: 'scope',
      name: '示波器',
      position: { x: 420, y: 80 },
      params: { bufferSize: 10000, timeWindow: 0.02 },
    },
  ],
  connections: [
    {
      id: 'c1',
      from: { blockId: 'fn', port: 'y' },
      to: { blockId: 'scope', port: 'ch1' },
    },
  ],
}

async function loadJson(
  page: import('@playwright/test').Page,
  name: string,
  data: unknown,
  nodes: number,
) {
  await disableFileSystemAccess(page)
  await page.goto('/')
  await page.locator('[data-testid="project-file-input"]').setInputFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data), 'utf8'),
  })
  await expect(page.locator('.react-flow__node')).toHaveCount(nodes)
}

test.describe('M6 界面与质量控制', () => {
  test('工程设置修改 tickRate 并写入保存文件', async ({ page }, testInfo) => {
    await disableFileSystemAccess(page)
    await page.goto('/')
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '工程设置', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    const tickRateInput = page.locator('.modal input[type="number"]')
    await tickRateInput.fill('10000')
    await page.getByRole('button', { name: '应用', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(page.locator('.run-status')).toContainText('10,000')

    const downloadPromise = page.waitForEvent('download')
    await saveProject(page)
    const download = await downloadPromise
    const path = testInfo.outputPath('settings.json')
    await download.saveAs(path)
    const saved = JSON.parse(await readFile(path, 'utf8')) as {
      global: { tickRate: number }
    }
    expect(saved.global.tickRate).toBe(10000)
  })

  test('系统设置可切换连线样式与主题预览并持久化', async ({ page }) => {
    await loadJson(page, 'edge-style.json', runnableProject, 2)
    await expect(page.locator('.react-flow__edge-path.edge-routed')).toHaveCount(1)

    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText('系统设置')
    await expect(page.getByTestId('theme-option-dark').locator('.theme-preview')).toBeVisible()
    await expect(page.getByTestId('theme-option-light').locator('.theme-preview')).toBeVisible()
    await expect(page.getByTestId('edge-style-option-orthogonal').locator('svg')).toBeVisible()
    await expect(page.getByTestId('edge-style-option-default').locator('svg')).toBeVisible()
    for (const option of ['grid', 'snap', 'minimap', 'motion']) {
      await expect(page.getByTestId(`canvas-option-${option}`)).toBeVisible()
    }
    for (const preset of ['edit', 'debug', 'canvas']) {
      await expect(page.getByTestId(`layout-preset-${preset}`)).toBeVisible()
    }

    await page.getByTestId('edge-style-option-default').click()
    await page.getByRole('button', { name: '应用', exact: true }).click()
    await expect(page.locator('.react-flow__edge-path.edge-routed')).toHaveCount(0)
    await expect(page.locator('.react-flow__edge-path')).toHaveCount(1)
    expect(await page.evaluate(() => localStorage.getItem('loopsong.edgeStyle'))).toBe('default')

    await page.reload()
    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'edge-style.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(runnableProject), 'utf8'),
    })
    await expect(page.locator('.react-flow__edge-path')).toHaveCount(1)
    await expect(page.locator('.react-flow__edge-path.edge-routed')).toHaveCount(0)

    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
    await expect(page.getByTestId('edge-style-option-default')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.getByTestId('edge-style-option-orthogonal').click()
    await page.getByRole('button', { name: '应用', exact: true }).click()

    await expect(page.locator('.react-flow__edge-path.edge-routed')).toHaveCount(1)
    expect(await page.evaluate(() => localStorage.getItem('loopsong.edgeStyle'))).toBe('orthogonal')
  })

  test('画布默认显示可见点阵网格并可在系统设置中关闭', async ({ page }) => {
    await page.goto('/')
    const dots = page.locator('.react-flow__background-pattern.dots')
    await expect(dots).toHaveCount(1)
    expect(await dots.evaluate((element) => getComputedStyle(element).fill)).toBe(
      'rgb(63, 81, 107)',
    )

    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
    const gridOption = page.getByTestId('canvas-option-grid')
    await expect(gridOption).toHaveAttribute('aria-pressed', 'true')
    await expect(gridOption.locator('.option-preview')).toBeVisible()
    await gridOption.click()
    await expect(gridOption).toHaveAttribute('aria-pressed', 'false')
    await page.getByRole('button', { name: '应用', exact: true }).click()
    await expect(page.locator('.react-flow__background')).toHaveCount(0)
  })

  test('工作区面板与示波器可拖拽调整尺寸、折叠并持久化', async ({ page }) => {
    await page.goto('/')
    const library = page.locator('.library-panel')
    const inspector = page.locator('.inspector')
    const scope = page.locator('.scope-panel')
    await expect(library).toBeVisible()
    await expect(inspector).toBeVisible()
    await expect(scope).toBeVisible()

    const widthOf = async (locator: typeof library) => {
      const box = await locator.boundingBox()
      return box ? Math.round(box.width) : 0
    }
    const heightOf = async (locator: typeof scope) => {
      const box = await locator.boundingBox()
      return box ? Math.round(box.height) : 0
    }

    expect(await widthOf(library)).toBe(240)
    expect(await widthOf(inspector)).toBe(272)
    expect(await heightOf(scope)).toBe(300)

    // 拖拽库面板宽度 +80
    const libraryResizer = page.getByRole('separator', { name: '调整库面板宽度' })
    let box = await libraryResizer.boundingBox()
    expect(box).not.toBeNull()
    await page.mouse.move(box!.x + box!.width / 2, box!.y + 120)
    await page.mouse.down()
    await page.mouse.move(box!.x + box!.width / 2 + 80, box!.y + 120, { steps: 5 })
    await page.mouse.up()
    await expect.poll(() => widthOf(library)).toBe(320)

    // 键盘方向键微调 -16
    await libraryResizer.focus()
    await page.keyboard.press('ArrowLeft')
    await expect.poll(() => widthOf(library)).toBe(304)

    // 拖拽属性面板宽度 +60（向左拖）
    const inspectorResizer = page.getByRole('separator', { name: '调整属性面板宽度' })
    box = await inspectorResizer.boundingBox()
    expect(box).not.toBeNull()
    await page.mouse.move(box!.x + box!.width / 2, box!.y + 120)
    await page.mouse.down()
    await page.mouse.move(box!.x + box!.width / 2 - 60, box!.y + 120, { steps: 5 })
    await page.mouse.up()
    await expect.poll(() => widthOf(inspector)).toBe(332)

    // 拖拽示波器高度 +50（向上拖）
    const scopeResizer = page.getByRole('separator', { name: '调整示波器面板高度' })
    box = await scopeResizer.boundingBox()
    expect(box).not.toBeNull()
    await page.mouse.move(box!.x + 200, box!.y + box!.height / 2)
    await page.mouse.down()
    await page.mouse.move(box!.x + 200, box!.y + box!.height / 2 - 50, { steps: 5 })
    await page.mouse.up()
    await expect.poll(() => heightOf(scope)).toBe(350)

    // 三个区域均可折叠为侧栏 / 标题条，并可恢复原尺寸
    await page.getByRole('button', { name: '折叠库面板' }).click()
    await expect(library).toHaveCount(0)
    await expect(page.getByRole('button', { name: '展开库面板' })).toBeVisible()
    expect(await widthOf(page.locator('.workspace-rail-left'))).toBe(34)
    await page.getByRole('button', { name: '展开库面板' }).click()
    await expect.poll(() => widthOf(library)).toBe(304)

    await page.getByRole('button', { name: '折叠属性面板' }).click()
    await expect(inspector).toHaveCount(0)
    await expect(page.getByRole('button', { name: '展开属性面板' })).toBeVisible()
    expect(await widthOf(page.locator('.workspace-rail-right'))).toBe(34)
    await page.getByRole('button', { name: '展开属性面板' }).click()
    await expect.poll(() => widthOf(inspector)).toBe(332)

    await page.getByRole('button', { name: '折叠示波器面板' }).click()
    await expect(page.locator('.scope-panel-collapsed')).toBeVisible()
    await expect.poll(() => heightOf(scope)).toBe(34)
    await expect(page.getByRole('button', { name: '展开示波器面板' })).toBeVisible()
    await page.getByRole('button', { name: '展开示波器面板' }).click()
    await expect.poll(() => heightOf(scope)).toBe(350)

    // 刷新后布局尺寸保持
    await page.reload()
    await expect(library).toBeVisible()
    await expect.poll(() => widthOf(library)).toBe(304)
    await expect.poll(() => widthOf(inspector)).toBe(332)
    await expect.poll(() => heightOf(scope)).toBe(350)
    const saved = await page.evaluate(() => localStorage.getItem('loopsong.layout'))
    expect(saved).toContain('"libraryWidth":304')
    expect(saved).toContain('"inspectorWidth":332')
    expect(saved).toContain('"scopeHeight":350')
  })

  test('顶栏布局预设一键切换编辑 / 调试 / 专注画布', async ({ page }) => {
    await page.goto('/')
    const editPreset = page.getByRole('button', { name: '编辑模式', exact: true })
    const debugPreset = page.getByRole('button', { name: '调试模式', exact: true })
    const canvasPreset = page.getByRole('button', { name: '专注画布', exact: true })

    await debugPreset.click()
    await expect(page.locator('.library-panel')).toHaveCount(0)
    await expect(page.locator('.inspector')).toBeVisible()
    await expect(page.locator('.scope-panel-collapsed')).toHaveCount(0)
    await expect(debugPreset).toHaveAttribute('aria-pressed', 'true')

    await canvasPreset.click()
    await expect(page.locator('.library-panel')).toHaveCount(0)
    await expect(page.locator('.inspector')).toHaveCount(0)
    await expect(page.locator('.scope-panel-collapsed')).toBeVisible()
    await expect(canvasPreset).toHaveAttribute('aria-pressed', 'true')

    await editPreset.click()
    await expect(page.locator('.library-panel')).toBeVisible()
    await expect(page.locator('.inspector')).toBeVisible()
    await expect(page.locator('.scope-panel-collapsed')).toBeVisible()
    await expect(editPreset).toHaveAttribute('aria-pressed', 'true')
  })

  test('系统设置支持滚轮缩放、刷新提醒与恢复默认', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
    const zoomOption = page.getByTestId('canvas-option-zoom')
    const unsavedOption = page.getByTestId('canvas-option-unsaved')
    await expect(zoomOption).toHaveAttribute('aria-pressed', 'true')
    await expect(unsavedOption).toHaveAttribute('aria-pressed', 'true')
    await expect(zoomOption.locator('svg')).toBeVisible()
    await expect(unsavedOption.locator('svg')).toBeVisible()

    await zoomOption.click()
    await expect(zoomOption).toHaveAttribute('aria-pressed', 'false')
    await page.getByRole('button', { name: '应用', exact: true }).click()
    expect(await page.evaluate(() => localStorage.getItem('loopsong.zoomOnScroll'))).toBe('false')

    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
    await expect(page.getByTestId('canvas-option-zoom')).toHaveAttribute('aria-pressed', 'false')
    await page.getByRole('button', { name: '恢复默认', exact: true }).click()
    await expect(page.getByTestId('canvas-option-zoom')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('canvas-option-unsaved')).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '应用', exact: true }).click()
    expect(await page.evaluate(() => localStorage.getItem('loopsong.zoomOnScroll'))).toBe('true')
    expect(await page.evaluate(() => localStorage.getItem('loopsong.warnBeforeUnload'))).toBe(
      'true',
    )
  })

  test('文件菜单支持新建工程确认与导出 Markdown 工程报告', async ({ page }, testInfo) => {
    await loadJson(page, 'file-actions.json', runnableProject, 2)
    await expect(page.locator('.react-flow__node')).toHaveCount(2)

    await page.getByRole('button', { name: '文件', exact: true }).click()
    await expect(page.getByRole('menuitem', { name: '新建工程', exact: true })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /导出工程报告 \(Markdown\)/ })).toBeVisible()

    const reportPromise = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: /导出工程报告 \(Markdown\)/ }).click()
    const reportDownload = await reportPromise
    expect(reportDownload.suggestedFilename()).toContain('工程报告.md')
    const reportPath = testInfo.outputPath('project-report.md')
    await reportDownload.saveAs(reportPath)
    const report = await readFile(reportPath, 'utf8')
    expect(report).toContain('工程报告')
    expect(report).toContain('## 顶层元件')
    expect(report).toContain('## 顶层连线')

    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: '新建工程', exact: true }).click()
    const confirmDialog = page.getByRole('dialog', { name: '新建工程' })
    await expect(confirmDialog).toContainText('未保存的修改会丢失')
    await confirmDialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(2)

    await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.getByRole('menuitem', { name: '新建工程', exact: true }).click()
    await page
      .getByRole('dialog', { name: '新建工程' })
      .getByRole('button', {
        name: '新建空白工程',
        exact: true,
      })
      .click()
    await expect(page.locator('.react-flow__node')).toHaveCount(0)
    await expect(page.locator('.toolbar-project')).toContainText('未命名工程')
  })

  test('未保存修改显示标记并在刷新前拦截提示', async ({ page }) => {
    await loadJson(page, 'dirty-check.json', runnableProject, 2)
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)

    await page.locator('.react-flow__node').first().click()
    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()

    const downloadPromise = page.waitForEvent('download')
    await saveProject(page)
    await downloadPromise
    await expect(page.locator('.toolbar-project-dirty')).toHaveCount(0)

    await page.keyboard.press('Control+d')
    await expect(page.locator('.react-flow__node')).toHaveCount(4)
    await expect(page.locator('.toolbar-project-dirty')).toBeVisible()

    const dialogs: string[] = []
    page.on('dialog', async (dialog) => {
      dialogs.push(dialog.type())
      await dialog.dismiss()
    })
    await page.reload({ timeout: 2500 }).catch(() => undefined)
    await expect.poll(() => dialogs).toContain('beforeunload')
    await expect(page.locator('.react-flow__node')).toHaveCount(4)
  })

  test('分隔条、折叠、弹窗与游标支持键盘操作和焦点管理', async ({ page }) => {
    await page.goto('/')

    // 分隔条：方向键调整、Enter 恢复默认
    const libraryResizer = page.getByRole('separator', { name: '调整库面板宽度' })
    await libraryResizer.focus()
    await page.keyboard.press('ArrowRight')
    const libraryWidth = async () => {
      const box = await page.locator('.library-panel').boundingBox()
      return box ? Math.round(box.width) : 0
    }
    await expect.poll(libraryWidth).toBe(256)
    await page.keyboard.press('Enter')
    await expect.poll(libraryWidth).toBe(240)

    // 折叠后焦点转移到展开按钮，展开后回到面板内
    const collapseLibrary = page.getByRole('button', { name: '折叠库面板' })
    await collapseLibrary.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.library-panel')).toHaveCount(0)
    const expandLibrary = page.getByRole('button', { name: '展开库面板' })
    await expect(expandLibrary).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('.library-panel')).toBeVisible()
    await expect(page.locator('.library-panel [role="tab"][aria-selected="true"]')).toBeFocused()

    // 受控折叠：面板按钮 + Enter
    await page.getByRole('button', { name: '折叠属性面板' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.inspector')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '展开属性面板' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('.inspector')).toBeVisible()

    // 弹窗：打开后焦点进入弹窗，Tab / Shift+Tab 不逃逸，Esc 关闭
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '系统设置' })
    await expect(dialog).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))))
      .toBe(true)
    for (let index = 0; index < 20; index += 1) {
      await page.keyboard.press(index % 3 === 0 ? 'Shift+Tab' : 'Tab')
      expect(
        await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
      ).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    // 游标：聚焦绘图区后方向键 / Home / End 可用，并显示键盘焦点提示
    await loadExample(page)
    await page.getByRole('button', { name: '开始', exact: true }).click()
    await expect(page.locator('.scope-trigger-status')).toContainText('已触发')
    await page.getByRole('button', { name: '暂停', exact: true }).click()
    const layer = page.locator('.scope-cursor-layer')
    await layer.focus()
    await expect(layer).toBeFocused()
    await page.keyboard.press('ArrowRight')
    const tooltip = page.locator('.scope-cursor-tooltip')
    await expect(tooltip).toBeVisible()
    const timeBefore = await tooltip.locator('.scope-readout-row').first().locator('b').innerText()
    await page.keyboard.press('ArrowRight')
    await expect
      .poll(async () => tooltip.locator('.scope-readout-row').first().locator('b').innerText())
      .not.toBe(timeBefore)
    await page.keyboard.press('End')
    await expect(tooltip).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.scope-selection-readout')).toHaveCount(0)
  })

  test('自动布局按钮与 Ctrl+Shift+L 会按数据流重排节点', async ({ page }) => {
    const layoutProject = {
      version: 1,
      meta: {
        name: '自动布局',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      global: { tickRate: 20000, mode: 'max' },
      blocks: [
        {
          id: 'a',
          type: 'constant',
          name: 'A',
          position: { x: 40, y: 40 },
          params: { value: 1 },
          constexpr: true,
        },
        {
          id: 'b',
          type: 'gain',
          name: 'B',
          position: { x: 60, y: 50 },
          params: { k: 2 },
        },
        {
          id: 'c',
          type: 'scope',
          name: 'C',
          position: { x: 80, y: 60 },
          params: { bufferSize: 1000, timeWindow: 0.02 },
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'a', port: 'v' }, to: { blockId: 'b', port: 'u' } },
        { id: 'c2', from: { blockId: 'b', port: 'y' }, to: { blockId: 'c', port: 'ch1' } },
      ],
      components: [],
    }
    const positions = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.react-flow__node')].map((element) => {
          const match = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(
            (element as HTMLElement).style.transform,
          )
          return {
            id: element.getAttribute('data-id') ?? '',
            x: match ? Number(match[1]) : 0,
            y: match ? Number(match[2]) : 0,
          }
        }),
      )

    await loadJson(page, 'auto-layout.json', layoutProject, 3)
    await expect(page.getByTestId('auto-layout')).toHaveCount(1)
    await expect(page.getByTestId('auto-layout-all')).toHaveCount(0)
    await expect(page.getByTestId('auto-layout-selected')).toHaveCount(0)
    await page.getByTestId('auto-layout').click()
    await expect
      .poll(async () => {
        const list = await positions()
        const a = list.find((entry) => entry.id === 'a')
        const b = list.find((entry) => entry.id === 'b')
        const c = list.find((entry) => entry.id === 'c')
        return Boolean(a && b && c && b.x - a.x >= 196 && c.x - b.x >= 196)
      })
      .toBe(true)
    const laidOut = await positions()

    await page.keyboard.press('Control+z')
    await expect.poll(async () => (await positions()).map((entry) => entry.x)).toEqual([40, 60, 80])
    await page.keyboard.press('Control+Shift+L')
    await expect
      .poll(async () => (await positions()).map((entry) => entry.x))
      .toEqual(laidOut.map((entry) => entry.x))
  })

  test('校验错误高亮元件并打开诊断', async ({ page }) => {
    await loadJson(page, 'invalid.json', invalidProject, 1)
    await expect(page.locator('.flow-node-error')).toBeVisible()
    await expect(page.locator('.status-chip.status-issues')).toContainText('错误')

    await page.locator('.status-chip.status-issues').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('dialog')).toContainText('必需输入 u 未连接')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  })

  test('关于页列出完整第三方组件与许可证', async ({ page }) => {
    await page.goto('/')
    await openAbout(page)
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('第三方组件')
    await expect(dialog).toContainText('uPlot')
    await expect(dialog).toContainText('@xyflow/react')
    await expect(dialog).toContainText('comlink')
    const rows = dialog.locator('.license-table tbody tr')
    expect(await rows.count()).toBeGreaterThan(40)
    await page.keyboard.press('Escape')
  })

  test('仿真运行时 UI 保持 30 FPS 以上', async ({ page }) => {
    await loadJson(page, 'fps.json', runnableProject, 2)
    await page.getByRole('button', { name: '开始', exact: true }).click()
    await expect(page.locator('.status-chip.status-running')).toContainText('运行中')
    await expect(page.locator('.uplot')).toBeVisible()

    const frames = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let count = 0
          const start = performance.now()
          const step = () => {
            count += 1
            if (performance.now() - start >= 1200) {
              resolve(count)
              return
            }
            requestAnimationFrame(step)
          }
          requestAnimationFrame(step)
        }),
    )
    const fps = frames / 1.2
    console.log(`[e2e] UI FPS ≈ ${fps.toFixed(1)}`)
    expect(fps).toBeGreaterThan(30)
    await page.getByRole('button', { name: '暂停', exact: true }).click()
  })
})

test.describe('亮色 / 暗色主题', () => {
  test('可切换并持久化', async ({ page }, testInfo) => {
    await page.goto('/')
    const html = page.locator('html')
    await expect(html).toHaveAttribute('data-theme', 'dark')

    await toggleTheme(page)
    await expect(html).toHaveAttribute('data-theme', 'light')
    await page.waitForTimeout(200)
    await page.screenshot({ path: testInfo.outputPath('light-theme.png'), fullPage: true })

    await page.reload()
    await expect(html).toHaveAttribute('data-theme', 'light')

    await toggleTheme(page)
    await expect(html).toHaveAttribute('data-theme', 'dark')
  })
})

test('亮色主题下示例画布与示波器显示正常', async ({ page }, testInfo) => {
  await page.goto('/')
  await toggleTheme(page)
  await loadExample(page)
  await expect(page.locator('.react-flow__node')).toHaveCount(10)
  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.locator('.status-chip.status-running')).toContainText('运行中')
  await expect(page.locator('.uplot')).toBeVisible()
  await page.waitForTimeout(500)
  await page.screenshot({ path: testInfo.outputPath('light-example.png'), fullPage: true })
  await page.getByRole('button', { name: '暂停', exact: true }).click()
})

test('示例库提供多种电赛搭法并可载入运行', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '文件', exact: true }).click()
  await page.getByRole('menuitem', { name: '打开示例库', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('示例库 · 电赛搭法')
  await expect(dialog.locator('.example-card')).toHaveCount(11)

  await page.getByRole('button', { name: '载入 Buck 电压电流双闭环', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('.react-flow__node')).toHaveCount(6)
  await expect(page.locator('.status-chip.status-issues')).toHaveCount(0)

  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.locator('.status-chip.status-running')).toContainText('运行中')
  await expect(page.locator('.uplot')).toBeVisible()
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
})

test('未连接必需输入用红点提示，不弹提示条', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /增益/ }).first().click()
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
  await expect(page.locator('.flow-node-error')).toBeVisible()
  await expect(page.locator('.flow-port-required')).toHaveCount(1)
  await expect(page.locator('.notice-bar')).toHaveCount(0)
  await expect(page.locator('.status-chip.status-issues')).toBeVisible()
  await page.locator('.flow-node').click()
  await expect(page.locator('.inspector-content')).not.toContainText('需输入或设定值')
  await expect(page.locator('.inspector-content')).not.toContainText(
    '该输入必须连接，或在此填写设定值',
  )
})

test('未连接输入可直接设定常数，端口接线后设定值停用', async ({ page }) => {
  const project = {
    version: 1,
    meta: {
      name: '输入设定值',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    global: { tickRate: 20000, mode: 'realtime' },
    blocks: [
      {
        id: 'a',
        type: 'variable',
        name: 'a',
        position: { x: 100, y: 160 },
        params: { initial: 2 },
      },
      {
        id: 'sum',
        type: 'sum',
        name: 'a+1',
        position: { x: 420, y: 160 },
        params: { signs: [1, 1, 0, 0] },
      },
    ],
    connections: [
      { id: 'c1', from: { blockId: 'a', port: 'v' }, to: { blockId: 'sum', port: 'a' } },
    ],
    components: [],
  }
  await loadJson(page, 'input-values.json', project, 2)
  await page.locator('.flow-node[data-block-id="sum"]').click()
  await expect(page.getByLabel('a 输入设定值')).toBeDisabled()
  await expect(page.getByLabel('b 输入设定值')).toBeEnabled()
  await expect(page.getByLabel('a 比例系数')).toHaveValue('1')
  await expect(page.getByLabel('b 比例系数')).toHaveValue('1')
  await page.getByLabel('b 比例系数').fill('-1')
  await expect(page.locator('.flow-node[data-block-id="sum"] .flow-port-coef').nth(1)).toHaveText(
    '×-1',
  )
  await page.getByLabel('b 输入设定值').fill('1')
  await expect(
    page.locator('.flow-node[data-block-id="sum"] .flow-port-param-constant'),
  ).toHaveText('1')
  await expect(page.locator('.flow-node[data-block-id="sum"] .flow-port-constant-x')).toHaveCount(1)
  await page.getByLabel('b 输入设定值').fill('')
  await expect(
    page.locator('.flow-node[data-block-id="sum"] .flow-port-param-constant'),
  ).toHaveCount(0)
  await expect(page.locator('.flow-node[data-block-id="sum"] .flow-port-constant-x')).toHaveCount(0)
})

test('触发为低时节点冻结并显示不读取输入', async ({ page }) => {
  await page.goto('/')
  const project = {
    version: 1,
    meta: {
      name: '冻结示例',
      createdAt: '2026-12-16T00:00:00.000Z',
      updatedAt: '2026-12-16T00:00:00.000Z',
    },
    global: { tickRate: 20000, mode: 'max' },
    blocks: [
      {
        id: 'src',
        type: 'constant',
        name: '源',
        position: { x: 80, y: 120 },
        params: { value: 3 },
      },
      {
        id: 'gate',
        type: 'constant',
        name: '门控',
        position: { x: 80, y: 240 },
        params: { value: 0 },
      },
      {
        id: 'trig',
        type: 'triggerOut',
        name: '电平触发',
        position: { x: 240, y: 240 },
        params: { mode: 'level' },
      },
      { id: 'gain', type: 'gain', name: '增益', position: { x: 420, y: 120 }, params: { k: 2 } },
    ],
    connections: [
      { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } },
      { id: 'c0', from: { blockId: 'gate', port: 'v' }, to: { blockId: 'trig', port: 'u' } },
      {
        id: 'c2',
        from: { blockId: 'trig', port: 'trig' },
        to: { blockId: 'gain', port: '__trigger' },
      },
    ],
    components: [],
  }
  await page.locator('[data-testid="project-file-input"]').setInputFiles({
    name: 'freeze.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  })
  const gain = page.locator('.flow-node[data-block-id="gain"]')
  await expect(gain).toBeVisible()
  const triggerPath = page.locator('.flow-edge-trigger .react-flow__edge-path').first()
  await expect(triggerPath).toBeAttached()
  const triggerDash = await triggerPath.evaluate(
    (element) => getComputedStyle(element).strokeDasharray,
  )
  expect(['', 'none']).toContain(triggerDash)
  const layerControls = page.locator('.flow-layer-controls')
  await layerControls.getByRole('button', { name: '数据流层' }).click()
  await layerControls.getByRole('button', { name: 'bool层' }).click()
  await expect(page.locator('.canvas.canvas-trigger-only')).toHaveCount(1)
  await expect(page.locator('.flow-node[data-block-id="src"]')).toHaveCSS('opacity', '1')
  await layerControls.getByRole('button', { name: 'bool层' }).click()
  await layerControls.getByRole('button', { name: '数据流层' }).click()
  await expect(page.locator('.canvas.canvas-hide-data-layer')).toHaveCount(0)
  await page.getByRole('button', { name: '单步', exact: true }).click()
  await expect(gain).toHaveClass(/flow-node-frozen/)
  await expect(gain.locator('.flow-node-frozen-badge')).toContainText('跳过 · 不读取')
  await expect(page.locator('.flow-edge-blocked')).toHaveCount(2)
})

test('触发作用域：__done 只传递触发并保持同一作用域，真实触发源开启独立子作用域', async ({
  page,
}) => {
  await page.goto('/')
  const project = {
    version: 1,
    meta: {
      name: '作用域高亮示例',
      createdAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z',
    },
    global: { tickRate: 20000, mode: 'max' },
    blocks: [
      {
        id: 'src',
        type: 'constant',
        name: '源',
        position: { x: 60, y: 120 },
        params: { value: 5 },
      },
      {
        id: 'gate',
        type: 'constant',
        name: '门控',
        position: { x: 60, y: 280 },
        params: { value: 1 },
      },
      {
        id: 'one',
        type: 'constant',
        name: '一路触发',
        position: { x: 60, y: 440 },
        params: { value: 1 },
      },
      {
        id: 'trig',
        type: 'triggerOut',
        name: '电平触发',
        position: { x: 240, y: 280 },
        params: { mode: 'level' },
      },
      {
        id: 'trig2',
        type: 'triggerOut',
        name: '受控触发源',
        position: { x: 240, y: 440 },
        params: { mode: 'level' },
      },
      { id: 'A', type: 'gain', name: 'A', position: { x: 420, y: 120 }, params: { k: 2 } },
      { id: 'B', type: 'gain', name: 'B', position: { x: 680, y: 120 }, params: { k: 3 } },
      { id: 'D', type: 'gain', name: 'D', position: { x: 940, y: 300 }, params: { k: 5 } },
      { id: 'C', type: 'gain', name: 'C', position: { x: 680, y: 360 }, params: { k: 4 } },
    ],
    connections: [
      { id: 'c0', from: { blockId: 'gate', port: 'v' }, to: { blockId: 'trig', port: 'u' } },
      { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'A', port: 'u' } },
      {
        id: 'c2',
        from: { blockId: 'trig', port: 'trig' },
        to: { blockId: 'A', port: '__trigger' },
      },
      { id: 'c3', from: { blockId: 'A', port: 'y' }, to: { blockId: 'B', port: 'u' } },
      { id: 'c4', from: { blockId: 'A', port: '__done' }, to: { blockId: 'B', port: '__trigger' } },
      { id: 'c5', from: { blockId: 'src', port: 'v' }, to: { blockId: 'C', port: 'u' } },
      { id: 'c6', from: { blockId: 'B', port: '__done' }, to: { blockId: 'D', port: '__trigger' } },
      { id: 'c7', from: { blockId: 'src', port: 'v' }, to: { blockId: 'D', port: 'u' } },
      {
        id: 'c8',
        from: { blockId: 'B', port: '__done' },
        to: { blockId: 'trig2', port: '__trigger' },
      },
      { id: 'c9', from: { blockId: 'one', port: 'v' }, to: { blockId: 'trig2', port: 'u' } },
      {
        id: 'c10',
        from: { blockId: 'trig2', port: 'trig' },
        to: { blockId: 'C', port: '__trigger' },
      },
    ],
    components: [],
  }
  await loadJson(page, 'scope.json', project, 9)
  const nodeA = page.locator('.flow-node[data-block-id="A"]')
  const nodeB = page.locator('.flow-node[data-block-id="B"]')
  const nodeD = page.locator('.flow-node[data-block-id="D"]')
  const nodeC = page.locator('.flow-node[data-block-id="C"]')
  const nodeTrig = page.locator('.flow-node[data-block-id="trig"]')
  const nodeTrig2 = page.locator('.flow-node[data-block-id="trig2"]')
  await expect(nodeA.locator('.flow-port-system-done')).toHaveCount(1)
  await expect(nodeB.locator('.flow-port-system-done')).toHaveCount(1)
  await expect(nodeD.locator('.flow-port-system-done')).toHaveCount(1)
  await expect(nodeTrig2.locator('.flow-port-system-done')).toHaveCount(1)
  await expect(nodeC.locator('.flow-port-system-done')).toHaveCount(1)
  await expect(nodeTrig.locator('.flow-port-system-done')).toHaveCount(0)
  // 两个作用域入口：A（根触发源 trig 直接触发）与 C（trig2 这个真实触发源开启的子作用域入口）。
  await expect(page.locator('.flow-node-scope-bar')).toHaveCount(2)
  await expect(nodeA.locator('.flow-node-scope-bar')).toHaveCount(1)
  await expect(nodeB.locator('.flow-node-scope-bar')).toHaveCount(0)
  await expect(nodeD.locator('.flow-node-scope-bar')).toHaveCount(0)
  await expect(nodeTrig2.locator('.flow-node-scope-bar')).toHaveCount(0)
  await expect(nodeC.locator('.flow-node-scope-bar')).toHaveCount(1)

  // __done 只传递触发：悬停 __done 链末端的 D，整条同一作用域 A / B / D 与受控触发源 trig2 都高亮，不含触发源 trig 与子作用域 C。
  await nodeD.hover()
  await expect(nodeA).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeB).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeD).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeTrig2).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeTrig).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeC).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(page.locator('.flow-edge-scope-highlight')).toHaveCount(4)
  await expect(page.locator('.flow-node-scope-frame, .flow-scope-frame')).toHaveCount(0)

  // 悬停链中间节点 B 仍高亮完整作用域（含上游 A 与下游 D、trig2）。
  await nodeB.hover()
  await expect(nodeA).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeB).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeD).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeTrig2).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeTrig).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeC).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(page.locator('.flow-edge-scope-highlight')).toHaveCount(4)

  // 悬停受控触发源 trig2（本身由 B.__done 传递触发，属于父作用域）：高亮父作用域，不带上触发源 trig。
  await nodeTrig2.hover()
  await expect(nodeA).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeB).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeD).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeTrig2).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeTrig).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeC).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(page.locator('.flow-edge-scope-highlight')).toHaveCount(4)

  // 子作用域 C：由真实触发源 trig2.trig 开启，悬停只高亮 C 自身及进入它的触发线，不带出父作用域。
  await nodeC.hover()
  await expect(nodeC).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeA).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeB).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeD).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeTrig2).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeTrig).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(page.locator('.flow-edge-scope-highlight')).toHaveCount(1)

  // 悬停真实触发源进入子作用域的连线 trig2.trig → C.__trigger：只高亮 C 子作用域。
  const childEdgePoint = await page.evaluate(() => {
    const edge = document.querySelector('.react-flow__edge[data-id="c10"]')
    const path = edge?.querySelector<SVGPathElement>('.react-flow__edge-interaction')
    if (!edge || !path) {
      return null
    }
    const matrix = path.getScreenCTM()
    if (!matrix) {
      return null
    }
    const length = path.getTotalLength()
    for (let index = 0; index <= 20; index += 1) {
      const point = path.getPointAtLength((length * index) / 20)
      const x = point.x * matrix.a + point.y * matrix.c + matrix.e
      const y = point.x * matrix.b + point.y * matrix.d + matrix.f
      const hit = document.elementFromPoint(x, y)
      if (hit && edge.contains(hit)) {
        return { x, y }
      }
    }
    return null
  })
  expect(childEdgePoint).not.toBeNull()
  await page.mouse.move(childEdgePoint!.x, childEdgePoint!.y)
  await expect(nodeC).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeA).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeB).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeD).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeTrig2).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(page.locator('.flow-edge-scope-highlight')).toHaveCount(1)

  // 悬停父作用域内的 __done 连线 A.__done → B.__trigger：高亮整个同一作用域，不含子作用域 C。
  const parentEdgePoint = await page.evaluate(() => {
    const edge = document.querySelector('.react-flow__edge[data-id="c4"]')
    const path = edge?.querySelector<SVGPathElement>('.react-flow__edge-interaction')
    if (!edge || !path) {
      return null
    }
    const matrix = path.getScreenCTM()
    if (!matrix) {
      return null
    }
    const length = path.getTotalLength()
    for (let index = 0; index <= 20; index += 1) {
      const point = path.getPointAtLength((length * index) / 20)
      const x = point.x * matrix.a + point.y * matrix.c + matrix.e
      const y = point.x * matrix.b + point.y * matrix.d + matrix.f
      const hit = document.elementFromPoint(x, y)
      if (hit && edge.contains(hit)) {
        return { x, y }
      }
    }
    return null
  })
  expect(parentEdgePoint).not.toBeNull()
  await page.mouse.move(parentEdgePoint!.x, parentEdgePoint!.y)
  await expect(nodeA).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeB).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeD).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeTrig2).toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeTrig).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(nodeC).not.toHaveClass(/flow-node-scope-highlight/)
  await expect(page.locator('.flow-edge-scope-highlight')).toHaveCount(4)

  // 触发源不在作用域内，悬停触发源不高亮任何节点或连线。
  await nodeTrig.hover()
  await expect(page.locator('.flow-node-scope-highlight')).toHaveCount(0)
  await expect(page.locator('.flow-edge-scope-highlight')).toHaveCount(0)

  const layerControls = page.locator('.flow-layer-controls')
  await layerControls.getByRole('button', { name: '触发流层' }).click()
  await expect(page.locator('.flow-node-scope-bar')).toHaveCount(0)
  await layerControls.getByRole('button', { name: '触发流层' }).click()
  await expect(page.locator('.flow-node-scope-bar')).toHaveCount(2)
})

test('画布流图层可在数据流层、bool层与触发流层之间切换', async ({ page }) => {
  await page.goto('/')
  await loadExample(page)
  await expect(page.locator('.flow-port-delay-badge').first()).toBeVisible()
  await expect(page.locator('.flow-edge-feedback').first()).toBeAttached()
  const controls = page.locator('.flow-layer-controls')
  await expect(controls).toBeVisible()
  const dataBtn = controls.getByRole('button', { name: '数据流层' })
  const boolBtn = controls.getByRole('button', { name: 'bool层' })
  const triggerBtn = controls.getByRole('button', { name: '触发流层' })
  await expect(dataBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(boolBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(triggerBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.canvas-hide-data-layer')).toHaveCount(0)
  await expect(page.locator('.canvas-hide-bool-layer')).toHaveCount(0)
  await expect(page.locator('.canvas-hide-trigger-layer')).toHaveCount(0)

  await triggerBtn.click()
  await expect(triggerBtn).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.canvas.canvas-hide-trigger-layer')).toHaveCount(1)
  await boolBtn.click()
  await expect(boolBtn).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.canvas.canvas-hide-bool-layer')).toHaveCount(1)
  await dataBtn.click()
  await expect(dataBtn).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.canvas.canvas-hide-data-layer')).toHaveCount(1)
  await triggerBtn.click()
  await expect(triggerBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.canvas.canvas-trigger-only')).toHaveCount(1)
  await boolBtn.click()
  await expect(boolBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.canvas.canvas-trigger-only')).toHaveCount(0)
  await dataBtn.click()
  await expect(dataBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.canvas-hide-data-layer')).toHaveCount(0)
})

test('bool层可独立显示隐藏，数据流为白色', async ({ page }) => {
  await page.goto('/')
  const project = {
    version: 1,
    meta: {
      name: 'bool层示例',
      createdAt: '2026-12-16T00:00:00.000Z',
      updatedAt: '2026-12-16T00:00:00.000Z',
    },
    global: { tickRate: 20000, mode: 'max' },
    blocks: [
      {
        id: 'one',
        type: 'constant',
        name: '1',
        position: { x: 60, y: 100 },
        params: { value: 1 },
        constexpr: true,
      },
      {
        id: 'zero',
        type: 'constant',
        name: '0',
        position: { x: 60, y: 260 },
        params: { value: 0 },
        constexpr: true,
      },
      {
        id: 'cmp',
        type: 'compare',
        name: '比较',
        position: { x: 280, y: 160 },
        params: { mode: 'gt' },
      },
      { id: 'inv', type: 'not', name: '非', position: { x: 520, y: 160 }, params: {} },
    ],
    connections: [
      { id: 'c1', from: { blockId: 'one', port: 'v' }, to: { blockId: 'cmp', port: 'a' } },
      { id: 'c2', from: { blockId: 'zero', port: 'v' }, to: { blockId: 'cmp', port: 'b' } },
      { id: 'c3', from: { blockId: 'cmp', port: 'y' }, to: { blockId: 'inv', port: 'u' } },
    ],
    components: [],
  }
  await page.locator('[data-testid="project-file-input"]').setInputFiles({
    name: 'bool-layer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project), 'utf8'),
  })
  await expect(page.locator('.flow-edge-number')).toHaveCount(2)
  await expect(page.locator('.flow-edge-bool')).toHaveCount(1)
  await expect(page.locator('.flow-edge-number .react-flow__edge-path').first()).toHaveCSS(
    'stroke',
    'rgb(255, 255, 255)',
  )
  const controls = page.locator('.flow-layer-controls')
  const dataBtn = controls.getByRole('button', { name: '数据流层' })
  const boolBtn = controls.getByRole('button', { name: 'bool层' })

  await boolBtn.click()
  await expect(page.locator('.canvas.canvas-hide-bool-layer')).toHaveCount(1)
  await expect(page.locator('.flow-edge-bool')).toHaveCount(0)
  await expect(page.locator('.flow-edge-number')).toHaveCount(2)
  await expect(page.locator('.flow-port-bool').first()).toHaveCSS('opacity', '0.14')

  await boolBtn.click()
  await expect(page.locator('.flow-edge-bool')).toHaveCount(1)
  await dataBtn.click()
  await expect(page.locator('.canvas.canvas-hide-data-layer')).toHaveCount(1)
  await expect(page.locator('.flow-edge-number')).toHaveCount(0)
  await expect(page.locator('.flow-edge-bool')).toHaveCount(1)
})

test('数显笔并联显示读数与统计并支持归零', async ({ page }) => {
  await page.goto('/')
  const project = {
    version: 1,
    meta: {
      name: '数显笔示例',
      createdAt: '2026-12-16T00:00:00.000Z',
      updatedAt: '2026-12-16T00:00:00.000Z',
    },
    global: { tickRate: 20000, mode: 'max' },
    blocks: [
      {
        id: 'tip',
        type: 'constant',
        name: '输入 5V',
        position: { x: 80, y: 160 },
        params: { value: 5 },
        constexpr: true,
      },
      {
        id: 'p',
        type: 'probe',
        name: '数显笔 1',
        position: { x: 360, y: 180 },
        params: { decimals: 2 },
      },
    ],
    connections: [
      { id: 'c1', from: { blockId: 'tip', port: 'v' }, to: { blockId: 'p', port: 'u' } },
    ],
    components: [],
  }
  await page.locator('[data-testid="project-file-input"]').setInputFiles({
    name: 'probe.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project), 'utf8'),
  })
  const probe = page.locator('.flow-node[data-block-id="p"]')
  await expect(probe).toBeVisible()
  await expect(probe.locator('.probe-value')).toHaveText('—')
  await expect(probe.locator('.probe-stats')).toContainText('最小 —')
  await expect(probe.locator('.probe-stats')).toContainText('RMS —')

  await page.getByRole('button', { name: '单步', exact: true }).click()
  await expect(probe.locator('.probe-value')).toHaveText('5.00')
  await expect(probe.locator('.probe-stats')).toContainText('最小 5.00')
  await expect(probe.locator('.probe-stats')).toContainText('最大 5.00')
  await expect(probe.locator('.probe-stats')).toContainText('平均 5.00')
  await expect(probe.locator('.probe-stats')).toContainText('RMS 5.00')

  await probe.locator('.probe-reset-btn').click()
  await expect(probe.locator('.probe-value')).toHaveText('—')
  await expect(probe.locator('.probe-stats')).toContainText('最小 —')

  await page.getByRole('button', { name: '单步', exact: true }).click()
  await expect(probe.locator('.probe-value')).toHaveText('5.00')
  await expect(probe.locator('.probe-stats')).toContainText('RMS 5.00')
})

test('节点直接显示参数，触发源参数带 tick 单位', async ({ page }) => {
  await page.goto('/')
  await loadExample(page)

  const piParams = page.locator('.flow-node[data-block-id="pi-voltage"] .flow-node-params')
  await expect(piParams).toContainText('Kp')
  await expect(piParams).toContainText('Ki')
  const qprParams = page.locator('.flow-node[data-block-id="qpr-current"] .flow-node-params')
  await expect(qprParams).toContainText('Kr')
  await expect(qprParams).toContainText('f0')

  await page
    .locator('.palette')
    .getByRole('button', { name: /周期触发/ })
    .click()
  const triggerNode = page.locator('.flow-node[data-block-type="triggerClock"]').last()
  await triggerNode.click()
  const inspector = page.locator('.inspector-content')
  await expect(inspector).toContainText('周期')
  await expect(inspector).toContainText('tick')
})

test('示波器支持通道开关、时基、Y 倍率与触发', async ({ page }, testInfo) => {
  await page.goto('/')
  await loadExample(page)
  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.locator('.status-chip.status-running')).toContainText('运行中')
  await expect(page.locator('.uplot')).toBeVisible()

  const channels = page.locator('.scope-channels .channel-chip-toggle')
  await expect(channels).toHaveCount(4)
  await channels.first().click()
  await expect(channels.first()).toHaveClass(/channel-chip-off/)
  await channels.first().click()
  await expect(channels.first()).not.toHaveClass(/channel-chip-off/)

  await page.locator('.scope-toolbar').getByRole('button', { name: '显示', exact: true }).click()
  await page.getByLabel('时基').fill('7.5')
  await page.getByLabel('Y 倍率').fill('3.5')
  await expect(page.getByLabel('时基')).toHaveValue('7.5')
  await expect(page.getByLabel('Y 倍率')).toHaveValue('3.5')
  await expect(page.locator('.scope-trigger-status')).toContainText('已触发')
  await expect(page.locator('.scope-trigger-marker')).toBeVisible()
  await page.waitForTimeout(400)
  await page.screenshot({ path: testInfo.outputPath('scope-auto.png'), fullPage: true })

  await page.locator('.scope-toolbar').getByRole('button', { name: '显示', exact: true }).click()
  await page.waitForTimeout(350)
  await page.locator('.scope-toolbar').getByRole('button', { name: '触发', exact: true }).click()
  await expect(page.getByLabel('触发 Holdoff')).toHaveValue('0')
  await expect(page.getByLabel('预触发比例')).toHaveValue('30')
  await page.getByLabel('触发 Holdoff').fill('24')
  await expect(page.getByLabel('触发 Holdoff')).toHaveValue('24')
  await page.getByLabel('预触发比例').fill('50')
  await expect(page.getByLabel('预触发比例')).toHaveValue('50')
  await expect(page.locator('.scope-trigger-marker')).toHaveAttribute('style', /left:\s*50%/)
  await page.getByLabel('预触发比例').fill('30')
  await page.getByLabel('触发 Holdoff').fill('0')

  await page.getByLabel('触发模式').selectOption('normal')
  await page.getByLabel('触发边沿').selectOption('falling')
  await page.getByLabel('触发电平').fill('1000')
  await expect(page.locator('.scope-trigger-status')).toContainText('等待触发')
  await page.getByLabel('触发电平').fill('0')
  await expect(page.locator('.scope-trigger-status')).toContainText('已触发')
  await expect(page.locator('.scope-trigger-marker')).toBeVisible()

  await page.getByLabel('触发模式').selectOption('free')
  await expect(page.locator('.scope-trigger-status')).toContainText('自由运行')
  await expect(page.locator('.scope-trigger-marker')).toHaveCount(0)
  await page.waitForTimeout(300)
  await page.screenshot({ path: testInfo.outputPath('scope-controls.png'), fullPage: true })
  await page.getByRole('button', { name: '暂停', exact: true }).click()
})

test('示波器支持游标读数、区间测量、测量弹窗、谐波分析与导出', async ({ page }, testInfo) => {
  await page.goto('/')
  await loadExample(page)
  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.locator('.status-chip.status-running')).toContainText('运行中')
  await expect(page.locator('.scope-trigger-status')).toContainText('已触发')

  // 功能区划分：显示 / 触发 / 游标 / 测量 / 导出
  await expect(page.getByRole('region', { name: '显示' })).toContainText('时基')
  const triggerRegion = page.getByRole('region', { name: '触发' })
  await expect(triggerRegion).toContainText('模式')
  await expect(triggerRegion).toContainText('状态')
  await expect(triggerRegion.locator('.scope-trigger-status')).toContainText('已触发')
  await expect(page.getByRole('region', { name: '游标' })).toContainText('吸附')
  await expect(page.getByRole('region', { name: '测量与分析' })).toBeVisible()
  await expect(page.getByRole('region', { name: '导出' })).toContainText('导出 PNG')

  // 功能组点击横向展开、鼠标移出自动收起
  const displayToggle = page
    .locator('.scope-toolbar')
    .getByRole('button', { name: '显示', exact: true })
  await expect(displayToggle).toHaveAttribute('aria-expanded', 'false')
  await displayToggle.click()
  await expect(displayToggle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByLabel('时基')).toBeVisible()
  await page.mouse.move(800, 300)
  await expect(displayToggle).toHaveAttribute('aria-expanded', 'false')

  // 测量弹窗：通道对比与谐波对比
  await page
    .locator('.scope-toolbar')
    .getByRole('button', { name: '测量与分析', exact: true })
    .click()
  await page.locator('.scope-toolbar').getByRole('button', { name: '测量', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '示波器测量与分析' })
  await expect(dialog).toBeVisible()
  const measureTable = dialog.locator('.scope-measure-table')
  await expect(measureTable.locator('thead')).toContainText('频率')
  await expect(measureTable.locator('thead')).toContainText('THD')
  await expect(measureTable.locator('thead')).toContainText('RMS')
  await expect(measureTable.locator('tbody tr')).toHaveCount(4)
  const firstRow = measureTable.locator('tbody tr').first()
  await expect(firstRow.locator('td').nth(0)).toHaveText(/\d+\.\d{6} (Hz|kHz|MHz)/)
  await expect(firstRow.locator('td').nth(1)).toHaveText(/\d+\.\d{6} (ns|µs|ms|s)/)
  await expect(firstRow.locator('td').nth(2)).toHaveText(/\d+\.\d{4} %/)
  const harmonicTable = dialog.locator('.scope-harmonic-table')
  await expect(harmonicTable).toBeVisible()
  await expect(harmonicTable.locator('thead th')).toHaveCount(5)
  await expect(harmonicTable.locator('thead')).toContainText('参考正弦')
  await expect(harmonicTable.locator('thead')).toContainText('LC 滤波器')
  await expect(harmonicTable.locator('tbody tr')).toHaveCount(10)
  const harmonicRow = harmonicTable.locator('tbody tr').first()
  await expect(harmonicRow.locator('td')).toHaveCount(5)
  await expect(harmonicRow).toContainText('基波')
  await expect(harmonicRow).toContainText('100.000%')
  const spectrumLegend = dialog.locator('.scope-spectrum-legend')
  await expect(spectrumLegend).toContainText('基波')
  await expect(spectrumLegend).toContainText('Hz')
  await expect(dialog.locator('.scope-spectrum-svg')).toBeVisible()
  const phaseButton = dialog.getByRole('button', { name: '相位谱', exact: true })
  await phaseButton.click()
  await expect(phaseButton).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.locator('.scope-spectrum-svg')).toHaveAttribute('aria-label', 'FFT 相位谱')
  await dialog.getByRole('button', { name: '幅值谱', exact: true }).click()

  await dialog.getByRole('button', { name: '关闭', exact: true }).last().click()
  await expect(dialog).toHaveCount(0)

  // 暂停仿真后使用当前窗口做游标分析
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  const layer = page.locator('.scope-cursor-layer')
  await expect(layer).toBeVisible()
  const box = await layer.boundingBox()
  expect(box).not.toBeNull()
  const plot = box!
  const midY = plot.y + plot.height * 0.45

  await page.mouse.move(plot.x + plot.width * 0.32, midY)
  const tooltip = page.locator('.scope-cursor-tooltip')
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText('t')
  await expect(tooltip).toContainText('y')
  await expect(tooltip).toContainText('样本')
  await expect(tooltip).toContainText('tick')
  await expect(page.locator('.scope-trigger-marker-label')).toContainText('触发')

  // 游标吸附到过零点
  await page.locator('.scope-toolbar').getByRole('button', { name: '游标', exact: true }).click()
  await page.getByLabel('游标吸附').selectOption('zero')
  await expect(page.getByLabel('吸附通道')).toBeVisible()
  await page.mouse.move(plot.x + plot.width * 0.32, midY)
  await expect(tooltip).toBeVisible()
  await expect(
    page.locator('.scope-toolbar').getByRole('button', { name: '游标', exact: true }),
  ).toHaveAttribute('aria-expanded', 'false')
  await page.locator('.scope-toolbar').getByRole('button', { name: '游标', exact: true }).click()
  await page.getByLabel('游标吸附').selectOption('off')

  // 框选区间：Δt、1/Δt 与每通道最小 / 最大 / 平均 / RMS
  await page.mouse.move(plot.x + plot.width * 0.25, midY)
  await page.mouse.down()
  await page.mouse.move(plot.x + plot.width * 0.5, midY, { steps: 5 })
  await page.mouse.move(plot.x + plot.width * 0.7, midY, { steps: 5 })
  await page.mouse.up()

  const readout = page.locator('.scope-selection-readout')
  await expect(readout).toBeVisible()
  await expect(readout).toContainText('Δt')
  await expect(readout).toContainText('1/Δt')
  await expect(readout).toContainText(/Hz/)
  await expect(readout).toContainText('最小')
  await expect(readout).toContainText('最大')
  await expect(readout).toContainText('平均')
  await expect(readout).toContainText('RMS')
  await expect(page.locator('.scope-selection-box')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('scope-cursor-measure.png'), fullPage: true })

  // 导出区间 CSV
  const intervalDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出区间 CSV' }).click()
  const intervalDownload = await intervalDownloadPromise
  expect(intervalDownload.suggestedFilename()).toContain('区间.csv')
  const intervalPath = testInfo.outputPath('scope-interval.csv')
  await intervalDownload.saveAs(intervalPath)
  const intervalCsv = await readFile(intervalPath, 'utf8')
  const intervalLines = intervalCsv.trim().split(/\r?\n/)
  expect(intervalLines[0]).toBe('time,ch1,ch2,ch3,ch4')
  expect(intervalLines.length).toBeGreaterThan(2)

  // 导出带游标 / 读数的 PNG
  await page.locator('.scope-toolbar').getByRole('button', { name: '导出', exact: true }).click()
  const pngDownloadPromise = page.waitForEvent('download')
  await page
    .locator('.scope-toolbar')
    .getByRole('button', { name: '导出 PNG', exact: true })
    .click()
  const pngDownload = await pngDownloadPromise
  expect(pngDownload.suggestedFilename()).toContain('波形.png')
  const pngPath = testInfo.outputPath('scope-waveform.png')
  await pngDownload.saveAs(pngPath)
  const pngBytes = await readFile(pngPath)
  expect(pngBytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')

  // 清除区间按钮
  await page.getByRole('button', { name: '清除游标区间' }).click()
  await expect(readout).toHaveCount(0)

  // 方向键微调游标 + Esc 清除
  await page.mouse.click(plot.x + plot.width * 0.45, midY)
  await expect(tooltip).toBeVisible()
  const timeBefore = await tooltip.locator('.scope-readout-row').first().locator('b').innerText()
  await page.keyboard.press('ArrowRight')
  await expect
    .poll(async () => tooltip.locator('.scope-readout-row').first().locator('b').innerText())
    .not.toBe(timeBefore)
  await page.keyboard.press('Escape')
})

test('顶栏左侧为文件设置与历史，右侧为运行控制', async ({ page }) => {
  await page.goto('/')
  const fileBox = await page.getByRole('button', { name: '文件', exact: true }).boundingBox()
  const settingsBox = await page.getByRole('button', { name: '设置', exact: true }).boundingBox()
  const undoBox = await page.getByRole('button', { name: '撤销', exact: true }).boundingBox()
  const statusBox = await page.locator('.run-status').boundingBox()
  const startBox = await page.getByRole('button', { name: '开始', exact: true }).boundingBox()
  expect(fileBox).not.toBeNull()
  expect(settingsBox).not.toBeNull()
  expect(undoBox).not.toBeNull()
  expect(statusBox).not.toBeNull()
  expect(startBox).not.toBeNull()
  expect(fileBox!.x).toBeLessThan(startBox!.x)
  expect(settingsBox!.x).toBeLessThan(startBox!.x)
  expect(undoBox!.x).toBeLessThan(startBox!.x)
  expect(statusBox!.x).toBeLessThan(startBox!.x)

  await page.getByRole('button', { name: '文件', exact: true }).click()
  await expect(page.getByRole('menu', { name: '文件菜单' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /^保存/ })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /另存为/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu', { name: '文件菜单' })).toBeHidden()

  await page.getByRole('button', { name: '设置', exact: true }).click()
  await expect(page.getByRole('menu', { name: '设置菜单' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '工程设置', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '关于 / 开源致谢' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu', { name: '设置菜单' })).toBeHidden()

  const footer = page.locator('.app-footer')
  await expect(footer).toContainText('github.com/Gold-RsC/LoopSong')
  const contact = footer.getByRole('link', { name: /联系作者/ })
  await expect(contact).toHaveAttribute('href', 'mailto:Gold_RsC@163.com')
  await expect(contact).toHaveAttribute('title', '联系作者')
  await expect(footer.getByRole('button', { name: '关于 / 开源致谢', exact: true })).toBeVisible()
})

test('新手教程用真实画布解说、调试单步与章节练习', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.toolbar-tutorial-btn')).toHaveCount(0)
  await expect(
    page.locator('.app-footer').getByRole('button', { name: '新手教程', exact: true }),
  ).toHaveCount(0)
  const emptyTutorial = page
    .locator('.canvas-empty')
    .getByRole('button', { name: '新手教程', exact: true })
  await expect(emptyTutorial).toBeVisible()
  await emptyTutorial.click()
  const card = page.locator('[data-testid="tutorial-card"]')
  const nextStep = () => card.locator('.tutorial-nav .btn-primary').click()
  const debugButton = page
    .locator('.toolbar')
    .getByRole('button', { name: '调试单步', exact: true })
  await expect(card).toBeVisible()
  await expect(card).toContainText('欢迎使用 LoopSong')
  await expect(card.locator('.tutorial-progress')).toHaveText('1 / 8')
  const chapterTabs = card.locator('.tutorial-chapters')
  await expect(chapterTabs.getByRole('button')).toHaveCount(6)
  await expect(chapterTabs.getByRole('button', { name: '快速上手' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('2 / 8')
  await expect(card).toContainText('第一步：放一个元件')
  await expect(page.locator('.tutorial-spotlight')).toHaveCount(1)
  await expect(page.locator('.library-panel .library-tab-active')).toHaveText('元件库')
  const libraryTask = card.locator('[data-testid="tutorial-task"]')
  await expect(libraryTask).not.toHaveClass(/is-done/)
  await card.getByRole('button', { name: /没有现成工程/ }).click()
  await expect(page.locator('.react-flow__node')).toHaveCount(4)
  await expect(libraryTask).toHaveClass(/is-done/)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('3 / 8')
  await expect(card.locator('[data-testid="tutorial-task"]')).toHaveClass(/is-done/)
  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('4 / 8')
  await expect(card).toContainText('第三步：在右侧改参数')
  const inspectTask = card.locator('[data-testid="tutorial-task"]')
  await expect(inspectTask).not.toHaveClass(/is-done/)
  await page.locator('.flow-node[data-block-id="src"]').click()
  await expect(inspectTask).toHaveClass(/is-done/)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('5 / 8')
  await expect(card).toContainText('Shift+S 调试单步')
  const runTask = card.locator('[data-testid="tutorial-task"]')
  await page.locator('.toolbar').getByRole('button', { name: '开始', exact: true }).click()
  await expect(runTask).toHaveClass(/is-done/)
  await page.locator('.toolbar').getByRole('button', { name: '暂停', exact: true }).click()

  // 工程设置与系统设置概览（带渐进引导）
  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('6 / 8')
  await expect(card).toContainText('工程设置：全局参数与模式')
  const projectSettingsTask = card.locator('[data-testid="tutorial-task"]')
  await expect(projectSettingsTask).not.toHaveClass(/is-done/)
  await page.locator('.toolbar-project').click()
  const projectSettingsDialog = page.getByRole('dialog', { name: '工程设置', exact: true })
  await expect(projectSettingsDialog).toBeVisible()
  await expect(card).toContainText('工程设置控制整个工程')
  await expect(card).toContainText('tickRate')
  await expect(card).toContainText('扁平模式')
  await expect(card).toContainText('执行顺序判定')
  await expect(projectSettingsTask).toHaveClass(/is-done/)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('7 / 8')
  await expect(card).toContainText('系统设置：界面与操作偏好')
  const systemSettingsTask = card.locator('[data-testid="tutorial-task"]')
  await expect(systemSettingsTask).not.toHaveClass(/is-done/)
  await expect(card).toContainText('先点击「取消」或右上角关闭「工程设置」弹窗')
  await projectSettingsDialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(projectSettingsDialog).toBeHidden()
  await page.locator('[data-toolbar-menu="设置"]').click()
  await page.locator('[data-menu-key="system-settings"]').click()
  const systemSettingsDialog = page.getByRole('dialog', { name: '系统设置', exact: true })
  await expect(systemSettingsDialog).toBeVisible()
  await expect(card).toContainText('系统设置控制界面与操作偏好')
  await expect(card).toContainText('连线样式')
  await expect(card).toContainText('文件与本地数据')
  await expect(systemSettingsTask).toHaveClass(/is-done/)
  await systemSettingsDialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(systemSettingsDialog).toBeHidden()

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('8 / 8')
  await expect(card).toContainText('第一章完成：保存、示例与编辑')
  await expect(card).toContainText('Ctrl+S')
  await nextStep()

  // 第 2 章：触发与作用域（逐步调试单步、累加示例、跳过与作用域）
  await expect(card.locator('.tutorial-progress')).toHaveText('1 / 6')
  await expect(card.locator('.tutorial-chapter-current')).toContainText('触发与作用域')
  const conditionNode = page.locator('.flow-node[data-block-id="condition"]')
  await expect(conditionNode).toBeVisible()
  await expect(page.locator('.flow-node[data-block-id="a"]')).toBeVisible()
  await expect(page.locator('.flow-node[data-block-id="b"]')).toBeVisible()

  // 教程打开时真实画布仍可拖动节点
  const conditionBefore = await conditionNode.boundingBox()
  expect(conditionBefore).not.toBeNull()
  await page.mouse.move(conditionBefore!.x + conditionBefore!.width / 2, conditionBefore!.y + 12)
  await page.mouse.down()
  await page.mouse.move(
    conditionBefore!.x + conditionBefore!.width / 2 + 70,
    conditionBefore!.y + 50,
    { steps: 5 },
  )
  await page.mouse.up()
  await page.waitForTimeout(150)
  const conditionAfter = await conditionNode.boundingBox()
  expect(Math.abs((conditionAfter?.x ?? 0) - (conditionBefore?.x ?? 0))).toBeGreaterThan(30)

  const debugBar = page.locator('[data-testid="canvas-debug-bar"]')
  const triggerTask = card.locator('[data-testid="tutorial-task"]')
  await expect(triggerTask).not.toHaveClass(/is-done/)
  await debugButton.click()
  await expect(debugBar).toBeVisible()
  await expect(debugBar).toContainText('第 1/3 块')
  await expect(debugBar).toContainText('电平触发')
  await expect(debugBar).toContainText('trig = 1')
  await expect(page.locator('.flow-node-debug-current')).toHaveAttribute('data-block-id', 'trigger')
  await expect(
    page.locator('.flow-node[data-block-id="trigger"] .flow-port-debug-value'),
  ).toHaveText('1')
  await expect(triggerTask).toHaveClass(/is-done/)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('2 / 6')
  await expect(card).toContainText('触发接力')
  await debugBar.getByRole('button', { name: '下一块' }).click()
  await expect(debugBar).toContainText('第 2/3 块')
  await expect(page.locator('.flow-node-debug-current')).toHaveAttribute('data-block-id', 'a')
  await expect(
    page.locator('.flow-node[data-block-id="a"] .flow-port-debug-value').first(),
  ).toHaveText('1')
  await expect(
    page.locator('.flow-node[data-block-id="a"] .flow-port-debug-value').last(),
  ).toHaveText('1')
  await debugBar.getByRole('button', { name: '下一块' }).click()
  await expect(debugBar).toContainText('第 3/3 块')
  await expect(debugBar).toContainText('本 tick 完成')
  await expect(page.locator('.flow-node-debug-current')).toHaveAttribute('data-block-id', 'b')
  await expect(
    page.locator('.flow-node[data-block-id="b"] .flow-port-debug-value').first(),
  ).toHaveText('1')
  await expect(page.locator('.run-status')).toContainText('tick 1')
  await expect(card.locator('[data-testid="tutorial-task"]')).toHaveClass(/is-done/)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('3 / 6')
  await expect(card).toContainText('让触发源停发')
  await conditionNode.click()
  await expect(card).toContainText('右侧已显示「条件」的参数')
  const conditionInput = page.locator('.inspector input[type="number"]').first()
  await conditionInput.fill('0')
  await expect(card).toContainText('数值已改为 0')
  await expect(card.locator('[data-testid="tutorial-task"]')).toHaveClass(/is-done/)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('4 / 6')
  await expect(card).toContainText('触发输出变 0')
  await debugButton.click()
  await expect(debugBar).toContainText('电平触发')
  await expect(debugBar).toContainText('trig = 0')
  await expect(page.locator('.flow-node-debug-current')).toHaveAttribute('data-block-id', 'trigger')
  await expect(card.locator('[data-testid="tutorial-task"]')).toHaveClass(/is-done/)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('5 / 6')
  await expect(card).toContainText('跳过且不读取')
  await debugBar.getByRole('button', { name: '下一块' }).click()
  await expect(debugBar).toHaveClass(/is-skipped/)
  await expect(debugBar.locator('.canvas-debug-badge')).toHaveText('跳过')
  await expect(debugBar).toContainText('累加 A')
  await expect(page.locator('.flow-node-debug-current')).toHaveAttribute('data-block-id', 'a')
  await expect(page.locator('.flow-node-debug-current')).toHaveClass(/flow-node-debug-skipped/)
  const aNode = page.locator('.flow-node[data-block-id="a"]')
  await expect(aNode.locator('.flow-node-frozen-badge')).toContainText('跳过 · 不读取')
  await expect(aNode.locator('.flow-port-debug-value').first()).toHaveText('1')
  await expect(aNode.locator('.flow-port-debug-value').last()).toHaveText('0')
  await expect(card.locator('[data-testid="tutorial-task"]')).toHaveClass(/is-done/)
  await debugBar.getByRole('button', { name: '下一块' }).click()
  await expect(page.locator('.flow-node-debug-current')).toHaveAttribute('data-block-id', 'b')
  const bNode = page.locator('.flow-node[data-block-id="b"]')
  await expect(bNode.locator('.flow-node-frozen-badge')).toContainText('跳过 · 不读取')
  await expect(bNode.locator('.flow-port-debug-value').first()).toHaveText('1')
  await expect(bNode.locator('.flow-port-debug-value').last()).toHaveText('0')
  await debugBar.getByRole('button', { name: '退出' }).click()
  await expect(debugBar).toBeHidden()
  await expect(page.locator('.flow-node-debug-current')).toHaveCount(0)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('6 / 6')
  await expect(card).toContainText('作用域与恢复')
  await expect(card).toContainText('触发品红')
  await expect(page.locator('.flow-layer-controls')).toBeVisible()
  await nextStep()

  // 第 3 章：信号与反馈
  await expect(card.locator('.tutorial-progress')).toHaveText('1 / 2')
  await expect(card.locator('.tutorial-chapter-current')).toContainText('信号与反馈')
  await expect(page.locator('.flow-node[data-block-id="compare"]')).toBeVisible()
  await expect(page.locator('.flow-node[data-block-id="gain"]')).toBeVisible()
  const layerControls = page.locator('.flow-layer-controls')
  await expect(layerControls).toBeVisible()
  const layerTask = card.locator('[data-testid="tutorial-task"]')
  await expect(layerTask).not.toHaveClass(/is-done/)
  const triggerEdgesBefore = await page.locator('.react-flow__edge.flow-edge-trigger').count()
  expect(triggerEdgesBefore).toBeGreaterThan(0)
  await layerControls.getByRole('button', { name: '触发流层' }).click()
  await expect(page.locator('.react-flow__edge.flow-edge-trigger')).toHaveCount(0)
  await expect(layerTask).toHaveClass(/is-done/)
  await layerControls.getByRole('button', { name: '触发流层' }).click()
  await expect(page.locator('.react-flow__edge.flow-edge-trigger')).toHaveCount(triggerEdgesBefore)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('2 / 2')
  await expect(card).toContainText('反馈回边：自动延迟一拍')
  const sumNode = page.locator('.flow-node[data-block-id="sum"]')
  await expect(sumNode).toBeVisible()
  const feedbackTask = card.locator('[data-testid="tutorial-task"]')
  await expect(feedbackTask).not.toHaveClass(/is-done/)
  await debugButton.click()
  await expect(debugBar).toBeVisible()
  await expect(page.locator('.flow-node-debug-current')).toHaveAttribute('data-block-id', 'sum')
  await expect(page.locator('.flow-node[data-block-id="sum"] .flow-port-debug-value')).toHaveText(
    '1',
  )
  await expect(feedbackTask).toHaveClass(/is-done/)
  await debugBar.getByRole('button', { name: '退出' }).click()
  await nextStep()

  // 第 4 章：组件与复用（先于函数）
  await expect(card.locator('.tutorial-progress')).toHaveText('1 / 4')
  await expect(card.locator('.tutorial-chapter-current')).toContainText('组件与复用')
  const componentNode = page.locator('.flow-node[data-block-id="comp"]')
  await expect(componentNode).toBeVisible()
  const componentEnterTask = card.locator('[data-testid="tutorial-task"]')
  await expect(componentEnterTask).not.toHaveClass(/is-done/)
  const componentBody = componentNode.locator('.flow-node-body')
  await componentBody.click()
  await page.waitForTimeout(120)
  await componentBody.click()
  const editorCard = page.locator('.component-editor-card')
  await expect(editorCard).toBeVisible()
  await expect(card).toContainText('已进入组件编辑器')
  await expect(componentEnterTask).toHaveClass(/is-done/)

  // 在组件编辑器内继续调试单步，内部块逐个高亮
  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('2 / 4')
  await expect(card).toContainText('组件内继续调试单步')
  const componentDebugTask = card.locator('[data-testid="tutorial-task"]')
  await expect(componentDebugTask).not.toHaveClass(/is-done/)
  const editorDebugButton = editorCard.locator('.component-debug-step-btn')
  await expect(editorDebugButton).toBeVisible()
  const editorDebugBar = editorCard.locator('[data-testid="canvas-debug-bar"]')
  await editorDebugButton.click()
  await expect(editorDebugBar).toBeVisible()
  await expect(editorDebugBar).toContainText('第 1/')
  await expect(editorCard.locator('.flow-node-debug-current')).toHaveAttribute(
    'data-block-id',
    'inner-in',
  )
  await editorDebugBar.getByRole('button', { name: '下一块' }).click()
  await expect(editorCard.locator('.flow-node-debug-current')).toHaveAttribute(
    'data-block-id',
    'inner-gain',
  )
  await expect(
    editorCard.locator('.flow-node[data-block-id="inner-gain"] .flow-port-debug-value').first(),
  ).toHaveText('4')
  await editorDebugBar.getByRole('button', { name: '下一块' }).click()
  await expect(editorCard.locator('.flow-node-debug-current')).toHaveAttribute(
    'data-block-id',
    'inner-out',
  )
  await editorDebugBar.getByRole('button', { name: '下一块' }).click()
  await expect(editorDebugBar).toContainText('本 tick 完成')
  await editorCard.getByRole('button', { name: '完成编辑' }).click()
  await expect(editorCard).toBeHidden()
  await expect(componentDebugTask).toHaveClass(/is-done/)
  await debugBar.getByRole('button', { name: '退出' }).click()
  await expect(debugBar).toBeHidden()

  // 扁平模式：在工程设置中勾选并应用
  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('3 / 4')
  await expect(card).toContainText('扁平模式：把组件当分组展开')
  const flatModeTask = card.locator('[data-testid="tutorial-task"]')
  await expect(flatModeTask).not.toHaveClass(/is-done/)
  await expect(card).toContainText('打开「工程设置」')
  await page.locator('.toolbar-project').click()
  const flatSettingsDialog = page.getByRole('dialog', { name: '工程设置', exact: true })
  await expect(flatSettingsDialog).toBeVisible()
  await expect(card).toContainText('工程设置已打开')
  await expect(flatModeTask).toContainText('勾选「扁平模式」')
  await expect(flatSettingsDialog.getByLabel('扁平模式')).not.toBeChecked()
  await flatSettingsDialog.getByLabel('扁平模式').check()
  await expect(card).toContainText('已勾选「扁平模式」')
  await expect(flatModeTask).toContainText('点击弹窗底部「应用」')
  await expect(flatModeTask).not.toHaveClass(/is-done/)
  await flatSettingsDialog.getByRole('button', { name: '应用', exact: true }).click()
  await expect(flatSettingsDialog).toBeHidden()
  await expect(card).toContainText('扁平模式已开启')
  await expect(page.locator('.flow-node[data-block-id="comp"]')).toHaveClass(/flow-node-flat/)
  await expect(flatModeTask).toHaveClass(/is-done/)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('4 / 4')
  await expect(card).toContainText('组件库：内置与自定义')
  await expect(page.locator('.library-panel .library-tab-active')).toHaveText('组件库')
  await expect(page.locator('.tutorial-spotlight')).toHaveCount(1)
  await nextStep()

  // 第 5 章：函数对象与 getter（先讲对象式函数，再讲 getter）
  await expect(card.locator('.tutorial-progress')).toHaveText('1 / 3')
  await expect(card.locator('.tutorial-chapter-current')).toContainText('函数对象与 getter')
  await expect(card).toContainText('对象式函数')
  await expect(page.locator('.library-panel .library-tab-active')).toHaveText('函数库')
  const getterNode = page.locator('.flow-node[data-block-id="getter"]')
  await expect(getterNode).toBeVisible()

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('2 / 3')
  await expect(card).toContainText('getter：提取对象变量')
  const getterTask = card.locator('[data-testid="tutorial-task"]')
  await expect(getterTask).not.toHaveClass(/is-done/)
  await getterNode.click()
  await expect(card).toContainText('右侧已显示 getter 字段')
  await expect(getterTask).toHaveClass(/is-done/)
  const inspector = page.locator('.inspector')
  await expect(inspector.locator('.inspector-getter-section')).toBeVisible()
  await expect(getterNode.locator('.flow-port-output')).toHaveCount(3)
  await inspector.getByRole('checkbox', { name: /上次误差/ }).uncheck()
  await expect(getterNode.locator('.flow-port-output')).toHaveCount(2)
  await inspector.getByRole('checkbox', { name: /上次误差/ }).check()
  await expect(getterNode.locator('.flow-port-output')).toHaveCount(3)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('3 / 3')
  await expect(card).toContainText('自定义函数对象')
  await expect(page.locator('.library-panel .library-tab-active')).toHaveText('函数库')
  await nextStep()

  // 第 6 章：执行顺序与顺序层（顺序层开关、拖出顺序连线、调试单步、严判 / 松判）
  await expect(card.locator('.tutorial-progress')).toHaveText('1 / 5')
  await expect(card.locator('.tutorial-chapter-current')).toContainText('执行顺序与顺序层')
  await expect(card).toContainText('顺序层')
  const bumpNode = page.locator('.flow-node[data-block-id="bump"]')
  const peekNode = page.locator('.flow-node[data-block-id="peek"]')
  await expect(bumpNode).toBeVisible()
  await expect(peekNode).toBeVisible()
  await expect(page.locator('.flow-edge-order')).toHaveCount(0)
  const orderLayerButton = page
    .locator('.flow-layer-controls')
    .getByRole('button', { name: '顺序层', exact: true })
  await expect(orderLayerButton).toHaveAttribute('aria-pressed', 'true')
  await expect(bumpNode.locator('.flow-order-handle-out')).toHaveCount(1)
  await expect(peekNode.locator('.flow-order-handle-in')).toHaveCount(1)
  await expect(page.locator('.flow-node[data-block-id="probe"] .flow-order-handle-in')).toHaveCount(
    1,
  )
  await expect(page.locator('.flow-node[data-block-id="probe"] .flow-order-handle-out')).toHaveCount(
    1,
  )
  const orderLayerTask = card.locator('[data-testid="tutorial-task"]')
  await expect(orderLayerTask).not.toHaveClass(/is-done/)
  await orderLayerButton.click()
  await expect(orderLayerButton).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.canvas')).toHaveClass(/canvas-hide-order-layer/)
  await expect(orderLayerTask).toHaveClass(/is-done/)
  await orderLayerButton.click()
  await expect(orderLayerButton).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.canvas')).not.toHaveClass(/canvas-hide-order-layer/)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('2 / 5')
  await expect(card).toContainText('拖出顺序连线')
  const orderDrawTask = card.locator('[data-testid="tutorial-task"]')
  await expect(orderDrawTask).not.toHaveClass(/is-done/)
  const orderSource = page.locator(
    '.react-flow__handle.source[data-nodeid="bump"][data-handleid="__order_out"]',
  )
  const orderTarget = page.locator(
    '.react-flow__handle.target[data-nodeid="peek"][data-handleid="__order_in"]',
  )
  await expect(orderSource).toBeVisible()
  await expect(orderTarget).toBeVisible()
  const orderSourceBox = await orderSource.boundingBox()
  const orderTargetBox = await orderTarget.boundingBox()
  if (!orderSourceBox || !orderTargetBox) {
    throw new Error('未找到顺序手柄')
  }
  await page.mouse.move(
    orderSourceBox.x + orderSourceBox.width / 2,
    orderSourceBox.y + orderSourceBox.height / 2,
  )
  await page.mouse.down()
  await page.mouse.move(
    orderTargetBox.x + orderTargetBox.width / 2,
    orderTargetBox.y + orderTargetBox.height / 2,
    { steps: 12 },
  )
  await page.mouse.up()
  await expect(page.locator('.flow-edge-order')).toHaveCount(1)
  await expect(card).toContainText('顺序连线已创建')
  await expect(orderDrawTask).toHaveClass(/is-done/)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('3 / 5')
  await expect(card).toContainText('调试单步验证顺序')
  await page.waitForTimeout(350)
  const orderDebugTask = card.locator('[data-testid="tutorial-task"]')
  await expect(orderDebugTask).not.toHaveClass(/is-done/)
  await debugButton.click()
  await expect(debugBar).toBeVisible()
  await expect(page.locator('.flow-node-debug-current')).toHaveAttribute('data-block-id', 'bump')
  await expect(card).toContainText('已执行「累加 · bump」')
  await debugBar.getByRole('button', { name: '下一块' }).click()
  await expect(page.locator('.flow-node-debug-current')).toHaveAttribute('data-block-id', 'peek')
  await expect(debugBar).toContainText('读取 · peek')
  await expect(orderDebugTask).toHaveClass(/is-done/)
  await debugBar.getByRole('button', { name: '退出' }).click()

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('4 / 5')
  await expect(card).toContainText('严判与松判')
  const orderStrictTask = card.locator('[data-testid="tutorial-task"]')
  await expect(orderStrictTask).not.toHaveClass(/is-done/)
  await expect(card).toContainText('打开「工程设置」')
  await page.locator('.toolbar-project').click()
  const settingsDialog = page.getByRole('dialog', { name: '工程设置', exact: true })
  await expect(settingsDialog).toBeVisible()
  // 打开工程设置后，教程先引导选择「严判」
  await expect(card).toContainText('工程设置已打开')
  await expect(orderStrictTask).toContainText('选择「严判」')
  await expect(orderStrictTask).not.toHaveClass(/is-done/)
  await expect(settingsDialog.getByTestId('order-policy-loose')).toBeChecked()
  await settingsDialog.getByTestId('order-policy-strict').check()
  // 点击严判后，教程继续引导点击「应用」
  await expect(card).toContainText('已选中「严判」')
  await expect(card).toContainText('点击弹窗底部')
  await expect(orderStrictTask).toContainText('点击弹窗底部「应用」')
  await expect(orderStrictTask).not.toHaveClass(/is-done/)
  await settingsDialog.getByRole('button', { name: '应用', exact: true }).click()
  await expect(settingsDialog).toBeHidden()
  await expect(card).toContainText('已选择「严判」并应用')
  await expect(orderStrictTask).toHaveClass(/is-done/)

  // 严判下删除顺序连线：诊断报并列可执行节点；撤销恢复连线后报错消失
  const orderEdgeInteraction = page.locator('.react-flow__edge.flow-edge-order .react-flow__edge-interaction')
  const orderEdgePoint = await orderEdgeInteraction.evaluate((element) => {
    const path = element as unknown as SVGPathElement
    const position = path.getPointAtLength(path.getTotalLength() / 2)
    const matrix = path.getScreenCTM()
    if (!matrix) {
      return null
    }
    const screen = new DOMPoint(position.x, position.y).matrixTransform(matrix)
    return { x: screen.x, y: screen.y }
  })
  if (!orderEdgePoint) {
    throw new Error('无法定位顺序连线')
  }
  await page.mouse.click(orderEdgePoint.x, orderEdgePoint.y)
  await expect(page.locator('.inspector-content')).toContainText('已选中顺序约束')
  await page.keyboard.press('Delete')
  await expect(page.locator('.flow-edge-order')).toHaveCount(0)
  await expect(page.locator('.status-issues')).toContainText('错误 1')
  await page.locator('.status-issues').click()
  const diagnosticsDialog = page.getByRole('dialog', { name: '工程诊断', exact: true })
  await expect(diagnosticsDialog).toContainText('严判失败')
  await expect(diagnosticsDialog).toContainText('并列可执行节点')
  await diagnosticsDialog.getByRole('button', { name: '关闭', exact: true }).last().click()
  await page.keyboard.press('Control+z')
  await expect(page.locator('.flow-edge-order')).toHaveCount(1)
  await expect(page.locator('.status-issues')).toHaveCount(0)

  await nextStep()
  await expect(card.locator('.tutorial-progress')).toHaveText('5 / 5')
  await expect(card).toContainText('教程完成，开始搭建吧')
  await expect(card).toContainText('六章完成')
  await card.getByRole('button', { name: '完成' }).click()
  await expect(card).toBeHidden()

  // 重新打开、章节切换、收起 / 展开与拖动
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('menuitem', { name: '新手教程', exact: true }).click()
  await expect(card).toBeVisible()
  await expect(card.locator('.tutorial-progress')).toHaveText('1 / 8')
  await expect(chapterTabs.getByRole('button')).toHaveCount(6)
  await chapterTabs.getByRole('button', { name: '触发与作用域' }).click()
  await expect(card.locator('.tutorial-progress')).toHaveText('1 / 6')
  await expect(page.locator('.flow-node[data-block-id="condition"]')).toBeVisible()
  await chapterTabs.getByRole('button', { name: '组件与复用' }).click()
  await expect(card.locator('.tutorial-progress')).toHaveText('1 / 4')
  await expect(page.locator('.flow-node[data-block-id="comp"]')).toBeVisible()
  await chapterTabs.getByRole('button', { name: '函数对象与 getter' }).click()
  await expect(card.locator('.tutorial-progress')).toHaveText('1 / 3')
  await expect(page.locator('.flow-node[data-block-id="getter"]')).toBeVisible()
  await chapterTabs.getByRole('button', { name: '执行顺序与顺序层' }).click()
  await expect(card.locator('.tutorial-progress')).toHaveText('1 / 5')
  await expect(page.locator('.flow-node[data-block-id="bump"]')).toBeVisible()
  await card.getByRole('button', { name: '收起教程面板' }).click()
  await expect(card).toHaveClass(/is-collapsed/)
  await expect(card.locator('.tutorial-body')).toHaveCount(0)
  await card.getByRole('button', { name: '展开教程面板' }).click()
  await expect(card).not.toHaveClass(/is-collapsed/)
  await expect(card.locator('.tutorial-body')).toBeVisible()

  const heading = card.locator('.tutorial-heading')
  const headingBox = await heading.boundingBox()
  const beforeDrag = await card.boundingBox()
  expect(headingBox).not.toBeNull()
  const dragDeltaX = (beforeDrag?.x ?? 0) > 200 ? -120 : 120
  await page.mouse.move(headingBox!.x + 20, headingBox!.y + 10)
  await page.mouse.down()
  await page.mouse.move(headingBox!.x + 20 + dragDeltaX, headingBox!.y + 50, { steps: 6 })
  await page.mouse.up()
  const afterDrag = await card.boundingBox()
  expect(Math.abs((afterDrag?.x ?? 0) - (beforeDrag?.x ?? 0))).toBeGreaterThan(60)
  await expect(card).toHaveClass(/is-manual-position/)
  await heading.dblclick()
  await expect(card).not.toHaveClass(/is-manual-position/)

  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
})
