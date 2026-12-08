import type { Page } from '@playwright/test'

export async function loadExample(page: Page): Promise<void> {
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '打开示例库', exact: true }).click()
  await page.getByRole('button', { name: '载入 单相逆变器 VCM 闭环', exact: true }).click()
}

export async function openAbout(page: Page): Promise<void> {
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '关于 / 开源致谢', exact: true }).click()
}
