import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { disableFileSystemAccess, saveProject } from './helpers'

function baseProject() {
  return {
    version: 1,
    meta: {
      name: '顺序连线 E2E',
      createdAt: '2026-12-21T00:00:00.000Z',
      updatedAt: '2026-12-21T00:00:00.000Z',
    },
    global: { tickRate: 20000, mode: 'realtime' },
    blocks: [
      {
        id: 'a',
        type: 'gain',
        name: '增益 A',
        position: { x: 160, y: 200 },
        params: { k: 2 },
        inputValues: { u: 1 },
      },
      {
        id: 'b',
        type: 'gain',
        name: '增益 B',
        position: { x: 520, y: 200 },
        params: { k: 3 },
        inputValues: { u: 1 },
      },
    ],
    connections: [],
    components: [],
  }
}

async function loadProject(page: Page, project: unknown, name = 'order.json'): Promise<void> {
  await page.goto('/')
  await page.locator('[data-testid="project-file-input"]').setInputFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project), 'utf8'),
  })
}

async function dragOrderHandle(page: Page, fromId: string, toId: string): Promise<void> {
  const source = page.locator(
    `.react-flow__handle.source[data-nodeid="${fromId}"][data-handleid="__order_out"]`,
  )
  const target = page.locator(
    `.react-flow__handle.target[data-nodeid="${toId}"][data-handleid="__order_in"]`,
  )
  await expect(source).toBeVisible()
  await expect(target).toBeVisible()
  const sourceBox = await source.boundingBox()
  const targetBox = await target.boundingBox()
  if (!sourceBox || !targetBox) {
    throw new Error('未找到顺序句柄')
  }
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, {
    steps: 12,
  })
  await page.mouse.up()
}

async function clickOrderEdge(page: Page, edgeSelector: string): Promise<void> {
  const interaction = page.locator(`${edgeSelector} .react-flow__edge-interaction`)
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
    throw new Error('无法定位顺序连线')
  }
  await page.mouse.click(point.x, point.y)
}

test.describe('顺序连线与严判 / 松判', () => {
  test('顺序层持久化、属性面板添加 / 删除 / 撤销、拒绝非法连线并保存往返', async ({ page }, testInfo) => {
    await disableFileSystemAccess(page)
    const project = { ...baseProject(), orderPolicy: 'loose' }
    await loadProject(page, project)
    await expect(page.locator('.flow-node[data-block-id="a"]')).toBeVisible()
    await expect(page.locator('.flow-node[data-block-id="b"]')).toBeVisible()
    await expect(page.locator('.flow-edge-order')).toHaveCount(0)

    const orderLayerButton = page
      .locator('.flow-layer-controls')
      .getByRole('button', { name: '顺序层', exact: true })
    const handleA = page.locator('.flow-node[data-block-id="a"] .flow-order-handle-out')
    await expect(orderLayerButton).toHaveAttribute('aria-pressed', 'true')
    await expect(handleA).toBeVisible()
    await orderLayerButton.click()
    await expect(page.locator('.canvas')).toHaveClass(/canvas-hide-order-layer/)
    await expect(handleA).toBeHidden()
    await expect(page.locator('.flow-edge-order')).toHaveCount(0)

    // 刷新后顺序层偏好保留
    await page.reload()
    await expect(orderLayerButton).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('.canvas')).toHaveClass(/canvas-hide-order-layer/)
    await orderLayerButton.click()
    await expect(orderLayerButton).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.canvas')).not.toHaveClass(/canvas-hide-order-layer/)

    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'order.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(project), 'utf8'),
    })
    await expect(page.locator('.flow-node[data-block-id="a"]')).toBeVisible()

    // 选中节点 A，在属性面板添加顺序约束 A → B
    await page.locator('.flow-node[data-block-id="a"]').click()
    const inspector = page.locator('.panel.inspector')
    await expect(inspector).toContainText('执行顺序')
    await inspector.getByLabel('顺序约束目标').selectOption('b')
    await inspector.getByRole('button', { name: '添加顺序约束', exact: true }).click()
    await expect(page.locator('.flow-edge-order')).toHaveCount(1)
    await expect(page.locator('.canvas-statusbar')).toContainText('顺序 1')
    const orderPath = page.locator('.flow-edge-order-path')
    await expect(orderPath).toHaveAttribute('marker-end', "url('#flow-order-arrow')")
    // 默认正交样式；切换系统「连线样式」为原始曲线后顺序线同步变为贝塞尔曲线
    const orthogonalPath = await orderPath.getAttribute('d')
    expect(orthogonalPath ?? '').not.toContain('C')
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
    const systemDialog = page.getByRole('dialog', { name: '系统设置' })
    await expect(systemDialog).toBeVisible()
    await systemDialog.getByTestId('edge-style-option-default').click()
    await systemDialog.getByRole('button', { name: '应用', exact: true }).click()
    await expect(systemDialog).toBeHidden()
    await expect.poll(async () => (await orderPath.getAttribute('d')) ?? '').toContain('C')
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
    await systemDialog.getByTestId('edge-style-option-orthogonal').click()
    await systemDialog.getByRole('button', { name: '应用', exact: true }).click()
    await expect(systemDialog).toBeHidden()
    await expect.poll(async () => (await orderPath.getAttribute('d')) ?? '').not.toContain('C')
    await expect(inspector).toContainText('已选中顺序约束')
    await expect(inspector).toContainText('增益 A')
    await expect(inspector).toContainText('增益 B')

    // 自环 / 重复 / 反向成环连线被拒绝
    await dragOrderHandle(page, 'a', 'a')
    await dragOrderHandle(page, 'a', 'b')
    await dragOrderHandle(page, 'b', 'a')
    await expect(page.locator('.flow-edge-order')).toHaveCount(1)

    // 保存下载 JSON 往返保留 orderPolicy / orderEdges
    const downloadPromise = page.waitForEvent('download')
    await saveProject(page)
    const download = await downloadPromise
    const savedPath = testInfo.outputPath('order-saved.json')
    await download.saveAs(savedPath)
    const saved = JSON.parse(await readFile(savedPath, 'utf8')) as {
      orderPolicy?: string
      orderEdges?: Array<{ from: string; to: string }>
    }
    expect(saved.orderPolicy).toBe('loose')
    expect(saved.orderEdges).toEqual([expect.objectContaining({ from: 'a', to: 'b' })])

    // 选中顺序连线可删除并撤销
    await clickOrderEdge(page, '.react-flow__edge.flow-edge-order')
    await expect(inspector).toContainText('已选中顺序约束')
    await inspector.getByRole('button', { name: '删除顺序约束', exact: true }).click()
    await expect(page.locator('.flow-edge-order')).toHaveCount(0)
    await page.keyboard.press('Control+z')
    await expect(page.locator('.flow-edge-order')).toHaveCount(1)

    await page.reload()
    await expect(page.locator('.react-flow__node')).toHaveCount(0)
    await page.locator('[data-testid="project-file-input"]').setInputFiles(savedPath)
    await expect(page.locator('.flow-edge-order')).toHaveCount(1)
  })

  test('严判歧义诊断、补顺序连线消除错误、切换松判并保存 orderPolicy', async ({ page }, testInfo) => {
    await disableFileSystemAccess(page)
    const project = { ...baseProject(), orderPolicy: 'strict' }
    await loadProject(page, project)
    await expect(page.locator('.status-issues')).toContainText('错误 1')
    await page.locator('.status-issues').click()
    const diagnostics = page.getByRole('dialog', { name: '工程诊断' })
    await expect(diagnostics).toContainText('严判失败')
    await expect(diagnostics).toContainText('并列可执行节点')
    await diagnostics.getByRole('button', { name: '关闭', exact: true }).last().click()

    // 严判阻止运行
    await page.locator('.toolbar').getByRole('button', { name: '开始', exact: true }).click()
    await expect(page.locator('.notice-bar')).toContainText('严判失败')
    await expect(page.locator('.run-status')).toContainText('错误')

    // 用属性面板添加 A → B 顺序约束后严判通过
    await page.locator('.flow-node[data-block-id="a"]').click()
    const inspector = page.locator('.panel.inspector')
    await inspector.getByLabel('顺序约束目标').selectOption('b')
    await inspector.getByRole('button', { name: '添加顺序约束', exact: true }).click()
    await expect(page.locator('.flow-edge-order')).toHaveCount(1)
    await expect(page.locator('.status-issues')).toHaveCount(0)

    // 保存：显式保留 strict 与 orderEdges
    const strictDownloadPromise = page.waitForEvent('download')
    await saveProject(page)
    const strictDownload = await strictDownloadPromise
    const strictPath = testInfo.outputPath('order-strict.json')
    await strictDownload.saveAs(strictPath)
    const strictSaved = JSON.parse(await readFile(strictPath, 'utf8')) as {
      orderPolicy?: string
      orderEdges?: Array<{ from: string; to: string }>
    }
    expect(strictSaved.orderPolicy).toBe('strict')
    expect(strictSaved.orderEdges).toEqual([expect.objectContaining({ from: 'a', to: 'b' })])

    // 工程设置切换松判：允许存在未排序的独立节点
    await page.locator('.toolbar-project').click()
    const settingsDialog = page.getByRole('dialog', { name: '工程设置' })
    await expect(settingsDialog).toBeVisible()
    await expect(settingsDialog.getByTestId('order-policy-strict')).toBeChecked()
    await settingsDialog.getByTestId('order-policy-loose').check()
    await settingsDialog.getByRole('button', { name: '应用', exact: true }).click()
    await expect(settingsDialog).toBeHidden()
    await expect(page.locator('.status-issues')).toHaveCount(0)

    await clickOrderEdge(page, '.react-flow__edge.flow-edge-order')
    await inspector.getByRole('button', { name: '删除顺序约束', exact: true }).click()
    await expect(page.locator('.flow-edge-order')).toHaveCount(0)
    await expect(page.locator('.status-issues')).toHaveCount(0)

    const looseDownloadPromise = page.waitForEvent('download')
    await saveProject(page)
    const looseDownload = await looseDownloadPromise
    const loosePath = testInfo.outputPath('order-loose.json')
    await looseDownload.saveAs(loosePath)
    const looseSaved = JSON.parse(await readFile(loosePath, 'utf8')) as {
      orderPolicy?: string
      orderEdges?: unknown[]
    }
    expect(looseSaved.orderPolicy).toBe('loose')
    expect(looseSaved.orderEdges).toEqual([])
  })

  test('扁平模式组件内部顺序连线可显示、选中、删除与撤销', async ({ page }) => {
    const project = {
      ...baseProject(),
      meta: { ...baseProject().meta, name: '扁平顺序组件' },
      flatMode: true,
      orderPolicy: 'strict',
      blocks: [
        {
          id: 'inst',
          type: 'component',
          name: '内部顺序组件',
          position: { x: 120, y: 140 },
          params: { componentId: 'order.comp' },
        },
      ],
      components: [
        {
          id: 'order.comp',
          name: '内部顺序组件',
          description: '',
          inputs: [],
          outputs: [],
          params: [],
          blocks: [
            {
              id: 'inner-a',
              type: 'gain',
              name: '内部先执行',
              position: { x: 40, y: 120 },
              params: { k: 2 },
              inputValues: { u: 1 },
            },
            {
              id: 'inner-b',
              type: 'gain',
              name: '内部后执行',
              position: { x: 320, y: 120 },
              params: { k: 3 },
              inputValues: { u: 1 },
            },
          ],
          connections: [],
          orderEdges: [{ id: 'ord_inner', from: 'inner-a', to: 'inner-b' }],
        },
      ],
    }
    await loadProject(page, project)
    await expect(page.locator('.flow-node[data-block-id="inst"]')).toHaveClass(/flow-node-flat/)
    await expect(
      page.locator('.flow-node[data-block-id="inst"] .flow-order-handle-out'),
    ).toHaveCount(1)
    await expect(
      page.locator('.flow-node[data-block-id="inst"] .flow-order-handle-in'),
    ).toHaveCount(1)
    await expect(page.locator('.flow-node[data-block-id="inst::inner-a"]')).toBeVisible()
    await expect(page.locator('.flow-edge-order')).toHaveCount(1)
    await expect(page.locator('.status-issues')).toHaveCount(0)

    const edgeSelector = '.react-flow__edge[data-id="order:inst::ord_inner"]'
    await expect(page.locator(edgeSelector)).toHaveCount(1)
    await clickOrderEdge(page, edgeSelector)
    await expect(page.locator('.panel.inspector')).toContainText('已选中顺序约束')
    await expect(page.locator('.panel.inspector')).toContainText('内部先执行')
    await expect(page.locator('.panel.inspector')).toContainText('内部后执行')
    await page.locator('.panel.inspector').getByRole('button', { name: '删除顺序约束', exact: true }).click()
    await expect(page.locator('.flow-edge-order')).toHaveCount(0)
    await expect(page.locator('.status-issues')).toContainText('错误 1')

    await page.keyboard.press('Control+z')
    await expect(page.locator('.flow-edge-order')).toHaveCount(1)
    await expect(page.locator('.status-issues')).toHaveCount(0)
  })
})
