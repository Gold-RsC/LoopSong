import type { Page } from '@playwright/test'

export async function loadExample(page: Page): Promise<void> {
  await page.getByRole('button', { name: '文件', exact: true }).click()
  await page.getByRole('menuitem', { name: '打开示例库', exact: true }).click()
  await page.getByRole('button', { name: '载入 单相逆变器 VCM 闭环', exact: true }).click()
  await page.locator('.react-flow__node').first().waitFor()
  await page.waitForTimeout(300)
}

export async function openAbout(page: Page): Promise<void> {
  await page.getByRole('button', { name: '关于 / 开源致谢', exact: true }).click()
}

export async function saveProject(page: Page): Promise<void> {
  await page.getByRole('button', { name: '文件', exact: true }).click()
  await page.getByRole('menuitem', { name: /保存工程 JSON/ }).click()
}

export async function toggleTheme(page: Page): Promise<void> {
  const current = await page.locator('html').getAttribute('data-theme')
  const target = current === 'dark' ? 'light' : 'dark'
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
  await page.getByTestId(`theme-option-${target}`).click()
  await page.getByRole('button', { name: '应用', exact: true }).click()
}
