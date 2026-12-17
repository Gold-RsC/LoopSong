import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { disableFileSystemAccess, loadExample, openAbout, saveProject } from './helpers'

async function doubleClickNode(page: Page, locator: Locator): Promise<void> {
  await locator.click()
  await page.waitForTimeout(120)
  await locator.click()
}

async function expandLibraryGroup(page: Page, library: Locator, groupName: string): Promise<void> {
  const toggle = library
    .locator('.palette-category')
    .filter({ has: page.getByRole('heading', { name: groupName, exact: true }) })
    .locator('.library-group-toggle')
  await expect(toggle).toBeVisible()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click()
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}

test.describe('M1 画布编辑器', () => {
  test('添加、撤销、示例、保存与加载', async ({ page }, testInfo) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))

    await disableFileSystemAccess(page)
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'LoopSong' })).toBeVisible()
    await expect(page.locator('.canvas')).toBeVisible()

    await page.getByRole('button', { name: /函数发生器/ }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(1)

    await page.locator('.react-flow__node').first().click()
    await expect(page.locator('.inspector-content')).toBeVisible()
    await expect(page.locator('.inspector-content')).toContainText('函数发生器')

    await page.keyboard.press('Control+z')
    await expect(page.locator('.react-flow__node')).toHaveCount(0)
    await page.keyboard.press('Control+Shift+z')
    await expect(page.locator('.react-flow__node')).toHaveCount(1)

    await loadExample(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(10)
    await expect(page.locator('.react-flow__edge')).toHaveCount(15)
    await page.waitForTimeout(300)
    await page.screenshot({ path: testInfo.outputPath('editor.png'), fullPage: true })

    await openAbout(page)
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    const downloadPromise = page.waitForEvent('download')
    await saveProject(page)
    const download = await downloadPromise
    const savedPath = testInfo.outputPath('project.json')
    await download.saveAs(savedPath)

    const saved = JSON.parse(await readFile(savedPath, 'utf8')) as {
      blocks: unknown[]
      connections: unknown[]
    }
    expect(saved.blocks).toHaveLength(10)
    expect(saved.connections).toHaveLength(15)

    await page.reload()
    await expect(page.locator('.react-flow__node')).toHaveCount(0)
    await page.locator('[data-testid="project-file-input"]').setInputFiles(savedPath)
    await expect(page.locator('.react-flow__node')).toHaveCount(10)
    await expect(page.locator('.react-flow__edge')).toHaveCount(15)

    expect(pageErrors).toEqual([])
  })

  test('拖拽元件库到画布', async ({ page }) => {
    await page.goto('/')
    const canvas = page.locator('.canvas')
    await page.getByRole('button', { name: /增益 gain/ }).dragTo(canvas, {
      targetPosition: { x: 400, y: 380 },
    })
    await expect(page.locator('.react-flow__node')).toHaveCount(1)
    await expect(page.locator('.flow-node[data-block-type="gain"]')).toBeVisible()
  })

  test('常量固定启用 constexpr，普通元件可手动切换', async ({ page }) => {
    await page.goto('/')
    await page.locator('.palette').getByRole('button', { name: /常量/ }).first().click()
    const constantNode = page.locator('.flow-node[data-block-type="constant"]').first()
    await constantNode.click()

    const constantToggle = page.getByRole('checkbox', { name: '只在启动时求值一次' })
    await expect(constantToggle).toBeChecked()
    await expect(constantToggle).toBeDisabled()
    await expect(constantNode).toHaveAttribute('data-constexpr', 'true')
    await expect(constantNode).toHaveClass(/flow-node-constexpr/)
    await expect(constantNode.locator('.flow-node-constexpr-badge')).toHaveText('constexpr')

    const titleBox = await constantNode.locator('.flow-node-title').boundingBox()
    const badgeBox = await constantNode.locator('.flow-node-constexpr-badge').boundingBox()
    expect(titleBox).not.toBeNull()
    expect(badgeBox).not.toBeNull()
    if (titleBox && badgeBox) {
      expect(badgeBox.y).toBeLessThan(titleBox.y)
    }

    await page
      .locator('.palette')
      .getByRole('button', { name: /增益 gain/ })
      .click()
    const gainNode = page.locator('.flow-node[data-block-type="gain"]').first()
    await gainNode.click()
    const gainToggle = page.getByRole('checkbox', { name: '只在启动时求值一次' })
    await expect(gainToggle).toBeEnabled()
    await gainToggle.check()

    await expect(gainNode).toHaveAttribute('data-constexpr', 'true')
    await expect(gainNode).toHaveClass(/flow-node-constexpr/)
    await expect(gainNode.locator('.flow-node-constexpr-badge')).toHaveText('constexpr')

    await gainToggle.uncheck()
    await expect(gainNode).not.toHaveAttribute('data-constexpr', 'true')
    await expect(gainNode.locator('.flow-node-constexpr-badge')).toHaveCount(0)
  })

  test('导入只含内置组件引用的工程时自动补齐定义', async ({ page }) => {
    await page.goto('/')
    const project = {
      version: 1,
      meta: {
        name: 'AI 导入测试',
        createdAt: '2026-12-14T00:00:00.000Z',
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
      global: { tickRate: 20000, mode: 'max' },
      blocks: [
        {
          id: 'ref',
          type: 'constant',
          name: '参考',
          position: { x: 0, y: 0 },
          params: { value: 1 },
        },
        {
          id: 'fb',
          type: 'constant',
          name: '反馈',
          position: { x: 0, y: 120 },
          params: { value: 0 },
        },
        {
          id: 'pi',
          type: 'component',
          name: 'PI 控制器',
          position: { x: 240, y: 60 },
          params: { componentId: 'builtin.diansai-pi', kp: 2, ki: 40 },
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'ref', port: 'v' }, to: { blockId: 'pi', port: 'r' } },
        { id: 'c2', from: { blockId: 'fb', port: 'v' }, to: { blockId: 'pi', port: 'y' } },
      ],
      components: [],
    }
    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'ai-project.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(project)),
    })
    const node = page.locator('.flow-node[data-block-type="component"]')
    await expect(node).toHaveCount(1)
    await expect(node.locator('.flow-node-title')).toHaveText('PI 控制器')
  })

  test('逻辑元件的布尔输入端口显示绿色', async ({ page }) => {
    await page.goto('/')
    await page
      .locator('.palette')
      .getByRole('button', { name: /逻辑与/ })
      .click()
    const node = page.locator('.flow-node').first()
    await expect(node.locator('.flow-port-input.flow-port-bool')).toHaveCount(2)
    await expect(node.locator('.flow-port-output.flow-port-bool')).toHaveCount(1)
  })

  test('组件与普通元件均提供触发输入，触发库提供触发源', async ({ page }) => {
    await page.goto('/')
    await loadExample(page)
    await expect(
      page.locator(
        '.react-flow__handle.target[data-nodeid="pi-voltage"][data-handleid="__trigger"]',
      ),
    ).toBeVisible()

    const canvas = page.locator('.canvas')
    await page.getByRole('button', { name: /周期触发/ }).dragTo(canvas, {
      targetPosition: { x: 420, y: 420 },
    })
    await expect(page.locator('.flow-node[data-block-type="triggerClock"]')).toBeVisible()
    await page.getByRole('button', { name: /边沿 \/ 电平触发/ }).dragTo(canvas, {
      targetPosition: { x: 420, y: 300 },
    })
    await expect(page.locator('.flow-node[data-block-type="triggerOut"]')).toBeVisible()
    await expect(
      page.locator('.react-flow__handle.target[data-nodeid="sum-ff"][data-handleid="__trigger"]'),
    ).toBeVisible()
  })
})

test.describe('选中与快捷键', () => {
  test('点击选中元件，Delete / Backspace 删除，Ctrl+Z 撤销', async ({ page }) => {
    await page.goto('/')
    await loadExample(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(10)

    await page.locator('.flow-node[data-block-id="pi-voltage"]').click()
    await expect(page.locator('.flow-node-selected')).toHaveCount(1)
    await expect(page.locator('.inspector-content')).toContainText('pi-voltage')

    await page.keyboard.press('Delete')
    await expect(page.locator('.react-flow__node')).toHaveCount(9)
    await expect(page.locator('.inspector-content')).toHaveCount(0)

    await page.keyboard.press('Control+z')
    await expect(page.locator('.react-flow__node')).toHaveCount(10)

    await page.locator('.flow-node[data-block-id="qpr-current"]').click()
    await expect(page.locator('.flow-node-selected')).toHaveCount(1)
    await page.keyboard.press('Backspace')
    await expect(page.locator('.react-flow__node')).toHaveCount(9)
  })
})

test('从输出手柄拖到输入手柄可新增连线', async ({ page }) => {
  await page.goto('/')
  await loadExample(page)
  await expect(page.locator('.react-flow__node')).toHaveCount(10)
  await expect(page.locator('.react-flow__edge')).toHaveCount(15)

  const source = page.locator(
    '.react-flow__handle.source[data-nodeid="lc-filter"][data-handleid="out2"]',
  )
  const target = page.locator(
    '.react-flow__handle.target[data-nodeid="fn-reference"][data-handleid="amplitude"]',
  )
  const sourceBox = await source.boundingBox()
  const targetBox = await target.boundingBox()
  if (!sourceBox || !targetBox) {
    throw new Error('未找到手柄')
  }

  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, {
    steps: 12,
  })
  await page.mouse.up()
  await expect(page.locator('.react-flow__edge')).toHaveCount(16)
})

test('点击现有连线选中并可删除 / 撤销', async ({ page }) => {
  await page.goto('/')
  await loadExample(page)
  await expect(page.locator('.react-flow__edge')).toHaveCount(15)

  const interaction = page.locator('.react-flow__edge-interaction').first()
  const point = await interaction.evaluate((element) => {
    const path = element as unknown as SVGPathElement
    const position = path.getPointAtLength(path.getTotalLength() / 2)
    const matrix = path.getScreenCTM()
    if (!matrix) {
      return null
    }
    const screen = new DOMPoint(position.x, position.y).matrixTransform(matrix)
    return { x: screen.x, y: screen.y }
  })
  if (!point) {
    throw new Error('无法定位连线')
  }
  await page.mouse.click(point.x, point.y)
  await expect(page.locator('.react-flow__edge.selected')).toHaveCount(1)
  await expect(page.locator('.inspector-content')).toContainText('已选中连线')

  await page.keyboard.press('Delete')
  await expect(page.locator('.react-flow__edge')).toHaveCount(14)
  await page.keyboard.press('Control+z')
  await expect(page.locator('.react-flow__edge')).toHaveCount(15)
})

test('拖拽连线时源节点持续高亮，拖到目标节点即可连接', async ({ page }) => {
  await page.goto('/')
  await loadExample(page)
  await expect(page.locator('.react-flow__edge')).toHaveCount(15)

  const source = page.locator(
    '.react-flow__handle.source[data-nodeid="fn-reference"][data-handleid="y"]',
  )
  const targetNode = page.locator('.flow-node[data-block-id="scope-main"]')
  const sourceBox = await source.boundingBox()
  const targetBox = await targetNode.boundingBox()
  if (!sourceBox || !targetBox) {
    throw new Error('无法定位源或目标')
  }

  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(sourceBox.x + 40, sourceBox.y + 20, { steps: 4 })
  await expect(page.locator('.flow-node-connecting')).toHaveCount(1)

  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, {
    steps: 12,
  })
  await expect(page.locator('.flow-node-connecting')).toHaveCount(1)
  await page.mouse.up()

  await expect(page.locator('.react-flow__edge')).toHaveCount(16)
  await expect(page.locator('.flow-node-connecting')).toHaveCount(0)
  await expect(page.locator('.inspector-content')).toContainText('已选中连线')
})

test('点击输出手柄后点击目标节点完成连线，起点持续高亮', async ({ page }) => {
  await page.goto('/')
  await loadExample(page)
  await expect(page.locator('.react-flow__edge')).toHaveCount(15)

  const source = page.locator(
    '.react-flow__handle.source[data-nodeid="fn-reference"][data-handleid="y"]',
  )
  await source.click()
  await expect(page.locator('.flow-node-connecting')).toHaveCount(1)

  await page.locator('.flow-node[data-block-id="scope-main"]').click()
  await expect(page.locator('.react-flow__edge')).toHaveCount(16)
  await expect(page.locator('.flow-node-connecting')).toHaveCount(0)
  await expect(page.locator('.inspector-content')).toContainText('已选中连线')
})

test('Ctrl+A 全选所有元件并支持批量删除 / 撤销', async ({ page }) => {
  await page.goto('/')
  await loadExample(page)
  await expect(page.locator('.react-flow__node')).toHaveCount(10)

  await page.locator('.react-flow__pane').click({ position: { x: 400, y: 500 } })
  await page.keyboard.press('Control+a')
  await expect(page.locator('.flow-node-selected')).toHaveCount(10)

  await page.keyboard.press('Delete')
  await expect(page.locator('.react-flow__node')).toHaveCount(0)

  await page.keyboard.press('Control+z')
  await expect(page.locator('.react-flow__node')).toHaveCount(10)
})

test('从选区创建组件、编辑接口参数并返回上层', async ({ page }) => {
  await page.goto('/')
  await loadExample(page)

  await page.locator('.flow-node[data-block-id="pi-voltage"] .flow-node-body').click()
  await page
    .locator('.flow-node[data-block-id="qpr-current"] .flow-node-body')
    .click({ modifiers: ['Control'] })
  await expect(page.locator('.flow-node-selected')).toHaveCount(2)

  await page.getByRole('button', { name: '用所选元件创建组件' }).click()
  const editor = page.locator('.component-editor-card')
  await expect(editor).toBeVisible()
  await expect(editor.locator('.component-config')).toContainText('输入接口')
  await expect(editor.locator('.component-config')).toContainText('输出接口')

  await editor.getByLabel('组件名称').fill('测试组件')
  await editor.getByRole('button', { name: '+ 参数' }).click()
  await expect(editor.locator('.component-param-row')).toHaveCount(1)
  await editor.getByRole('button', { name: '保存到本地' }).click()

  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('loopsong.component-library.v1') ?? '[]').map(
      (component: { name: string }) => component.name,
    ),
  )
  expect(saved).toContain('测试组件')
  const savedIds = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('loopsong.component-library.v1') ?? '[]').map(
      (component: { id: string }) => component.id,
    ),
  )
  expect(savedIds.every((id: string) => !id.startsWith('builtin.'))).toBe(true)

  await editor.getByRole('button', { name: '完成编辑' }).click()
  await expect(editor).toBeHidden()
  const componentNode = page
    .locator('.flow-node[data-block-type="component"]')
    .filter({ hasText: '测试组件' })
  await expect(componentNode).toHaveCount(1)
  await doubleClickNode(page, componentNode.locator('.flow-node-body'))
  await expect(editor).toBeVisible()
  await expect(editor.getByLabel('组件名称')).toHaveValue('测试组件')

  await editor.getByRole('tab', { name: '组件库' }).click()
  const nestedLibrary = editor.locator('.component-library')
  await expandLibraryGroup(page, nestedLibrary, '控制器')
  const nestedPreset = nestedLibrary.getByRole('button', { name: /PI 控制器/ }).first()
  await nestedPreset.click()
  const nestedNode = editor.locator('.flow-node-selected')
  await expect(nestedNode).toHaveCount(1)
  await expect(nestedNode).toContainText('PI 控制器')
  await doubleClickNode(page, nestedNode.locator('.flow-node-body'))
  await expect(editor.locator('.component-editor-breadcrumb')).toContainText('测试组件')
  await expect(editor.locator('.component-editor-breadcrumb')).toContainText('PI 控制器')

  await editor.getByRole('button', { name: '返回上层' }).click()
  await expect(editor.getByLabel('组件名称')).toHaveValue('测试组件')
  await editor.getByRole('button', { name: '完成编辑' }).click()
  await expect(editor).toBeHidden()
})

test('点击元件或组件放置到视口中央', async ({ page }) => {
  await page.goto('/')
  const canvas = page.locator('.canvas')
  const canvasBox = await canvas.boundingBox()
  if (!canvasBox) {
    throw new Error('画布未找到')
  }
  const centerX = canvasBox.x + canvasBox.width / 2
  const centerY = canvasBox.y + canvasBox.height / 2

  await page.getByRole('button', { name: /增益 gain/ }).click()
  const gainBox = await page.locator('.flow-node[data-block-type="gain"]').boundingBox()
  expect(gainBox).not.toBeNull()
  if (gainBox) {
    expect(Math.abs(gainBox.x + gainBox.width / 2 - centerX)).toBeLessThan(60)
    expect(Math.abs(gainBox.y + gainBox.height / 2 - centerY)).toBeLessThan(70)
  }

  await page.getByRole('tab', { name: '组件库' }).click()
  const componentLibrary = page.locator('.component-library')
  await expandLibraryGroup(page, componentLibrary, '控制器')
  await componentLibrary
    .getByRole('button', { name: /PI 控制器/ })
    .first()
    .click()
  const componentBox = await page.locator('.flow-node[data-block-type="component"]').boundingBox()
  expect(componentBox).not.toBeNull()
  if (componentBox) {
    expect(Math.abs(componentBox.x + componentBox.width / 2 - centerX)).toBeLessThan(60)
    expect(Math.abs(componentBox.y + componentBox.height / 2 - centerY)).toBeLessThan(70)
  }
})

test('组件可以从组件库拖入画布，双击组件主体进入编辑', async ({ page }) => {
  await page.goto('/')
  const canvas = page.locator('.canvas')
  await page.getByRole('tab', { name: '组件库' }).click()
  const componentLibrary = page.locator('.component-library')
  await expandLibraryGroup(page, componentLibrary, '控制器')
  const preset = componentLibrary.getByRole('button', { name: /PI 控制器/ }).first()
  await preset.dragTo(canvas, { targetPosition: { x: 420, y: 320 } })
  const componentNode = page.locator('.flow-node[data-block-type="component"]')
  await expect(componentNode).toHaveCount(1)

  const editor = page.locator('.component-editor-card')
  await componentNode.locator('.flow-node-body').click()
  await expect(editor).toBeHidden()
  await page.waitForTimeout(450)
  await doubleClickNode(page, componentNode.locator('.flow-node-body'))
  await expect(editor).toBeVisible()

  const internalNodes = editor.locator('.flow-node')
  const count = await internalNodes.count()
  expect(count).toBeGreaterThan(3)
  await page.keyboard.press('Control+a')
  await expect(editor.locator('.flow-node-selected')).toHaveCount(count)
})

test('可新建空白组件并自定义接口、参数和内部块', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: '组件库' }).click()
  await page.getByRole('button', { name: /新建空白组件/ }).click()
  const editor = page.locator('.component-editor-card')
  await expect(editor).toBeVisible()
  await expect(editor.getByLabel('组件名称')).toHaveValue('新组件 1')
  await expect(editor.locator('.flow-node')).toHaveCount(0)

  await editor.getByRole('button', { name: '+ 输入' }).click()
  await editor.getByLabel('输入接口 in1 类型').selectOption('bool')
  await editor.getByRole('button', { name: '+ 输出' }).click()
  await editor.getByRole('button', { name: '+ 参数' }).click()
  await expect(editor.locator('.flow-node')).toHaveCount(3)

  await editor.getByRole('button', { name: /增益 gain/ }).click()
  await expect(editor.locator('.flow-node')).toHaveCount(4)
  await editor.getByRole('button', { name: '完成编辑' }).click()
  await expect(editor).toBeHidden()
  const componentNode = page.locator('.flow-node[data-block-type="component"]')
  await expect(componentNode).toHaveCount(1)
  await expect(componentNode.locator('.flow-port-bool')).toHaveCount(1)
  await componentNode.locator('.flow-node-body').click()
  const paramRow = page.locator('.field-row').filter({ hasText: '参数 1' })
  await expect(paramRow.locator('input[type="number"]')).toBeVisible()
})

test('组件库可以导入包含多个组件的库并按库分组', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: '组件库' }).click()
  const library = {
    format: 'loopsong-component-library',
    version: 1,
    name: '测试组件库',
    components: [
      {
        id: 'imported-demo-a',
        name: '导入组件 A',
        description: '',
        inputs: [],
        outputs: [],
        params: [],
        blocks: [],
        connections: [],
      },
      {
        id: 'imported-demo-b',
        name: '导入组件 B',
        description: '',
        inputs: [],
        outputs: [],
        params: [],
        blocks: [],
        connections: [],
      },
    ],
  }
  await page.locator('[data-testid="component-library-file-input"]').setInputFiles({
    name: 'test-library.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(library), 'utf8'),
  })
  const componentLibrary = page.locator('.component-library')
  await expect(componentLibrary).toContainText('测试组件库')
  await expect(
    componentLibrary.locator('.palette-item').filter({ hasText: '导入组件 A' }),
  ).toBeVisible()
  await expect(
    componentLibrary.locator('.palette-item').filter({ hasText: '导入组件 B' }),
  ).toBeVisible()

  page.on('dialog', (dialog) => void dialog.accept())
  await componentLibrary.getByRole('button', { name: '删除组件 导入组件 A' }).click()
  await expect(
    componentLibrary.locator('.palette-item').filter({ hasText: '导入组件 A' }),
  ).toHaveCount(0)
  await expect(
    componentLibrary.locator('.palette-item').filter({ hasText: '导入组件 B' }),
  ).toBeVisible()

  await componentLibrary.getByRole('button', { name: '删除组件库 测试组件库' }).click()
  await expect(componentLibrary).not.toContainText('测试组件库')
})

test('元件库隐藏非最小块，组件库展示组件预设', async ({ page }) => {
  await page.goto('/')
  const palette = page.locator('.palette')
  await expect(palette.getByRole('button', { name: 'LC', exact: true })).toHaveCount(0)
  await expect(palette.getByRole('button', { name: '状态空间', exact: true })).toHaveCount(0)
  await expect(palette.getByRole('button', { name: '一阶', exact: true })).toHaveCount(0)

  const logicCategory = palette.locator('.palette-category').filter({ hasText: '逻辑' })
  await expect(logicCategory).toBeVisible()
  await expect(logicCategory.getByRole('button', { name: /选择/ })).toBeVisible()
  await expect(logicCategory.getByRole('button', { name: /逻辑与/ })).toBeVisible()
  await expect(palette.getByRole('button', { name: /绝对值/ })).toBeVisible()

  await page.getByRole('tab', { name: '组件库' }).click()
  const componentLibrary = page.locator('.component-library')
  await expect(componentLibrary.getByRole('heading', { name: '内置组件' })).toHaveCount(0)
  for (const name of ['基础', '滤波', '测量', '功率级', '控制器']) {
    await expect(componentLibrary.getByRole('heading', { name })).toBeVisible()
  }
  await expandLibraryGroup(page, componentLibrary, '滤波')
  const preset = componentLibrary.getByRole('button', { name: /滑动平均滤波（5点）/ }).first()
  await expect(preset).toBeVisible()
  await preset.click()
  const componentNode = page.locator('.flow-node[data-block-type="component"]')
  await expect(componentNode).toHaveCount(1)
  await expect(componentNode).toContainText('滑动平均滤波（5点）')
})

test('组件库按来源区分内置库与工程库', async ({ page }) => {
  await page.goto('/')
  await loadExample(page)
  await page.getByRole('tab', { name: '组件库' }).click()
  const library = page.locator('.component-library')
  const builtinSection = library.locator('.library-source-section[data-library-source="builtin"]')
  const projectSection = library.locator('.library-source-section[data-library-source="project"]')
  await expect(builtinSection.locator('.library-source-label')).toHaveText('内置库')
  await expect(projectSection.locator('.library-source-label')).toHaveText('工程库')
  await expect(builtinSection.getByRole('heading', { name: '基础', exact: true })).toBeVisible()
  await expect(builtinSection.getByRole('heading', { name: '示例对象', exact: true })).toHaveCount(
    0,
  )
  await expect(projectSection.getByRole('heading', { name: '示例对象', exact: true })).toBeVisible()
  await expect(
    projectSection.locator('.palette-item').filter({ hasText: 'LC 滤波器' }),
  ).toBeVisible()
  await expect(library.locator('.library-source-section[data-library-source="local"]')).toHaveCount(
    0,
  )
})

test('控制器以组件形式分门别类，元件库不再提供控制器块', async ({ page }) => {
  await page.goto('/')
  const palette = page.locator('.palette')
  await expect(palette.getByRole('button', { name: 'PI', exact: true })).toHaveCount(0)
  await expect(palette.getByRole('button', { name: 'QPR', exact: true })).toHaveCount(0)

  await page.getByRole('tab', { name: '组件库' }).click()
  const componentLibrary = page.locator('.component-library')
  await expect(componentLibrary.getByRole('heading', { name: '控制器' })).toBeVisible()
  await expect(componentLibrary.getByRole('button', { name: '删除组件库 控制器' })).toHaveCount(0)
  await expect(componentLibrary.getByRole('button', { name: '删除组件库 基础' })).toHaveCount(0)
  await componentLibrary.getByPlaceholder('搜索组件').fill('PI 控制器')
  const item = componentLibrary.getByRole('button', { name: /PI 控制器/ }).first()
  await expect(item).toBeVisible()
  await item.click()
  const node = page.locator('.flow-node[data-block-type="component"]')
  await expect(node).toHaveCount(1)
  await expect(node).toContainText('PI 控制器')
})

test('组件库提供锁相环等组件并展示内部实现', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: '组件库' }).click()
  const componentLibrary = page.locator('.component-library')
  await expect(componentLibrary.getByRole('heading', { name: '基础' })).toBeVisible()

  await componentLibrary.getByPlaceholder('搜索组件').fill('SOGI')
  const preset = componentLibrary.getByRole('button', { name: /SOGI 单相锁相环/ }).first()
  await expect(preset).toBeVisible()
  await preset.click()
  const node = page.locator('.flow-node[data-block-type="component"]')
  await expect(node).toHaveCount(1)
  await doubleClickNode(page, node.locator('.flow-node-title'))

  const editor = page.locator('.component-editor-card')
  await expect(editor).toBeVisible()
  const nodeCount = await editor.locator('.flow-node').count()
  expect(nodeCount).toBeGreaterThan(30)
  await expect(
    editor
      .locator('.flow-node[data-block-type="component"]')
      .filter({ hasText: 'SOGI 正交信号发生器' }),
  ).toHaveCount(1)
  await expect(editor.locator('.flow-node[data-block-type="sinCos"]')).toHaveCount(1)
  expect(await editor.locator('.flow-node[data-block-type="unitDelay"]').count()).toBeGreaterThan(2)
  await expect(editor.locator('.flow-edge-feedback').first()).toBeAttached()
  await expect(editor.locator('.flow-port-delay-badge-explicit').first()).toBeVisible()
})

test('正弦分析器内部直接嵌套 SOGI 组件，不展开为底层块', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: '组件库' }).click()
  const componentLibrary = page.locator('.component-library')
  await componentLibrary.getByPlaceholder('搜索组件').fill('正弦分析器')
  await componentLibrary
    .getByRole('button', { name: /正弦分析器/ })
    .first()
    .click()
  const node = page.locator('.flow-node[data-block-type="component"]').first()
  await expect(node).toHaveCount(1)
  await doubleClickNode(page, node.locator('.flow-node-title'))

  const editor = page.locator('.component-editor-card')
  await expect(editor).toBeVisible()
  await expect(
    editor
      .locator('.flow-node[data-block-type="component"]')
      .filter({ hasText: 'SOGI 正交信号发生器' }),
  ).toHaveCount(1)
  await expect(editor.locator('.flow-node').filter({ hasText: 'SOGI ω' })).toHaveCount(0)
})

test('点击组件外部保存并退出组件编辑器', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: '组件库' }).click()
  const componentLibrary = page.locator('.component-library')
  await expandLibraryGroup(page, componentLibrary, '控制器')
  const preset = componentLibrary.getByRole('button', { name: /PI 控制器/ }).first()
  await preset.click()
  const componentNode = page.locator('.flow-node[data-block-type="component"]')
  await doubleClickNode(page, componentNode.locator('.flow-node-title'))
  const editor = page.locator('.component-editor-card')
  await expect(editor).toBeVisible()

  await page.locator('.component-editor-backdrop').click({ position: { x: 4, y: 4 } })
  await expect(editor).toBeHidden()
  await expect(componentNode).toHaveCount(1)
})
