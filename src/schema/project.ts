import { z } from 'zod'

const finiteNumber = z.number().refine(Number.isFinite, { message: '必须是有限数值' })

export const triggerSchema = z
  .object({
    period: z.number().int().min(1).max(1_000_000),
    offset: z.number().int().min(0),
    priority: z.number().int().min(-1000).max(1000),
  })
  .refine((value) => value.offset < value.period, {
    message: 'offset 必须小于 period',
    path: ['offset'],
  })

export const positionSchema = z.object({
  x: finiteNumber,
  y: finiteNumber,
})

export const blockInstanceSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  name: z.string().min(1).max(120),
  position: positionSchema,
  params: z.record(z.string(), z.unknown()),
  trigger: triggerSchema,
})

export const connectionSchema = z.object({
  id: z.string().min(1),
  from: z.object({
    blockId: z.string().min(1),
    port: z.string().min(1),
  }),
  to: z.object({
    blockId: z.string().min(1),
    port: z.string().min(1),
  }),
})

export const projectMetaSchema = z.object({
  name: z.string().min(1).max(120),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
})

export const globalSchema = z.object({
  tickRate: z.number().int().min(1).max(1_000_000),
  mode: z.enum(['realtime', 'max']),
})

export const projectSchema = z.object({
  version: z.literal(1),
  meta: projectMetaSchema,
  global: globalSchema,
  blocks: z.array(blockInstanceSchema),
  connections: z.array(connectionSchema),
})

export type TriggerConfig = z.infer<typeof triggerSchema>
export type BlockInstance = z.infer<typeof blockInstanceSchema>
export type Connection = z.infer<typeof connectionSchema>
export type ProjectMeta = z.infer<typeof projectMetaSchema>
export type GlobalConfig = z.infer<typeof globalSchema>
export type Project = z.infer<typeof projectSchema>

export function createEmptyProject(name = '未命名工程'): Project {
  const now = new Date().toISOString()
  return {
    version: 1,
    meta: { name, createdAt: now, updatedAt: now },
    global: { tickRate: 20000, mode: 'realtime' },
    blocks: [],
    connections: [],
  }
}

export class ProjectFormatError extends Error {
  readonly issues: string[]

  constructor(issues: string[]) {
    super(issues.join('；') || '工程文件格式错误')
    this.name = 'ProjectFormatError'
    this.issues = issues
  }
}

export function decodeProject(text: string): Project {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new ProjectFormatError(['文件不是合法的 JSON'])
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ProjectFormatError(['工程文件根节点必须是对象'])
  }

  const version = (raw as { version?: unknown }).version
  if (version !== 1) {
    throw new ProjectFormatError([`不支持的工程版本：${String(version)}`])
  }

  const parsed = projectSchema.safeParse(raw)
  if (!parsed.success) {
    throw new ProjectFormatError(
      parsed.error.issues.map((issue) => {
        const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''
        return `${path}${issue.message}`
      }),
    )
  }

  return parsed.data
}

export function encodeProject(project: Project): string {
  const output: Project = {
    ...project,
    meta: { ...project.meta, updatedAt: new Date().toISOString() },
  }
  return JSON.stringify(output, null, 2)
}
