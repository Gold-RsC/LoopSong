import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test.describe('M1 画布编辑器', () => {
  test('添加、撤销、示例、保存与加载', async ({ page }, testInfo) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))

    await page.goto('/')
    await expect(page.getByRole('heading', { name: '控制系统仿真器' })).toBeVisible()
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

    await page.getByRole('button', { name: '示例', exact: true }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(10)
    await expect(page.locator('.react-flow__edge')).toHaveCount(15)
    await page.waitForTimeout(300)
    await page.screenshot({ path: testInfo.outputPath('editor.png'), fullPage: true })

    await page.getByRole('button', { name: '关于 / 致谢' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: '保存', exact: true }).click()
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
    await page.locator('input[type="file"]').setInputFiles(savedPath)
    await expect(page.locator('.react-flow__node')).toHaveCount(10)
    await expect(page.locator('.react-flow__edge')).toHaveCount(15)

    expect(pageErrors).toEqual([])
  })

  test('拖拽元件库到画布', async ({ page }) => {
    await page.goto('/')
    const canvas = page.locator('.canvas')
    await page.getByRole('button', { name: /增益 gain/ }).dragTo(canvas, {
      targetPosition: { x: 700, y: 380 },
    })
    await expect(page.locator('.react-flow__node')).toHaveCount(1)
    await expect(page.locator('.flow-node[data-block-type="gain"]')).toBeVisible()
  })
})
