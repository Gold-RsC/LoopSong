import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

const project = {
  version: 1,
  meta: {
    name: 'M2 引擎测试',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  global: { tickRate: 20000, mode: 'realtime' },
  blocks: [
    {
      id: 'fn',
      type: 'function',
      name: '正弦源',
      position: { x: 60, y: 160 },
      params: {
        waveform: 'sine',
        amplitude: 1,
        frequency: 50,
        phase: 0,
        offset: 0,
        duty: 0.5,
        startTime: 0,
        noiseSeed: 1,
      },
    },
    {
      id: 'gain',
      type: 'gain',
      name: '增益',
      position: { x: 360, y: 160 },
      params: { k: 2 },
    },
    {
      id: 'scope',
      type: 'scope',
      name: '示波器',
      position: { x: 660, y: 80 },
      params: { bufferSize: 10000, timeWindow: 0.02 },
    },
  ],
  connections: [
    {
      id: 'c1',
      from: { blockId: 'fn', port: 'y' },
      to: { blockId: 'gain', port: 'u' },
    },
    {
      id: 'c2',
      from: { blockId: 'gain', port: 'y' },
      to: { blockId: 'scope', port: 'ch1' },
    },
  ],
}

async function loadProject(
  page: import('@playwright/test').Page,
  testInfo: import('@playwright/test').TestInfo,
) {
  const path = testInfo.outputPath('m2-project.json')
  await page.goto('/')
  await page.locator('[data-testid="project-file-input"]').setInputFiles({
    name: 'm2-project.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project), 'utf8'),
  })
  await expect(page.locator('.react-flow__node')).toHaveCount(3)
  await expect(page.locator('.status-chip.status-issues')).toHaveCount(0)
  return path
}

function parseTick(text: string): number {
  const match = /tick\s+([\d,]+)/.exec(text)
  return match ? Number(match[1].replace(/,/g, '')) : NaN
}

test.describe('M2 仿真引擎与示波器', () => {
  test('运行错误显示元件、端口、tick 与输入参数', async ({ page }) => {
    await page.goto('/')
    const errorProject = {
      version: 1,
      meta: {
        name: 'M2 运行错误',
        createdAt: '2026-12-14T00:00:00.000Z',
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
      global: { tickRate: 20000, mode: 'realtime' },
      blocks: [
        {
          id: 'v1',
          type: 'variable',
          name: '大数',
          position: { x: 0, y: 0 },
          params: { initial: 1e308 },
        },
        {
          id: 'g1',
          type: 'gain',
          name: '溢出增益',
          position: { x: 240, y: 0 },
          params: { k: 10 },
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'v1', port: 'v' }, to: { blockId: 'g1', port: 'u' } },
      ],
      components: [],
    }
    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'runtime-error.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(errorProject)),
    })
    await expect(page.locator('.react-flow__node')).toHaveCount(2)

    await page.getByRole('button', { name: '开始', exact: true }).click()
    const errorChip = page.locator('button.status-chip.status-error')
    await expect(errorChip).toBeVisible()
    await expect(errorChip).toHaveAttribute('title', /输出 y/)
    await expect(page.locator('.flow-node[data-block-id="g1"]')).toHaveClass(/flow-node-error/)

    await errorChip.click()
    const dialog = page.getByRole('dialog', { name: '工程诊断' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('输出 y')
    await expect(dialog).toContainText('+Infinity')
    await expect(dialog).toContainText('tick 0')
    await expect(dialog).toContainText('输入：u=')
    await expect(dialog).toContainText('参数：k=10')
    await expect(page.locator('.diagnostic-runtime')).toHaveCount(1)
  })

  test('运行、暂停、单步与复位', async ({ page }, testInfo) => {
    await loadProject(page, testInfo)
    await expect(page.locator('.scope-chips, .scope-channels')).toContainText('增益')

    await page.getByRole('button', { name: '开始', exact: true }).click()
    await expect(page.locator('.status-chip.status-running')).toContainText('运行中')
    await expect(page.locator('.uplot')).toBeVisible()

    const tickLocator = page.locator('.status-metric').filter({ hasText: 'tick' }).first()
    await expect
      .poll(async () => parseTick((await tickLocator.textContent()) ?? ''), { timeout: 5000 })
      .toBeGreaterThan(100)

    await page.screenshot({ path: testInfo.outputPath('running.png'), fullPage: true })

    await page.getByRole('button', { name: '暂停', exact: true }).click()
    await expect(page.locator('.status-chip.status-running')).toHaveCount(0)
    const pausedTick = parseTick((await tickLocator.textContent()) ?? '')
    await page.waitForTimeout(350)
    expect(parseTick((await tickLocator.textContent()) ?? '')).toBe(pausedTick)

    await page.getByRole('button', { name: '单步', exact: true }).click()
    await expect
      .poll(async () => parseTick((await tickLocator.textContent()) ?? ''), { timeout: 3000 })
      .toBe(pausedTick + 1)

    await page.getByRole('button', { name: '复位', exact: true }).click()
    await expect
      .poll(async () => parseTick((await tickLocator.textContent()) ?? ''), { timeout: 3000 })
      .toBe(0)
  })

  test('20k 吞吐在实时模式下不掉队', async ({ page }, testInfo) => {
    await loadProject(page, testInfo)
    await expect(page.locator('.scope-chips, .scope-channels')).toContainText('增益')

    await page.getByRole('button', { name: '开始', exact: true }).click()
    const tickLocator = page.locator('.status-metric').filter({ hasText: 'tick' }).first()
    const start = Date.now()
    await expect
      .poll(async () => parseTick((await tickLocator.textContent()) ?? ''), {
        timeout: 8000,
        intervals: [200],
      })
      .toBeGreaterThanOrEqual(15000)
    const elapsed = Date.now() - start
    expect(elapsed).toBeLessThan(2500)
    await page.getByRole('button', { name: '暂停', exact: true }).click()
  })
})

test.describe('键盘运行控制', () => {
  test('Space 开始/暂停，S 单步，R 复位', async ({ page }, testInfo) => {
    await loadProject(page, testInfo)
    await page.locator('.react-flow__pane').click({ position: { x: 400, y: 300 } })
    const tickLocator = page.locator('.status-metric').filter({ hasText: 'tick' }).first()

    await page.keyboard.press('Space')
    await expect(page.locator('.status-chip.status-running')).toContainText('运行中')
    await page.keyboard.press('Space')
    await expect(page.locator('.status-chip.status-running')).toHaveCount(0)

    const pausedTick = parseTick((await tickLocator.textContent()) ?? '')
    await page.keyboard.press('s')
    await expect
      .poll(async () => parseTick((await tickLocator.textContent()) ?? ''), { timeout: 3000 })
      .toBe(pausedTick + 1)

    await page.keyboard.press('r')
    await expect
      .poll(async () => parseTick((await tickLocator.textContent()) ?? ''), { timeout: 3000 })
      .toBe(0)
  })
})

test.describe('运行中参数修改', () => {
  test('修改增益后 tick 连续且波形幅值同步变化', async ({ page }, testInfo) => {
    await loadProject(page, testInfo)
    const tickLocator = page.locator('.status-metric').filter({ hasText: 'tick' }).first()

    await page.getByRole('button', { name: '开始', exact: true }).click()
    await expect(page.locator('.status-chip.status-running')).toContainText('运行中')
    await expect
      .poll(async () => parseTick((await tickLocator.textContent()) ?? ''), { timeout: 5000 })
      .toBeGreaterThan(200)

    await page.locator('.flow-node[data-block-id="gain"]').click()
    const beforeTick = parseTick((await tickLocator.textContent()) ?? '')
    const gainField = page.locator('.inspector-content .field-row').filter({ hasText: '增益 K' })
    await gainField.locator('input').fill('5')

    await page.waitForTimeout(400)
    const afterTick = parseTick((await tickLocator.textContent()) ?? '')
    expect(afterTick).toBeGreaterThanOrEqual(beforeTick)
    expect(afterTick).toBeGreaterThan(beforeTick)

    const downloadPromise = page.waitForEvent('download')
    await page.locator('.scope-toolbar').getByRole('button', { name: '导出', exact: true }).click()
    await page.getByRole('button', { name: '导出 CSV', exact: true }).click()
    const download = await downloadPromise
    const csvPath = testInfo.outputPath('runtime-param.csv')
    await download.saveAs(csvPath)
    const rows = (await readFile(csvPath, 'utf8')).trim().split(/\r?\n/).slice(1).slice(-1000)
    const peak = Math.max(...rows.map((row) => Math.abs(Number(row.split(',')[1]))))
    expect(peak).toBeGreaterThan(4.5)

    await page.getByRole('button', { name: '暂停', exact: true }).click()
  })
})

test.describe('暂停后修改参数不重置 tick', () => {
  test('修改函数对象 init 参数后单步，tick 连续且新参数生效', async ({ page }) => {
    await page.goto('/')
    const paramProject = {
      version: 1,
      meta: {
        name: 'M2 函数参数连续',
        createdAt: '2026-12-14T00:00:00.000Z',
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
      global: { tickRate: 20000, mode: 'realtime' },
      blocks: [
        {
          id: 'zero',
          type: 'constant',
          name: '零',
          position: { x: 40, y: 80 },
          params: { value: 0 },
        },
        {
          id: 'target',
          type: 'constant',
          name: '目标 2',
          position: { x: 40, y: 220 },
          params: { value: 2 },
        },
        {
          id: 'p',
          type: 'functionCall',
          name: 'P 控制器',
          position: { x: 320, y: 140 },
          params: {
            moduleId: 'builtin.module.p',
            method: 'update',
            instanceId: 'default',
          },
        },
        {
          id: 'probe',
          type: 'probe',
          name: '数显笔',
          position: { x: 620, y: 160 },
          params: { decimals: 2 },
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'zero', port: 'v' }, to: { blockId: 'p', port: 'now' } },
        { id: 'c2', from: { blockId: 'target', port: 'v' }, to: { blockId: 'p', port: 'target' } },
        { id: 'c3', from: { blockId: 'p', port: 'out' }, to: { blockId: 'probe', port: 'u' } },
      ],
      components: [],
      functionInstances: [
        {
          id: 'default',
          moduleId: 'builtin.module.p',
          initArgs: { kp: 1, out_min: -100, out_max: 100 },
        },
      ],
    }
    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'param-sync.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(paramProject), 'utf8'),
    })
    await expect(page.locator('.react-flow__node')).toHaveCount(4)
    await expect(page.locator('.status-chip.status-issues')).toHaveCount(0)

    const tickLocator = page.locator('.status-metric').filter({ hasText: 'tick' }).first()
    await page.getByRole('button', { name: '开始', exact: true }).click()
    await expect
      .poll(async () => parseTick((await tickLocator.textContent()) ?? ''), { timeout: 5000 })
      .toBeGreaterThan(100)
    await page.getByRole('button', { name: '暂停', exact: true }).click()
    const pausedTick = parseTick((await tickLocator.textContent()) ?? '')
    expect(pausedTick).toBeGreaterThan(100)

    await page.locator('.flow-node[data-block-id="p"]').click()
    const kpField = page.locator('.inspector-content .field-row').filter({ hasText: 'Kp' })
    await kpField.locator('input').fill('3')
    await expect(page.locator('.inspector-content')).toContainText('不重置仿真 tick')

    await page.getByRole('button', { name: '单步', exact: true }).click()
    await expect
      .poll(async () => parseTick((await tickLocator.textContent()) ?? ''), { timeout: 3000 })
      .toBe(pausedTick + 1)
    await expect(page.locator('.flow-node[data-block-id="probe"] .probe-value')).toHaveText('6.00')
  })

  test('修改组件内部参数后单步，tick 连续且新参数生效', async ({ page }) => {
    await page.goto('/')
    const paramProject = {
      version: 1,
      meta: {
        name: 'M2 组件参数连续',
        createdAt: '2026-12-14T00:00:00.000Z',
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
      global: { tickRate: 20000, mode: 'max' },
      blocks: [
        {
          id: 'src',
          type: 'constant',
          name: '输入 3',
          position: { x: 40, y: 160 },
          params: { value: 3 },
        },
        {
          id: 'inst',
          type: 'component',
          name: '放大组件',
          position: { x: 320, y: 140 },
          params: { componentId: 'comp.amp' },
        },
        {
          id: 'probe',
          type: 'probe',
          name: '数显笔',
          position: { x: 620, y: 160 },
          params: { decimals: 2 },
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'inst', port: 'in1' } },
        { id: 'c2', from: { blockId: 'inst', port: 'out1' }, to: { blockId: 'probe', port: 'u' } },
      ],
      components: [
        {
          id: 'comp.amp',
          name: '放大',
          description: '',
          inputs: [{ id: 'in1', label: '输入' }],
          outputs: [{ id: 'out1', label: '输出' }],
          params: [],
          blocks: [
            {
              id: 'in',
              type: 'componentInput',
              name: '输入',
              position: { x: 40, y: 100 },
              params: { portId: 'in1' },
            },
            {
              id: 'gain',
              type: 'gain',
              name: '增益',
              position: { x: 260, y: 100 },
              params: { k: 2 },
            },
            {
              id: 'out',
              type: 'componentOutput',
              name: '输出',
              position: { x: 480, y: 100 },
              params: { portId: 'out1' },
            },
          ],
          connections: [
            {
              id: 'ic1',
              from: { blockId: 'in', port: 'y' },
              to: { blockId: 'gain', port: 'u' },
            },
            {
              id: 'ic2',
              from: { blockId: 'gain', port: 'y' },
              to: { blockId: 'out', port: 'u' },
            },
          ],
        },
      ],
    }
    await page.locator('[data-testid="project-file-input"]').setInputFiles({
      name: 'component-param-sync.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(paramProject), 'utf8'),
    })
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    const tickLocator = page.locator('.status-metric').filter({ hasText: 'tick' }).first()

    await page.getByRole('button', { name: '单步', exact: true }).click()
    await expect
      .poll(async () => parseTick((await tickLocator.textContent()) ?? ''), { timeout: 3000 })
      .toBe(1)
    await expect(page.locator('.flow-node[data-block-id="probe"] .probe-value')).toHaveText('6.00')

    const body = page.locator('.flow-node[data-block-id="inst"] .flow-node-body')
    await body.click()
    await page.waitForTimeout(120)
    await body.click()
    const editor = page.locator('.component-editor-card')
    await expect(editor).toBeVisible()
    await editor.locator('.flow-node[data-block-id="gain"] .flow-node-body').click()
    const gainField = editor.locator('.inspector-content .field-row').filter({ hasText: '增益 K' })
    await gainField.locator('input').fill('5')
    await editor.getByRole('button', { name: '完成编辑' }).click()
    await expect(editor).toBeHidden()

    await page.getByRole('button', { name: '单步', exact: true }).click()
    await expect
      .poll(async () => parseTick((await tickLocator.textContent()) ?? ''), { timeout: 3000 })
      .toBe(2)
    await expect(page.locator('.flow-node[data-block-id="probe"] .probe-value')).toHaveText('15.00')
  })
})
