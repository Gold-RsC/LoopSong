import type { Page } from '@playwright/test'

/** 模拟不支持 File System Access API 的浏览器，让保存走下载降级路径。 */
export async function disableFileSystemAccess(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      value: undefined,
      configurable: true,
    })
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: undefined,
      configurable: true,
    })
  })
}

export async function loadExample(page: Page): Promise<void> {
  await page.getByRole('button', { name: '文件', exact: true }).click()
  await page.getByRole('menuitem', { name: '打开示例库', exact: true }).click()
  await page.getByRole('button', { name: '载入 单相逆变器 VCM 闭环', exact: true }).click()
  // 若当前工程有未保存修改，示例载入会先弹出未保存守卫；测试辅助默认不保存。
  const guard = page.locator('[data-testid="unsaved-dialog"]')
  const guarded = await guard
    .waitFor({ state: 'visible', timeout: 200 })
    .then(() => true)
    .catch(() => false)
  if (guarded) {
    await guard.getByRole('button', { name: '不保存', exact: true }).click()
  }
  await page.locator('.react-flow__node').first().waitFor()
  await page.waitForTimeout(300)
}

export async function openAbout(page: Page): Promise<void> {
  await page.getByRole('button', { name: '关于 / 开源致谢', exact: true }).click()
}

export async function saveProject(page: Page): Promise<void> {
  await page.getByRole('button', { name: '文件', exact: true }).click()
  await page.getByRole('menuitem', { name: /^保存/ }).click()
}

export async function toggleTheme(page: Page): Promise<void> {
  const current = await page.locator('html').getAttribute('data-theme')
  const target = current === 'dark' ? 'light' : 'dark'
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('menuitem', { name: '系统设置', exact: true }).click()
  await page.getByTestId(`theme-option-${target}`).click()
  await page.getByRole('button', { name: '应用', exact: true }).click()
}
