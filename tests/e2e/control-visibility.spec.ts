import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { disableFileSystemAccess } from './helpers'

test.describe('控制展示模式', () => {
  test('画布不渲染分组、角色与注释，旧工程元数据被忽略', async ({ page }) => {
    await disableFileSystemAccess(page)
    const projectText = await readFile(
      'docs/skills/loopsong-project/examples/control-flow-demo.json',
      'utf8',
    )
    const legacy = JSON.parse(projectText) as {
      groups?: unknown[]
      blocks: Array<Record<string, unknown>>
    }
    legacy.groups = [{ id: 'loop', label: '误差与控制器', color: '#4ea8ff' }]
    legacy.blocks[0] = {
      ...legacy.blocks[0],
      role: 'reference',
      comment: '旧注释',
      group: 'loop',
    }
    await page.goto('/')
    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'control-flow-demo.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(legacy), 'utf8'),
    })
    const controller = page.locator('.flow-node[data-block-id="ctrl"]')
    await expect(controller).toBeVisible()

    await expect(page.locator('.flow-group')).toHaveCount(0)
    await expect(page.locator('.flow-node-role')).toHaveCount(0)
    await expect(page.locator('.flow-node-comment')).toHaveCount(0)
    await expect(controller).not.toHaveAttribute('data-role')
    await expect(controller).not.toHaveAttribute('data-group')
    await expect(controller).not.toHaveAttribute('data-comment')

    await controller.locator('.flow-node-title').click()
    const inspector = page.locator('.inspector')
    await expect(inspector.getByLabel('块角色')).toHaveCount(0)
    await expect(inspector.getByLabel('所属分组')).toHaveCount(0)
    await expect(inspector.getByLabel('块说明')).toHaveCount(0)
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
    await expect(page.locator('.flow-node[data-block-id="ctrl"]')).toBeVisible()
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('menuitem', { name: '工程设置', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('展示模式')).toHaveValue('control-flow')
    await dialog.getByLabel('展示模式').selectOption('compact')
    await dialog.getByRole('button', { name: '应用', exact: true }).click()
    await expect(dialog).toBeHidden()
  })
})
