import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { disableFileSystemAccess } from './helpers'

async function expandLibraryGroup(page: Page, library: Locator, groupName: string): Promise<void> {
  const toggle = library
    .locator('.palette-category')
    .filter({ has: page.getByRole('heading', { name: groupName, exact: true }) })
    .locator('.library-group-toggle')
  await expect(toggle).toBeVisible()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click()
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}

const JS_SOURCE = `function init() {
  this.count = 0
}

function bump() {
  this.count += 1
  return { y: this.count }
}

module.exports = { init, bump }`

test('导入 JS 对象、放置运行并导出函数库', async ({ page }, testInfo) => {
  await disableFileSystemAccess(page)
  await page.goto('/')
  await page.getByRole('tab', { name: '函数库' }).click()
  const functionLibrary = page.locator('.function-library')
  await expandLibraryGroup(page, functionLibrary, '控制器')
  await expect(functionLibrary).toContainText('PID 控制器')
  await expandLibraryGroup(page, functionLibrary, '测量')
  await expect(functionLibrary).toContainText('正弦分析器')

  await page
    .locator('[data-testid="function-library-file-input"]')
    .setInputFiles([
      { name: 'bump.js', mimeType: 'text/javascript', buffer: Buffer.from(JS_SOURCE, 'utf8') },
    ])

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('函数对象')
  await expect(dialog.locator('.cm-editor')).toBeVisible()
  await dialog.getByLabel('名称', { exact: true }).fill('计数器')
  await dialog.getByRole('button', { name: '保存函数对象' }).click()
  await expect(dialog).toBeHidden()

  const moduleCard = page.locator('.function-module-card').filter({ hasText: '计数器' })
  await expect(moduleCard).toBeVisible()
  const method = moduleCard.locator('.palette-item').filter({ hasText: 'bump' })
  await expect(method).toBeVisible()
  await method.dragTo(page.locator('.canvas'), { targetPosition: { x: 400, y: 380 } })
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
  await method.click()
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
    modules: Array<{ name: string; source: string; methods: Array<{ name: string }> }>
  }
  expect(exported.format).toBe('loopsong-function-module-library')
  expect(exported.name).toBe('本地函数')
  expect(exported.modules[0]?.name).toBe('计数器')
  expect(exported.modules[0]?.source).toContain('this.count += 1')
  expect(exported.modules[0]?.methods.map((entry) => entry.name)).toContain('bump')

  await page.reload()
  await page.getByRole('tab', { name: '函数库' }).click()
  await expect(page.locator('.function-module-card').filter({ hasText: '计数器' })).toBeVisible()
})

test('内置函数对象可放置并另存为本地副本', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: '函数库' }).click()
  for (const heading of ['基础', '滤波', '测量', '控制器', '功率级']) {
    await expect(
      page.locator('.function-library').getByRole('heading', { name: heading, exact: true }),
    ).toBeVisible()
  }
  const functionLibrary = page.locator('.function-library')
  await expect(functionLibrary).not.toContainText('Kalman 滤波')
  await expandLibraryGroup(page, functionLibrary, '滤波')
  await expect(functionLibrary).toContainText('Kalman 滤波')
  await expandLibraryGroup(page, functionLibrary, '控制器')

  const pidCard = page.locator('.function-module-card').filter({ hasText: 'PID 控制器' })
  await pidCard
    .locator('.palette-item')
    .filter({ hasText: '更新' })
    .first()
    .dragTo(page.locator('.canvas'), {
      targetPosition: { x: 400, y: 380 },
    })
  const node = page.locator('.flow-node[data-block-type="functionCall"]').first()
  await expect(node).toBeVisible()
  await expect(node.locator('.flow-port-input.flow-port-trigger')).toHaveCount(1)
  await expect(node.locator('.react-flow__handle.target[data-handleid="__trigger"]')).toBeVisible()
  await expect(node.locator('.flow-port-output')).toHaveCount(1)
  await expect(node.locator('.flow-node-instance')).toHaveText('#default')
  await expect(pidCard.locator('[data-function-hook="init"]')).toContainText('自动')
  const getterButton = pidCard.locator('[data-function-hook="getter"]')
  await expect(getterButton).toContainText('getter')
  await getterButton.click()
  await expect(page.locator('.flow-node[data-block-type="functionCall"]')).toHaveCount(2)
  const getterNode = page.locator('.flow-node[data-getter="true"]')
  await expect(getterNode).toBeVisible()
  await expect(getterNode.locator('.flow-node-special-badge')).toHaveText('getter')
  await expect(getterNode.locator('.flow-port-output')).toHaveCount(1)
  await getterNode.click()
  const inspector = page.locator('.inspector-content')
  await expect(inspector).toContainText('同实例函数（2）')
  await expect(inspector.locator('.function-instance-member')).toHaveCount(2)
  await expect(inspector.locator('.getter-field-option')).toHaveCount(2)
  await inspector.locator('.getter-field-option').filter({ hasText: '上次误差' }).click()
  await expect(getterNode.locator('.flow-port-output')).toHaveCount(2)

  await page.getByRole('button', { name: '编辑函数对象 PID 控制器', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('内置函数对象')
  await expect(dialog.locator('.cm-editor')).toBeVisible()
  await dialog.getByRole('button', { name: '保存函数对象' }).click()
  await expect(dialog).toBeHidden()

  await expect(
    page.getByRole('button', { name: '编辑函数对象 PID 控制器（副本）', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: '编辑函数对象 PID 控制器', exact: true }),
  ).toBeVisible()
})

test('画布上双击函数节点打开函数对象编辑界面并同步修改', async ({ page }) => {
  await page.goto('/')
  const project = {
    version: 1,
    meta: {
      name: '画布双击函数编辑测试',
      createdAt: '2026-12-16T00:00:00.000Z',
      updatedAt: '2026-12-16T00:00:00.000Z',
    },
    global: { tickRate: 20000, mode: 'max' },
    blocks: [
      {
        id: 'counter_step',
        type: 'functionCall',
        name: '工程函数 · 步进',
        position: { x: 320, y: 260 },
        params: { moduleId: 'proj-mod', method: 'step', instanceId: 'default' },
      },
    ],
    connections: [],
    components: [],
    functionModules: [
      {
        id: 'proj-mod',
        name: '工程函数',
        description: '',
        libraryId: 'proj-lib',
        libraryName: '工程算法',
        source: `function init() {
  this.x = 0
}

function step() {
  this.x += 1
  return { y: this.x }
}

function get() {
  return { x: this.x }
}

module.exports = { init, step, get }`,
        params: [],
        methods: [{ name: 'step', label: '步进', inputs: [], outputs: [{ id: 'y', label: 'y' }] }],
        getter: { name: 'get', label: '读取状态', fields: [{ id: 'x', label: 'x' }] },
      },
    ],
  }
  await page.locator('[data-testid="project-file-input"]').setInputFiles({
    name: 'canvas-function-edit.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project), 'utf8'),
  })

  const node = page.locator('.flow-node[data-block-type="functionCall"]').first()
  await expect(node).toBeVisible()
  await expect(node.locator('.flow-node-title')).toHaveAttribute('title', '双击编辑函数对象')
  await node.click()
  await page.waitForTimeout(120)
  await node.click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('函数对象')
  await expect(dialog.getByLabel('名称', { exact: true })).toHaveValue('工程函数')
  const nameInput = dialog.getByLabel('名称', { exact: true })
  await nameInput.fill('工程函数改')
  await dialog.getByRole('button', { name: '保存函数对象' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('.notice-bar')).toContainText('已更新函数对象「工程函数改」')
  await expect(page.locator('.notice-bar')).toContainText('同步 1 个调用节点')

  await node.click()
  await page.waitForTimeout(120)
  await node.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(
    page.getByRole('dialog').getByLabel('名称', { exact: true }),
  ).toHaveValue('工程函数改')
})

test('函数库按来源区分内置库与工程库', async ({ page }) => {
  await page.goto('/')
  const project = {
    version: 1,
    meta: {
      name: '工程函数库测试',
      createdAt: '2026-12-16T00:00:00.000Z',
      updatedAt: '2026-12-16T00:00:00.000Z',
    },
    global: { tickRate: 20000, mode: 'max' },
    blocks: [],
    connections: [],
    components: [],
    functionModules: [
      {
        id: 'proj-mod',
        name: '工程函数',
        description: '',
        libraryId: 'proj-lib',
        libraryName: '工程算法',
        source: `function init() {
  this.x = 0
}

function step() {
  this.x += 1
  return { y: this.x }
}

module.exports = { init, step }`,
        params: [],
        methods: [{ name: 'step', label: '步进', inputs: [], outputs: [{ id: 'y', label: 'y' }] }],
      },
    ],
  }
  await page.locator('[data-testid="project-file-input"]').setInputFiles({
    name: 'project-functions.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project), 'utf8'),
  })
  await page.getByRole('tab', { name: '函数库' }).click()
  const library = page.locator('.function-library')
  const builtinSection = library.locator('.library-source-section[data-library-source="builtin"]')
  const projectSection = library.locator('.library-source-section[data-library-source="project"]')
  await expect(builtinSection.locator('.library-source-label')).toHaveText('内置库')
  await expect(projectSection.locator('.library-source-label')).toHaveText('工程库')
  await expect(projectSection.getByRole('heading', { name: '工程算法', exact: true })).toBeVisible()
  await expect(projectSection.getByText('工程函数', { exact: true })).toBeVisible()
  await expect(library.locator('.library-source-section[data-library-source="local"]')).toHaveCount(
    0,
  )
})
