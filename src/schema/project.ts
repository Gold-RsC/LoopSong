import { z } from 'zod'
import { isForcedConstexprType } from '../blocks/catalog'
import { testbenchSchema } from './testbench'

const finiteNumber = z.number().refine(Number.isFinite, { message: '必须是有限数值' })
const aliasKeyPattern = /^[A-Za-z_][A-Za-z0-9_]*$/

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
  /** 常量表达式：输入满足常数条件时只在启动阶段求值一次。 */
  constexpr: z.boolean().optional(),
  /**
   * 未连接输入端口时使用的直接设定常数，键为输入端口 id。
   * 端口实际连线时该值自动停用，不参与仿真。
   */
  inputValues: z.record(z.string(), finiteNumber).optional(),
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

/** 纯执行顺序约束：同一张图内 from 必须先于 to 调度，不传递数据 / 触发。 */
export const orderEdgeSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
})

export const orderPolicySchema = z.enum(['loose', 'strict'])

export const projectMetaSchema = z.object({
  name: z.string().min(1).max(120),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
})

export const globalSchema = z.object({
  tickRate: z.number().int().min(1).max(1_000_000),
  mode: z.enum(['realtime', 'max']),
})

export const componentPortSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(80),
  unit: z.string().max(40).optional(),
  /** 端口信号类型；缺省按 number 处理。 */
  kind: z.enum(['number', 'bool', 'trigger']).optional(),
  /** 可选组件输入端口可以不接线；未接时内部读到 0。 */
  optional: z.boolean().optional(),
})

export const componentParamSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(80),
  kind: z.enum(['number', 'text', 'boolean', 'select', 'json']),
  defaultValue: z.unknown(),
  unit: z.string().max(40).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  help: z.string().max(300).optional(),
})

export const functionMethodSchema = z.object({
  name: z.string().min(1).max(120),
  label: z.string().max(120).optional(),
  description: z.string().max(1000).optional(),
  /** 按顺序映射到方法调用的实参；id 同时作为函数调用节点的输入端口 id。 */
  inputs: z.array(componentPortSchema).default([]),
  /** 返回值映射到这些输出端口；kind 决定信号语义与颜色。 */
  outputs: z.array(componentPortSchema).default([]),
})

/** getter 可读取的内部状态字段：只读快照，由 getter 调用节点按需选择。 */
export const functionGetterFieldSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().max(120).optional(),
  unit: z.string().max(40).optional(),
  /** 字段信号语义；缺省按 number 处理。 */
  kind: z.enum(['number', 'bool', 'trigger']).optional(),
})

/**
 * 特殊固定钩子 getter：每个函数对象模块必须提供。
 * 源码导出同名只读方法，返回内部状态快照对象；不改变实例状态。
 */
export const functionGetterSchema = z.object({
  name: z.string().min(1).max(120).default('get'),
  label: z.string().max(120).optional(),
  description: z.string().max(1000).optional(),
  fields: z.array(functionGetterFieldSchema).default([]),
})

export const functionModuleSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(120),
  description: z.string().max(1000).default(''),
  libraryId: z.string().min(1).max(100).optional(),
  libraryName: z.string().min(1).max(120).optional(),
  /** 对象模块的 JS 源码：导出 init、普通方法与特殊 getter，创建实例时自动调用 init。 */
  source: z.string(),
  /** init 的构造参数描述；对应实例 functionInstances 中的 initArgs。 */
  params: z.array(componentParamSchema).default([]),
  methods: z.array(functionMethodSchema).default([]),
  /** 强制特殊固定钩子：getter 元数据（可读取字段声明）。 */
  getter: functionGetterSchema.optional(),
})

export const functionInstanceConfigSchema = z.object({
  id: z.string().min(1).max(120),
  moduleId: z.string().min(1).max(120),
  initArgs: z.record(z.string(), z.unknown()).default({}),
})

export const componentDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  description: z.string().max(1000).default(''),
  libraryId: z.string().min(1).max(100).optional(),
  libraryName: z.string().min(1).max(120).optional(),
  inputs: z.array(componentPortSchema),
  outputs: z.array(componentPortSchema),
  params: z.array(componentParamSchema),
  blocks: z.array(blockInstanceSchema),
  connections: z.array(connectionSchema),
  orderEdges: z.array(orderEdgeSchema).optional(),
})

export const projectSchema = z
  .object({
    version: z.literal(1),
    meta: projectMetaSchema,
    global: globalSchema,
    blocks: z.array(blockInstanceSchema),
    connections: z.array(connectionSchema),
    /** 执行顺序判定模式：loose 松判（默认，不强制唯一顺序）/ strict 严判（要求唯一拓扑序）。 */
    orderPolicy: orderPolicySchema.optional(),
    /** 纯执行顺序约束（与 connections 分离，不参与信号 / 触发语义）。 */
    orderEdges: z.array(orderEdgeSchema).optional(),
    components: z.array(componentDefinitionSchema).default([]),
    functionModules: z.array(functionModuleSchema).optional(),
    functionInstances: z.array(functionInstanceConfigSchema).optional(),
    /** 扁平模式：开启后画布上的组件以扁平框展开显示可交互的内部结构。 */
    flatMode: z.boolean().optional(),
    /** 信号别名：别名 -> 运行时信号 blockId.port / inst::inner.port。 */
    signals: z.record(z.string(), z.string().min(1)).optional(),
    /** 可选的设计目标 / 测试台：供命令行评估与 AI 调参使用，不影响正常仿真。 */
    testbench: testbenchSchema.optional(),
  })
  .superRefine((project, ctx) => {
    for (const [alias, target] of Object.entries(project.signals ?? {})) {
      if (!aliasKeyPattern.test(alias)) {
        ctx.addIssue({
          code: 'custom',
          path: ['signals', alias],
          message: `信号别名 ${alias} 只能包含字母、数字和下划线，且不能以数字开头`,
        })
      }
      if (!target.includes('.') || /\s/.test(target)) {
        ctx.addIssue({
          code: 'custom',
          path: ['signals', alias],
          message: `信号别名 ${alias} 的目标应为运行时信号 blockId.port：${target}`,
        })
      }
    }
  })

export type BlockInstance = z.infer<typeof blockInstanceSchema>
export type Connection = z.infer<typeof connectionSchema>
export type OrderEdge = z.infer<typeof orderEdgeSchema>
export type OrderPolicy = z.infer<typeof orderPolicySchema>
export type ComponentPort = z.infer<typeof componentPortSchema>
export type ComponentParam = z.infer<typeof componentParamSchema>
export type ComponentDefinition = z.infer<typeof componentDefinitionSchema>
export type FunctionMethodDefinition = z.infer<typeof functionMethodSchema>
export type FunctionGetterField = z.infer<typeof functionGetterFieldSchema>
export type FunctionGetterDefinition = z.infer<typeof functionGetterSchema>
export type FunctionModuleDefinition = z.infer<typeof functionModuleSchema>
export type FunctionInstanceConfig = z.infer<typeof functionInstanceConfigSchema>
export type { TestbenchConfig, TestbenchMetric, TestbenchScenario } from './testbench'
export type ProjectMeta = z.infer<typeof projectMetaSchema>
export type GlobalConfig = z.infer<typeof globalSchema>
export type Project = z.infer<typeof projectSchema>

/** 工程是否开启组件扁平模式。 */
export function isFlatModeEnabled(project: Pick<Project, 'flatMode'> | undefined): boolean {
  return project?.flatMode === true
}

/** 工程执行顺序判定模式；缺省为松判（loose）。 */
export function getOrderPolicy(
  project: Pick<Project, 'orderPolicy'> | undefined,
): OrderPolicy {
  return project?.orderPolicy === 'strict' ? 'strict' : 'loose'
}

export function isStrictOrderPolicy(project: Pick<Project, 'orderPolicy'> | undefined): boolean {
  return getOrderPolicy(project) === 'strict'
}

export function getOrderEdges(
  graph: { orderEdges?: OrderEdge[] } | undefined,
): OrderEdge[] {
  return graph?.orderEdges ?? []
}

export function createEmptyProject(name = '未命名工程'): Project {
  const now = new Date().toISOString()
  return {
    version: 1,
    meta: { name, createdAt: now, updatedAt: now },
    global: { tickRate: 20000, mode: 'realtime' },
    blocks: [],
    connections: [],
    components: [],
    functionModules: [],
    functionInstances: [],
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

function coerceNumericString(value: unknown): unknown {
  if (typeof value !== 'string' || value.trim() === '') {
    return value
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : value
}

/** 块类型迁移与结构固有标记：限幅并入饱和，常量源固定 constexpr。 */
function normalizeBlockTypes(project: Project): void {
  const migrate = (blocks: BlockInstance[]): void => {
    for (const block of blocks) {
      if (block.type === 'clamp') {
        block.type = 'saturation'
        block.params = { min: -1, max: 1, ...block.params }
      }
      if (isForcedConstexprType(block.type)) {
        block.constexpr = true
      }
    }
  }
  migrate(project.blocks)
  for (const component of project.components) {
    migrate(component.blocks)
  }
}

/** 兼容旧工程：组件参数曾被文本框写成字符串，这里按定义类型恢复数值。 */
export function normalizeProjectNumbers(project: Project): Project {
  const components = new Map(project.components.map((component) => [component.id, component]))
  for (const component of project.components) {
    for (const param of component.params) {
      if (param.kind === 'number') {
        param.defaultValue = coerceNumericString(param.defaultValue) as number
      }
    }
  }
  const normalizeGraph = (blocks: BlockInstance[]): void => {
    for (const block of blocks) {
      if (block.type !== 'component') {
        continue
      }
      const componentId =
        typeof block.params.componentId === 'string' ? block.params.componentId : ''
      const component = components.get(componentId)
      if (!component) {
        continue
      }
      for (const param of component.params) {
        if (param.kind !== 'number') {
          continue
        }
        const value = block.params[param.id]
        if (typeof value === 'string') {
          block.params[param.id] = coerceNumericString(value)
        }
      }
    }
  }
  normalizeGraph(project.blocks)
  for (const component of project.components) {
    normalizeGraph(component.blocks)
  }
  return project
}

function stripUtf8Bom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

export function decodeProject(text: string): Project {
  let raw: unknown
  try {
    raw = JSON.parse(stripUtf8Bom(text).trim())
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

  normalizeBlockTypes(parsed.data)
  return normalizeProjectNumbers(parsed.data)
}

export function encodeProject(project: Project, updatedAt?: string): string {
  const output: Project = structuredClone(project)
  output.meta = { ...output.meta, updatedAt: updatedAt ?? new Date().toISOString() }
  normalizeBlockTypes(output)
  return JSON.stringify(output, null, 2)
}
