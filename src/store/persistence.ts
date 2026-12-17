import {
  describeFileSystemError,
  FilePickerCanceledError,
  pickSaveFileWithTypes,
  supportsFileSystemAccess,
  writeHandleText,
} from '../lib/fileSystem'
import { encodeProject, type Project } from '../schema/project'

export const MAX_PROJECT_FILE_BYTES = 20 * 1024 * 1024

/** 工程内容签名：忽略 updatedAt，用于脏标记与保存竞态比较。 */
export function projectSignature(project: Project): string {
  const { meta, ...rest } = project
  return JSON.stringify({ ...rest, meta: { name: meta.name, createdAt: meta.createdAt } })
}

export function isJsonProjectFileName(name: string): boolean {
  return /\.json$/i.test(name.trim())
}

/** 打开工程前的文件类型与大小校验（不读取内容）。 */
export function assertValidProjectFile(file: Pick<File, 'name' | 'size'>): void {
  if (!isJsonProjectFileName(file.name)) {
    throw new Error('仅支持打开 .json 工程文件')
  }
  if (file.size > MAX_PROJECT_FILE_BYTES) {
    throw new Error('工程文件超过 20 MB 限制，已拒绝打开')
  }
}

export function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, '_').trim()
  return cleaned.length > 0 ? cleaned : 'project'
}

export function downloadText(filename: string, content: string, mime = 'text/plain'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body?.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export interface SaveTextFileOptions {
  fileName: string
  content: string
  mime?: string
  description?: string
  extensions?: string[]
  /** 是否优先使用系统「另存为」文件选择器；默认 true，批量测量导出可传 false 直接下载。 */
  interactive?: boolean
}

export interface SaveTextResult {
  ok: boolean
  canceled?: boolean
  method?: 'handle' | 'download'
  fileName?: string
  error?: string
}

/**
 * 统一文本 / JSON / Markdown 文件导出：
 * 支持 File System Access 的环境走原生另存为，否则降级为下载副本。
 */
export async function saveTextFile(options: SaveTextFileOptions): Promise<SaveTextResult> {
  const mime = options.mime ?? 'text/plain'
  const baseMime = mime.split(';')[0] ?? mime
  const extensions = options.extensions ?? [
    baseMime === 'application/json' ? '.json' : baseMime === 'text/markdown' ? '.md' : '.txt',
  ]
  if (options.interactive !== false && supportsFileSystemAccess()) {
    try {
      const handle = await pickSaveFileWithTypes(
        options.fileName,
        options.description ?? options.fileName,
        baseMime,
        extensions,
      )
      if (handle) {
        await writeHandleText(handle, options.content)
        return { ok: true, method: 'handle', fileName: handle.name }
      }
    } catch (error) {
      if (error instanceof FilePickerCanceledError) {
        return { ok: false, canceled: true }
      }
      const fallbackable =
        error instanceof Error &&
        ['NotAllowedError', 'SecurityError', 'TypeError'].includes(error.name)
      if (!fallbackable) {
        return { ok: false, error: describeFileSystemError(error) }
      }
    }
  }
  downloadText(options.fileName, options.content, mime)
  return { ok: true, method: 'download', fileName: options.fileName }
}

export function downloadProject(project: Project, fileName?: string): void {
  downloadText(
    fileName ?? `${sanitizeFileName(project.meta.name)}.json`,
    encodeProject(project),
    'application/json',
  )
}

export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('读取文件失败'))
    reader.readAsText(file, 'utf-8')
  })
}

function markdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

function compactJson(value: unknown): string {
  if (value == null) return ''
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/**
 * 生成便于复盘 / 写报告的 Markdown 工程摘要。
 */
export function buildProjectReport(project: Project): string {
  const blockNames = new Map(project.blocks.map((block) => [block.id, block.name]))
  const lines: string[] = []
  lines.push(`# ${project.meta.name} · 工程报告`, '')
  lines.push('## 基本信息', '')
  lines.push('| 项目 | 内容 |', '| --- | --- |')
  lines.push(`| 工程名称 | ${markdownCell(project.meta.name)} |`)
  lines.push(`| 创建时间 | ${project.meta.createdAt} |`)
  lines.push(`| 更新时间 | ${project.meta.updatedAt} |`)
  lines.push(`| 仿真节拍 | ${project.global.tickRate} tick/s |`)
  lines.push(`| 运行模式 | ${project.global.mode === 'realtime' ? '实时' : '尽快'} |`)
  lines.push(`| 顶层元件 | ${project.blocks.length} |`)
  lines.push(`| 顶层连线 | ${project.connections.length} |`)
  lines.push(`| 自定义组件 | ${project.components.length} |`)
  lines.push('')

  lines.push('## 顶层元件', '')
  if (project.blocks.length === 0) {
    lines.push('（无顶层元件）', '')
  } else {
    lines.push('| 名称 | 类型 | 参数 |')
    lines.push('| --- | --- | --- |')
    for (const block of project.blocks) {
      const extra = block.inputValues ? ` inputValues=${compactJson(block.inputValues)}` : ''
      const params = `${compactJson(block.params)}${extra}`
      lines.push(
        `| ${markdownCell(block.name)} | \`${markdownCell(block.type)}\` | \`${markdownCell(params)}\` |`,
      )
    }
    lines.push('')
  }

  lines.push('## 顶层连线', '')
  if (project.connections.length === 0) {
    lines.push('（无连线）', '')
  } else {
    for (const connection of project.connections) {
      const source = blockNames.get(connection.from.blockId) ?? connection.from.blockId
      const target = blockNames.get(connection.to.blockId) ?? connection.to.blockId
      lines.push(`- ${source}.${connection.from.port} → ${target}.${connection.to.port}`)
    }
    lines.push('')
  }

  const scopes = project.blocks.filter((block) => block.type === 'scope')
  if (scopes.length > 0) {
    lines.push('## 示波器配置', '')
    for (const scope of scopes) {
      lines.push(`### ${scope.name}`, '')
      lines.push('```json', JSON.stringify(scope.params, null, 2), '```', '')
    }
  }

  lines.push('## 自定义组件', '')
  if (project.components.length === 0) {
    lines.push('（无自定义组件）', '')
  } else {
    for (const component of project.components) {
      lines.push(`### ${component.name} (\`${component.id}\`)`, '')
      if (component.description.trim()) {
        lines.push(component.description.trim(), '')
      }
      lines.push(
        `- 输入：${component.inputs.map((port) => port.label).join('、') || '无'}`,
        `- 输出：${component.outputs.map((port) => port.label).join('、') || '无'}`,
        `- 参数：${component.params.map((param) => param.label).join('、') || '无'}`,
        `- 内部元件 / 连线：${component.blocks.length} / ${component.connections.length}`,
        '',
      )
    }
  }

  return `${lines.join('\n').trimEnd()}\n`
}

export function saveProjectReport(project: Project): Promise<SaveTextResult> {
  return saveTextFile({
    fileName: `${sanitizeFileName(project.meta.name)}-工程报告.md`,
    content: buildProjectReport(project),
    mime: 'text/markdown',
    description: 'Markdown 工程报告',
    extensions: ['.md'],
  })
}

export function downloadProjectReport(project: Project): void {
  downloadText(
    `${sanitizeFileName(project.meta.name)}-工程报告.md`,
    buildProjectReport(project),
    'text/markdown',
  )
}
