import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { disableFileSystemAccess } from './helpers'

async function doubleClickNode(page: Page, locator: Locator): Promise<void> {
  await locator.click()
  await page.waitForTimeout(120)
  await locator.click()
}

test.describe('组件扁平模式与兼容性', () => {
  test('presentation=flat 的组件以扁平框显示内部块并保留组件端口', async ({ page }) => {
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
    await expect(flatNode.locator('.flat-preview-block')).toContainText(['误差求和'])
    await expect(flatNode.locator('.flat-preview-block')).toContainText(['比例控制器'])
    const box = await flatNode.boundingBox()
    expect(box?.width ?? 0).toBeGreaterThan(400)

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

  test('组件编辑器可切换画布展现：扁平模式 ↔ 节点', async ({ page }) => {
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
    const flatNode = page.locator('.flow-node[data-block-id="loop_1"]')
    await expect(flatNode).toBeVisible()
    await doubleClickNode(page, flatNode.locator('.flow-node-title'))
    const editor = page.locator('.component-editor-card')
    await expect(editor).toBeVisible()
    await expect(editor.getByLabel('画布展现')).toHaveValue('flat')
    await editor.getByLabel('画布展现').selectOption('node')
    await editor.getByRole('button', { name: '完成编辑', exact: true }).click()
    await expect(editor).toBeHidden()
    const collapsed = page.locator('.flow-node[data-block-id="loop_1"]')
    await expect(collapsed).toBeVisible()
    await expect(collapsed).not.toHaveClass(/flow-node-flat/)
  })
})
