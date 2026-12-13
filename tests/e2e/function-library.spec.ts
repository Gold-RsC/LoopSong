import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

const JS_SOURCE = `function MyGain_Init(ctx) { ctx.state = {} }
function MyGain_Reset(ctx) { ctx.state = {} }
function MyGain_Trigger(ctx) { return true }
function MyGain_Update(ctx) { return { y: 42 } }`

test('导入 JS 源码、绑定、放置运行并导出函数库', async ({ page }, testInfo) => {
  await page.goto('/')
  await page.getByRole('tab', { name: '函数库' }).click()
  await expect(page.locator('.function-library')).toContainText('算法示例')
  await expect(page.locator('.function-library')).toContainText('正弦分析器')

  await page
    .locator('[data-testid="function-library-file-input"]')
    .setInputFiles([
      { name: 'gain.js', mimeType: 'text/javascript', buffer: Buffer.from(JS_SOURCE, 'utf8') },
    ])

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('gain.js')
  const bindingInputs = dialog.locator('.function-binding-bindings input')
  await expect(bindingInputs.nth(0)).toHaveValue('MyGain_Init')
  await expect(bindingInputs.nth(1)).toHaveValue('MyGain_Update')
  await expect(bindingInputs.nth(2)).toHaveValue('MyGain_Reset')
  await expect(bindingInputs.nth(3)).toHaveValue('MyGain_Trigger')

  await dialog.getByLabel('名称', { exact: true }).fill('双倍增益')
  await dialog.getByRole('button', { name: '删除输入 u', exact: true }).click()
  await expect(dialog.locator('.cm-editor')).toBeVisible()
  await expect(dialog.locator('.function-interface-editor')).toContainText('输出')
  await dialog.getByRole('button', { name: '保存函数' }).click()
  await expect(dialog).toBeHidden()

  const item = page.locator('.function-item-row .palette-item').filter({ hasText: '双倍增益' })
  await expect(item).toBeVisible()
  await item.dragTo(page.locator('.canvas'), { targetPosition: { x: 400, y: 380 } })
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
  await item.click()
  await expect(page.locator('.react-flow__node')).toHaveCount(2)
  await expect(page.locator('.status-chip.status-issues')).toHaveCount(0)

  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.locator('.status-chip.status-running')).toBeVisible()
  await expect
    .poll(async () => {
      const text = (await page.locator('.run-status').textContent()) ?? ''
      const match = /tick\s+([\d,]+)/.exec(text)
      return match ? Number(match[1].replace(/,/g, '')) : 0
    })
    .toBeGreaterThan(5)
  await page.getByRole('button', { name: '暂停', exact: true }).click()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出函数库 本地函数' }).click()
  const download = await downloadPromise
  const path = testInfo.outputPath('local.functions.json')
  await download.saveAs(path)
  const exported = JSON.parse(await readFile(path, 'utf8')) as {
    format: string
    name: string
    functions: Array<{
      name: string
      implementation: string
    }>
  }
  expect(exported.format).toBe('loopsong-function-library')
  expect(exported.name).toBe('本地函数')
  expect(exported.functions[0]?.name).toBe('双倍增益')
  expect(exported.functions[0]?.implementation).toContain('MyGain_Update')
  expect(exported.functions[0]?.implementation).toContain('module.exports.MyGain_Update')

  await page.reload()
  await page.getByRole('tab', { name: '函数库' }).click()
  await expect(
    page.locator('.function-item-row .palette-item').filter({ hasText: '双倍增益' }),
  ).toBeVisible()
})

test('内置算法示例可拖入并另存为本地副本', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: '函数库' }).click()

  const sampleItem = page
    .locator('.function-item-row .palette-item')
    .filter({ hasText: '正弦分析器' })
  await sampleItem.dragTo(page.locator('.canvas'), { targetPosition: { x: 400, y: 380 } })
  const node = page.locator('.react-flow__node').first()
  await expect(node).toBeVisible()
  await expect(node.locator('.flow-port-trigger')).toHaveCount(1)
  await expect(node.locator('.flow-port-bool')).toHaveCount(1)

  await page.getByRole('button', { name: '编辑函数 正弦分析器', exact: true }).click()
  const sineDialog = page.getByRole('dialog')
  await expect(sineDialog.locator('.function-binding-bindings input').nth(3)).toHaveValue(
    'dataReady',
  )
  await expect(sineDialog).toContainText('Trigger 在 Update 后执行')
  await sineDialog.getByRole('button', { name: '取消' }).click()
  await expect(sineDialog).toBeHidden()

  await page.getByRole('button', { name: '编辑函数 PI 控制器', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('内置算法示例')
  await expect(dialog.locator('.cm-editor')).toBeVisible()
  await expect(dialog.locator('.function-binding-bindings input').nth(3)).toHaveValue('')
  await expect(dialog).toContainText('Trigger 未绑定')
  await dialog.getByRole('button', { name: '保存函数' }).click()
  await expect(dialog).toBeHidden()

  await expect(
    page.getByRole('button', { name: '编辑函数 PI 控制器（副本）', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: '编辑函数 PI 控制器', exact: true })).toBeVisible()
})
