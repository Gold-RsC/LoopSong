import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { disableFileSystemAccess } from './helpers'

async function doubleClickNode(page: Page, locator: Locator): Promise<void> {
  await locator.click()
  await page.waitForTimeout(120)
  await locator.click()
}

test.describe('控制展示模式与组件分组展现', () => {
  test('presentation=group 的组件展开为分组框并保留组件端口', async ({ page }) => {
    await disableFileSystemAccess(page)
    const projectText = await readFile(
      'docs/skills/loopsong-project/examples/control-flow-demo.json',
      'utf8',
    )
    const legacy = JSON.parse(projectText) as { blocks: Array<Record<string, unknown>> }
    legacy.blocks[0] = { ...legacy.blocks[0], role: 'reference', comment: '旧注释' }
    await page.goto('/')
    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'control-flow-demo.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(legacy), 'utf8'),
    })
    const groupNode = page.locator('.flow-node[data-block-id="loop_1"]')
    await expect(groupNode).toBeVisible()
    await expect(groupNode).toHaveClass(/flow-node-group/)
    await expect(groupNode.locator('.flow-node-group-badge')).toHaveText('分组')
    await expect(groupNode.locator('.group-preview-block')).toContainText(['误差求和'])
    await expect(groupNode.locator('.group-preview-block')).toContainText(['比例控制器'])
    const box = await groupNode.boundingBox()
    expect(box?.width ?? 0).toBeGreaterThan(500)

    await expect(groupNode.locator('.react-flow__handle.target[data-handleid="in1"]')).toHaveCount(
      1,
    )
    await expect(groupNode.locator('.react-flow__handle.target[data-handleid="in2"]')).toHaveCount(
      1,
    )
    await expect(
      groupNode.locator('.react-flow__handle.target[data-handleid="__trigger"]'),
    ).toHaveCount(1)
    await expect(groupNode.locator('.react-flow__handle.source[data-handleid="out1"]')).toHaveCount(
      1,
    )

    await expect(page.locator('.flow-group-layer')).toHaveCount(0)
    await expect(page.locator('.flow-node-role')).toHaveCount(0)
    await expect(page.locator('.flow-node-comment')).toHaveCount(0)
    await expect(groupNode).not.toHaveAttribute('data-role')
    await expect(groupNode).not.toHaveAttribute('data-comment')
  })

  test('组件编辑器可切换画布展现：分组 ↔ 节点', async ({ page }) => {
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
    const groupNode = page.locator('.flow-node[data-block-id="loop_1"]')
    await expect(groupNode).toBeVisible()
    await doubleClickNode(page, groupNode.locator('.flow-node-title'))
    const editor = page.locator('.component-editor-card')
    await expect(editor).toBeVisible()
    await expect(editor.getByLabel('画布展现')).toHaveValue('group')
    await editor.getByLabel('画布展现').selectOption('node')
    await editor.getByRole('button', { name: '完成编辑', exact: true }).click()
    await expect(editor).toBeHidden()
    const collapsed = page.locator('.flow-node[data-block-id="loop_1"]')
    await expect(collapsed).toBeVisible()
    await expect(collapsed).not.toHaveClass(/flow-node-group/)
  })

  test('工程设置可查看与切换展示模式', async ({ page }) => {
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
    await expect(page.locator('.flow-node[data-block-id="loop_1"]')).toBeVisible()
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '工程设置', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('展示模式')).toHaveValue('control-flow')
    await dialog.getByLabel('展示模式').selectOption('compact')
    await dialog.getByRole('button', { name: '应用', exact: true }).click()
    await expect(dialog).toBeHidden()
  })
})
