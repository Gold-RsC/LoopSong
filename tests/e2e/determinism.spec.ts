import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { saveProject } from './helpers'

const project = {
  version: 1,
  meta: {
    name: 'M5 噪声确定性',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  global: { tickRate: 20000, mode: 'realtime' },
  blocks: [
    {
      id: 'noise',
      type: 'function',
      name: '噪声信号',
      position: { x: 100, y: 160 },
      params: { waveform: 'noise', amplitude: 1, noiseSeed: 42 },
      trigger: { period: 1, offset: 0, priority: 0 },
    },
    {
      id: 'scope',
      type: 'scope',
      name: '示波器',
      position: { x: 460, y: 80 },
      params: { bufferSize: 20000, timeWindow: 0.02 },
      trigger: { period: 1, offset: 0, priority: 0 },
    },
  ],
  connections: [
    {
      id: 'c1',
      from: { blockId: 'noise', port: 'y' },
      to: { blockId: 'scope', port: 'ch1' },
    },
  ],
}

async function runToTicks(page: import('@playwright/test').Page, ticks: number) {
  const tickLocator = page.locator('.status-metric').filter({ hasText: 'tick' }).first()
  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect
    .poll(
      async () => {
        const text = (await tickLocator.textContent()) ?? ''
        const match = /tick\s+([\d,]+)/.exec(text)
        return match ? Number(match[1].replace(/,/g, '')) : 0
      },
      { timeout: 8000, intervals: [100] },
    )
    .toBeGreaterThan(ticks)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(page.locator('.status-chip.status-running')).toHaveCount(0)
}

async function exportCsv(page: import('@playwright/test').Page, path: string) {
  const exportToggle = page
    .locator('.scope-toolbar')
    .getByRole('button', { name: '导出', exact: true })
  if ((await exportToggle.getAttribute('aria-expanded')) !== 'true') {
    await exportToggle.click()
  }
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 CSV', exact: true }).click()
  const download = await downloadPromise
  await download.saveAs(path)
  return readFile(path, 'utf8')
}

function valueRows(csv: string): string[][] {
  return csv
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(','))
}

async function loadFixture(page: import('@playwright/test').Page) {
  await page.goto('/')
  await page.locator('[data-testid="project-file-input"]').setInputFiles({
    name: 'determinism.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project), 'utf8'),
  })
  await expect(page.locator('.react-flow__node')).toHaveCount(2)
  await expect(page.locator('.status-chip.status-issues')).toHaveCount(0)
}

test.describe('M5 确定性与持久化', () => {
  test('复位、保存 / 加载后噪声序列一致', async ({ page }, testInfo) => {
    await loadFixture(page)

    await runToTicks(page, 400)
    const first = valueRows(await exportCsv(page, testInfo.outputPath('run1.csv')))

    await page.getByRole('button', { name: '复位', exact: true }).click()
    await runToTicks(page, 400)
    const second = valueRows(await exportCsv(page, testInfo.outputPath('run2.csv')))

    expect(first.length).toBeGreaterThanOrEqual(200)
    expect(second.length).toBeGreaterThanOrEqual(200)
    expect(second.slice(0, 200)).toEqual(first.slice(0, 200))

    const downloadPromise = page.waitForEvent('download')
    await saveProject(page)
    const download = await downloadPromise
    const savedPath = testInfo.outputPath('saved.json')
    await download.saveAs(savedPath)

    await page.reload()
    await page.locator('[data-testid="project-file-input"]').setInputFiles(savedPath)
    await expect(page.locator('.react-flow__node')).toHaveCount(2)

    await runToTicks(page, 400)
    const third = valueRows(await exportCsv(page, testInfo.outputPath('run3.csv')))
    expect(third.length).toBeGreaterThanOrEqual(200)
    expect(third.slice(0, 200)).toEqual(first.slice(0, 200))
  })
})
