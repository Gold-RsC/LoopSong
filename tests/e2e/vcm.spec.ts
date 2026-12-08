import { expect, test } from '@playwright/test'

test.describe('M4 VCM 闭环示例', () => {
  test('示例无诊断错误，运行并显示 4 通道波形', async ({ page }, testInfo) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))

    await page.goto('/')
    await page.getByRole('button', { name: '示例', exact: true }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(10)
    await expect(page.locator('.status-chip.status-issues')).toHaveCount(0)

    await expect(page.locator('.scope-channels')).toContainText('参考正弦 50Hz')
    await expect(page.locator('.scope-channels')).toContainText('LC 滤波器')

    await page.getByRole('button', { name: '开始', exact: true }).click()
    await expect(page.locator('.status-chip.status-running')).toContainText('运行中')
    await expect(page.locator('.uplot')).toBeVisible()

    const tickLocator = page.locator('.status-metric').filter({ hasText: 'tick' }).first()
    await expect
      .poll(
        async () => {
          const text = (await tickLocator.textContent()) ?? ''
          const match = /tick\s+([\d,]+)/.exec(text)
          return match ? Number(match[1].replace(/,/g, '')) : 0
        },
        { timeout: 6000 },
      )
      .toBeGreaterThan(1500)

    await page.waitForTimeout(600)
    await page.screenshot({ path: testInfo.outputPath('vcm-running.png'), fullPage: true })
    await page.getByRole('button', { name: '暂停', exact: true }).click()
    expect(pageErrors).toEqual([])
  })
})
