import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { disableFileSystemAccess } from './helpers'

async function loadDemo(page: Page): Promise<void> {
  await disableFileSystemAccess(page)
  const projectText = await readFile(
    'docs/skills/loopsong-project/examples/control-flow-demo.json',
    'utf8',
  )
  await page.goto('/')
  await page.locator('[data-testid="project-file-input"]').setInputFiles({
    name: 'control-flow-demo.json',
    mimeType: 'application/json',
    buffer: Buffer.from(projectText, 'utf8'),
  })
}

test.describe('组件扁平模式与兼容性', () => {
  test('工程开启 flatMode 后组件以扁平框显示真实内部节点、端口与连线', async ({ page }) => {
    await disableFileSystemAccess(page)
    const projectText = await readFile(
      'docs/skills/loopsong-project/examples/control-flow-demo.json',
      'utf8',
    )
    const legacy = JSON.parse(projectText) as {
      presentation?: unknown
      blocks: Array<Record<string, unknown>>
    }
    legacy.presentation = { mode: 'control-flow' }
    legacy.blocks[0] = { ...legacy.blocks[0], role: 'reference', comment: '旧注释' }
    await page.goto('/')
    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'control-flow-demo.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(legacy), 'utf8'),
    })
    const flatNode = page.locator('.flow-node[data-block-id="loop_1"]')
    await expect(flatNode).toBeVisible()
    await expect(flatNode).toHaveClass(/flow-node-flat/)
    await expect(flatNode.locator('.flow-node-flat-badge')).toHaveText('扁平')
    const box = await flatNode.boundingBox()
    expect(box?.width ?? 0).toBeGreaterThan(400)

    // 内部块是真实的交互节点：显示名称、端口与参数，而不是静态预览卡片。
    const errorBlock = page.locator('.flow-node[data-block-id="loop_1::err"]')
    const ctrlBlock = page.locator('.flow-node[data-block-id="loop_1::ctrl"]')
    await expect(errorBlock).toBeVisible()
    await expect(ctrlBlock).toBeVisible()
    await expect(errorBlock.locator('.flow-node-title')).toHaveText('误差求和')
    await expect(ctrlBlock.locator('.flow-node-title')).toHaveText('比例控制器')
    await expect(errorBlock.locator('.flow-port-label')).toContainText(['a', 'b', 'y'])
    await expect(ctrlBlock.locator('.flow-node-param')).toContainText('0.4')
    await expect(page.locator('.react-flow__edge[data-id="loop_1::c_in1"]')).toHaveCount(1)
    await expect(page.locator('.react-flow__edge[data-id="loop_1::c_ctrl_out"]')).toHaveCount(1)

    await expect(flatNode.locator('.react-flow__handle.target[data-handleid="in1"]')).toHaveCount(1)
    await expect(flatNode.locator('.react-flow__handle.target[data-handleid="in2"]')).toHaveCount(1)
    await expect(
      flatNode.locator('.react-flow__handle.target[data-handleid="__trigger"]'),
    ).toHaveCount(1)
    await expect(flatNode.locator('.react-flow__handle.source[data-handleid="out1"]')).toHaveCount(
      1,
    )

    await expect(page.locator('.flow-node-role')).toHaveCount(0)
    await expect(page.locator('.flow-node-comment')).toHaveCount(0)
    await expect(flatNode).not.toHaveAttribute('data-role')
    await expect(flatNode).not.toHaveAttribute('data-comment')
  })

  test('扁平框内元件可选中、在属性面板编辑并直接拖动', async ({ page }) => {
    await loadDemo(page)
    const ctrlBlock = page.locator('.flow-node[data-block-id="loop_1::ctrl"]')
    await expect(ctrlBlock).toBeVisible()
    await ctrlBlock.click()
    await expect(ctrlBlock).toHaveClass(/flow-node-selected/)
    const inspector = page.locator('.panel.inspector')
    const nameInput = inspector.locator('input.field-input[type="text"]').first()
    await expect(nameInput).toHaveValue('比例控制器')
    await expect(inspector).toContainText('ctrl')
    await nameInput.fill('比例增益')
    await expect(ctrlBlock.locator('.flow-node-title')).toHaveText('比例增益')

    const errorBlock = page.locator('.flow-node[data-block-id="loop_1::err"]')
    const before = await errorBlock.boundingBox()
    expect(before).not.toBeNull()
    if (!before) {
      return
    }
    await page.mouse.move(before.x + before.width / 2, before.y + before.height - 14)
    await page.mouse.down()
    await page.mouse.move(before.x + before.width / 2 + 36, before.y + before.height - 14 + 24, {
      steps: 8,
    })
    await page.mouse.up()
    const after = await errorBlock.boundingBox()
    expect(after).not.toBeNull()
    expect(after!.x).toBeGreaterThan(before.x + 15)
    expect(after!.y).toBeGreaterThan(before.y + 8)
  })

  test('工程设置中的扁平模式开关可展开 / 收起组件内部结构', async ({ page }) => {
    await loadDemo(page)
    await expect(page.locator('.flow-node[data-block-id="loop_1"]')).toHaveClass(/flow-node-flat/)
    await expect(page.locator('.flow-node[data-block-id="loop_1::err"]')).toBeVisible()

    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '工程设置', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const flatSwitch = dialog.getByLabel('扁平模式')
    await expect(flatSwitch).toBeChecked()
    await flatSwitch.uncheck()
    await dialog.getByRole('button', { name: '应用', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.flow-node-flat')).toHaveCount(0)
    await expect(page.locator('.flow-node[data-block-id="loop_1::err"]')).toHaveCount(0)
    const collapsed = page.locator('.flow-node[data-block-id="loop_1"]')
    await expect(collapsed).toBeVisible()
    await expect(collapsed).toHaveClass(/flow-node-component/)

    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '工程设置', exact: true }).click()
    await expect(dialog).toBeVisible()
    await dialog.getByLabel('扁平模式').check()
    await dialog.getByRole('button', { name: '应用', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.flow-node[data-block-id="loop_1"]')).toHaveClass(/flow-node-flat/)
    await expect(page.locator('.flow-node[data-block-id="loop_1::err"]')).toBeVisible()
  })
  test('扁平框内可删除并重新连接内部连线', async ({ page }) => {
    await loadDemo(page)
    const internalEdge = page.locator('.react-flow__edge[data-id="loop_1::c_ctrl_out"]')
    await expect(internalEdge).toHaveCount(1)
    await page.waitForTimeout(600)
    const interaction = internalEdge.locator('.react-flow__edge-interaction')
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
      throw new Error('无法定位内部连线')
    }
    await page.mouse.click(point.x, point.y)
    const inspector = page.locator('.panel.inspector')
    await expect(inspector).toContainText('已选中连线')
    await inspector.getByRole('button', { name: '删除连线', exact: true }).click()
    await expect(page.locator('.react-flow__edge[data-id="loop_1::c_ctrl_out"]')).toHaveCount(0)

    // 点击源端口再点击目标节点，重新连接内部连线
    const ctrlOutHandle = page.locator(
      '.flow-node[data-block-id="loop_1::ctrl"] .react-flow__handle.source[data-handleid="y"]',
    )
    await ctrlOutHandle.click({ force: true })
    await page.locator('.flow-node[data-block-id="loop_1::out_u"]').click()
    await expect(
      page.locator('.react-flow__edge[data-id^="loop_1::"]').filter({
        has: page.locator('.react-flow__edge-path'),
      }),
    ).toHaveCount(4)
    await expect(page.locator('.flow-node[data-block-id="loop_1::out_u"]')).toBeVisible()
  })

  test('嵌套扁平组件递归展开为可交互节点并解析父级参数绑定', async ({ page }) => {
    await disableFileSystemAccess(page)
    const inner = {
      id: 'inner_gain',
      name: '内层增益',
      description: '',
      inputs: [{ id: 'x', label: '输入 x' }],
      outputs: [{ id: 'y', label: '输出 y' }],
      params: [{ id: 'k', label: '增益', kind: 'number', defaultValue: 2 }],
      blocks: [
        {
          id: 'in_x',
          type: 'componentInput',
          name: '输入 x',
          position: { x: 0, y: 0 },
          params: { portId: 'x' },
        },
        {
          id: 'gain',
          type: 'gain',
          name: '内层增益块',
          position: { x: 300, y: 0 },
          params: { k: { $param: 'k' } },
        },
        {
          id: 'out_y',
          type: 'componentOutput',
          name: '输出 y',
          position: { x: 600, y: 0 },
          params: { portId: 'y' },
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'in_x', port: 'y' }, to: { blockId: 'gain', port: 'u' } },
        { id: 'c2', from: { blockId: 'gain', port: 'y' }, to: { blockId: 'out_y', port: 'u' } },
      ],
    }
    const outer = {
      id: 'outer_gain',
      name: '外层增益',
      description: '',
      inputs: [{ id: 'x', label: '输入 x' }],
      outputs: [{ id: 'y', label: '输出 y' }],
      params: [{ id: 'k', label: '外层增益', kind: 'number', defaultValue: 2 }],
      blocks: [
        {
          id: 'in_x',
          type: 'componentInput',
          name: '输入 x',
          position: { x: 0, y: 0 },
          params: { portId: 'x' },
        },
        {
          id: 'inner_1',
          type: 'component',
          name: '内层增益',
          position: { x: 300, y: 0 },
          params: { componentId: 'inner_gain', k: { $param: 'k' } },
        },
        {
          id: 'out_y',
          type: 'componentOutput',
          name: '输出 y',
          position: { x: 1500, y: 0 },
          params: { portId: 'y' },
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'in_x', port: 'y' }, to: { blockId: 'inner_1', port: 'x' } },
        { id: 'c2', from: { blockId: 'inner_1', port: 'y' }, to: { blockId: 'out_y', port: 'u' } },
      ],
    }
    const project = {
      version: 1,
      meta: {
        name: '嵌套扁平测试',
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
      },
      global: { tickRate: 1000, mode: 'realtime' },
      flatMode: true,
      components: [inner, outer],
      blocks: [
        {
          id: 'src',
          type: 'constant',
          name: '输入',
          position: { x: 0, y: 0 },
          params: { value: 3 },
          constexpr: true,
        },
        {
          id: 'outer_1',
          type: 'component',
          name: '外层增益',
          position: { x: 300, y: 0 },
          params: { componentId: 'outer_gain', k: 4 },
        },
        {
          id: 'after',
          type: 'gain',
          name: '后级',
          position: { x: 2400, y: 0 },
          params: { k: 1 },
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'outer_1', port: 'x' } },
        { id: 'c2', from: { blockId: 'outer_1', port: 'y' }, to: { blockId: 'after', port: 'u' } },
      ],
    }
    await page.goto('/')
    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'nested-flat.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(project), 'utf8'),
    })
    const outerNode = page.locator('.flow-node[data-block-id="outer_1"]')
    const nestedNode = page.locator('.flow-node[data-block-id="outer_1::inner_1"]')
    const innerGain = page.locator('.flow-node[data-block-id="outer_1::inner_1::gain"]')
    await expect(outerNode).toHaveClass(/flow-node-flat/)
    await expect(nestedNode).toBeVisible()
    await expect(nestedNode).toHaveClass(/flow-node-flat/)
    await expect(innerGain).toBeVisible()
    // 内层 gain 的 k 绑定到外层参数 k=4，节点上应显示解析后的值
    await expect(innerGain.locator('.flow-node-param')).toContainText('4')
    await expect(page.locator('.react-flow__edge[data-id="outer_1::inner_1::c1"]')).toHaveCount(1)
    await innerGain.click()
    const inspector = page.locator('.panel.inspector')
    await expect(inspector.locator('input.field-input[type="text"]').first()).toHaveValue(
      '内层增益块',
    )
  })
})
