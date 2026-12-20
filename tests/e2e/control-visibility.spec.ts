import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { disableFileSystemAccess } from './helpers'

test.describe('控制展示模式元数据', () => {
  test('画布显示分组、角色与注释，属性面板可编辑元数据', async ({ page }) => {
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

    const group = page.locator('.flow-group[data-group-id="loop"]')
    await expect(group).toBeVisible()
    await expect(group).toContainText('误差与控制器')
    expect(await group.evaluate((element) => getComputedStyle(element).pointerEvents)).toBe('none')

    const controller = page.locator('.flow-node[data-block-id="ctrl"]')
    await expect(controller.locator('.flow-node-role')).toHaveText('控制器')
    await expect(controller.locator('.flow-node-comment')).toBeVisible()
    await expect(controller).toHaveAttribute('data-group', 'loop')

    await controller.locator('.flow-node-title').click()
    const inspector = page.locator('.inspector')
    await expect(inspector.getByLabel('块角色')).toHaveValue('controller')
    await expect(inspector.getByLabel('所属分组')).toHaveValue('loop')
    const commentField = inspector.getByLabel('块说明')
    await expect(commentField).toHaveValue(/Kp = 0.4/)
    await commentField.fill('Kp = 0.5；从属性面板修改的说明')
    await commentField.blur()
    await expect(controller.locator('.flow-node-comment')).toHaveAttribute(
      'title',
      'Kp = 0.5；从属性面板修改的说明',
    )
    await inspector.getByLabel('块角色').selectOption('limiter')
    await expect(controller.locator('.flow-node-role')).toHaveText('限幅')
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
