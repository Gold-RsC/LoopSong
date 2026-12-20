import { findBuiltinFunctionModule } from '../functions/builtinModules'
import type { SimulationEvent } from '../schema/events'
import type { Project } from '../schema/project'
import type { RuntimeBlockOrigin } from './compile'
import { OverrideError, parseOverridePath, type OverrideTarget } from './projectOverrides'
import type { RuntimeBlock } from './runtime'
import { resolveSignalSpec } from './signalAliases'
import type { Simulation } from './simulation'

export type EventSource = 'cli-inline' | 'cli-file' | 'testbench' | 'scenario'

export interface EventBatch {
  source: EventSource
  events: SimulationEvent[]
}

export interface AppliedEventAction {
  path: string
  value: unknown
}

export interface AppliedEventRecord {
  id: string
  source: EventSource
  triggerKind: 'at' | 'when' | 'after'
  /** 触发发生的 tick（at 为计划 tick；when 为检测到条件满足的 tick；after 为父事件生效 tick）。 */
  triggerTick: number
  /** 动作开始生效的 tick（at 即自身 tick；when 为下一 tick；after 为延迟后的 tick）。 */
  effectiveTick: number
  actions: AppliedEventAction[]
  triggeredBy?: string
  condition?: { signal: string; value: number }
}

export interface EventExecutionSummary {
  total: number
  applied: number
  occurrences: number
  items: AppliedEventRecord[]
  truncated?: boolean
}

export class EventConfigError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'EventConfigError'
  }
}

export interface EventSchedulerOptions {
  project: Project
  simulation: Simulation
  origins?: RuntimeBlockOrigin[]
  batches: EventBatch[]
  onApplied?: (record: AppliedEventRecord) => void
}

interface PreparedAction {
  path: string
  value: unknown
  target: OverrideTarget
  /** 组件内部块参数动作对应的运行时块 id 列表。 */
  runtimeIds?: string[]
  functionModuleId?: string
  inputValue?: number
}

interface WhenState {
  block: RuntimeBlock
  portIndex: number
  signal: string
  op: string
  level: number
  forTicks: number
  once: boolean
  consecutive: number
  armed: boolean
  fired: boolean
}

interface EventNode {
  event: SimulationEvent
  id: string
  source: EventSource
  order: number
  triggerKind: 'at' | 'when' | 'after'
  atTick?: number
  when?: WhenState
  afterDelayTicks?: number
  afterEventId?: string
  actions: PreparedAction[]
}

interface EventOccurrence {
  node: EventNode
  triggerTick: number
  effectiveTick: number
  triggeredBy?: string
  condition?: { signal: string; value: number }
}

const MAX_RECORDED_EVENTS = 500

function compare(value: number, op: string, level: number): boolean {
  switch (op) {
    case '>':
      return value > level
    case '>=':
      return value >= level
    case '<':
      return value < level
    case '<=':
      return value <= level
    case '==':
      return value === level
    case '!=':
      return value !== level
    default:
      return false
  }
}

function resolveRuntimeSignal(
  project: Project,
  simulation: Simulation,
  spec: string,
  eventId: string,
): { block: RuntimeBlock; portIndex: number; signal: string } {
  const resolved = resolveSignalSpec(project, spec)
  const dot = resolved.lastIndexOf('.')
  if (dot <= 0 || dot === resolved.length - 1) {
    throw new EventConfigError(
      `事件 ${eventId} 的条件信号格式应为 blockId.port 或信号别名：${spec}`,
    )
  }
  const blockId = resolved.slice(0, dot)
  const port = resolved.slice(dot + 1)
  const block = simulation.blocks.find((candidate) => candidate.id === blockId)
  if (!block) {
    throw new EventConfigError(`事件 ${eventId} 的条件信号找不到运行时块 ${blockId}`)
  }
  const portIndex = block.outputPortIds.indexOf(port)
  if (portIndex < 0) {
    throw new EventConfigError(`事件 ${eventId} 的条件信号 ${resolved} 找不到输出端口 ${port}`)
  }
  return { block, portIndex, signal: resolved }
}

/**
 * 统一事件调度器：CLI 内联 / --events 文件与 testbench / scenario events 共用。
 * - `at.tick` / `at.seconds`：在目标 tick 执行前应用 action；
 * - `when`：在每个 tick 执行后检查条件（连续 forTicks 个 tick），动作在下一 tick 生效；
 * - `after`：父事件生效后再延迟指定 tick / 秒数触发。
 * 所有动作通过 Simulation 的增量更新 API 应用，不重置 tick 与历史状态。
 */
export class EventScheduler {
  private readonly nodes: EventNode[] = []
  private readonly nodeById = new Map<string, EventNode>()
  private readonly childrenByParent = new Map<string, EventNode[]>()
  private readonly pendingByTick = new Map<number, EventOccurrence[]>()
  private readonly whenNodes: EventNode[] = []
  private readonly inputValuesByBlock = new Map<string, Record<string, number>>()
  private readonly initArgsByInstance = new Map<string, Record<string, unknown>>()
  private readonly firedIds = new Set<string>()
  private readonly items: AppliedEventRecord[] = []
  private occurrenceCount = 0
  private truncated = false
  private readonly sourceCounters = new Map<EventSource, number>()

  constructor(private readonly options: EventSchedulerOptions) {
    const { project, simulation, origins = [], batches } = options
    for (const block of project.blocks) {
      if (block.inputValues) {
        this.inputValuesByBlock.set(block.id, { ...block.inputValues })
      }
    }
    for (const instance of project.functionInstances ?? []) {
      this.initArgsByInstance.set(`${instance.moduleId}\u0000${instance.id}`, {
        ...instance.initArgs,
      })
    }

    let order = 0
    for (const batch of batches) {
      for (const event of batch.events) {
        const id = event.id ?? this.nextAutoId(batch.source)
        if (this.nodeById.has(id)) {
          throw new EventConfigError(`事件 id 重复：${id}`)
        }
        const node = this.createNode(event, id, batch.source, order, project, simulation, origins)
        order += 1
        this.nodes.push(node)
        this.nodeById.set(id, node)
      }
    }

    for (const node of this.nodes) {
      if (node.triggerKind === 'at' && node.atTick !== undefined) {
        this.enqueue(node.atTick, {
          node,
          triggerTick: node.atTick,
          effectiveTick: node.atTick,
        })
      } else if (node.triggerKind === 'when') {
        this.whenNodes.push(node)
      } else if (node.triggerKind === 'after' && node.afterEventId) {
        if (node.afterEventId === node.id) {
          throw new EventConfigError(`事件 ${node.id} 不能 after 自身`)
        }
        if (!this.nodeById.has(node.afterEventId)) {
          throw new EventConfigError(
            `事件 ${node.id} 的 after 引用了不存在的事件 ${node.afterEventId}`,
          )
        }
        const children = this.childrenByParent.get(node.afterEventId) ?? []
        children.push(node)
        this.childrenByParent.set(node.afterEventId, children)
      }
    }
  }

  private nextAutoId(source: EventSource): string {
    const next = (this.sourceCounters.get(source) ?? 0) + 1
    this.sourceCounters.set(source, next)
    return `${source}-${next}`
  }

  private prepareActions(
    event: SimulationEvent,
    id: string,
    project: Project,
    origins: RuntimeBlockOrigin[],
  ): PreparedAction[] {
    const { simulation } = this.options
    return event.actions.map((action) => {
      let target: OverrideTarget
      try {
        target = parseOverridePath(action.path)
      } catch (error) {
        const message = error instanceof OverrideError ? error.message : String(error)
        throw new EventConfigError(`事件 ${id} 的 action 路径错误：${message}`, {
          cause: error,
        })
      }
      let prepared: PreparedAction = {
        path: action.path,
        value: action.value,
        target,
      }
      switch (target.kind) {
        case 'blockParam': {
          const exists = project.blocks.some((block) => block.id === target.blockId)
          if (!exists) {
            throw new EventConfigError(`事件 ${id} 的 action 找不到顶层块 ${target.blockId}`)
          }
          break
        }
        case 'blockInputValue': {
          const exists = project.blocks.some((block) => block.id === target.blockId)
          if (!exists) {
            throw new EventConfigError(`事件 ${id} 的 action 找不到顶层块 ${target.blockId}`)
          }
          if (typeof action.value !== 'number' || !Number.isFinite(action.value)) {
            throw new EventConfigError(`事件 ${id} 的输入设定值必须是有限数值：${action.path}`)
          }
          prepared = { ...prepared, inputValue: action.value }
          break
        }
        case 'functionInstance': {
          let moduleId = target.moduleId
          if (moduleId === undefined) {
            const existing = project.functionInstances?.find(
              (instance) => instance.id === target.instanceId,
            )
            if (!existing) {
              throw new EventConfigError(`事件 ${id} 的 action 找不到函数实例 ${target.instanceId}`)
            }
            moduleId = existing.moduleId
          } else {
            const known =
              (project.functionModules ?? []).some((module) => module.id === moduleId) ||
              Boolean(findBuiltinFunctionModule(moduleId))
            if (!known) {
              throw new EventConfigError(`事件 ${id} 的 action 找不到函数对象模块 ${moduleId}`)
            }
          }
          prepared = { ...prepared, functionModuleId: moduleId }
          break
        }
        case 'componentBlockParam': {
          const component = project.components.find(
            (candidate) => candidate.id === target.componentId,
          )
          if (!component) {
            throw new EventConfigError(`事件 ${id} 的 action 找不到组件 ${target.componentId}`)
          }
          const block = component.blocks.find((candidate) => candidate.id === target.blockId)
          if (!block) {
            throw new EventConfigError(
              `事件 ${id} 的 action 在组件 ${target.componentId} 中找不到块 ${target.blockId}`,
            )
          }
          const runtimeIds = origins
            .filter(
              (origin) =>
                origin.componentId === target.componentId && origin.localBlockId === target.blockId,
            )
            .map((origin) => origin.runtimeId)
            .filter((runtimeId) => simulation.blocks.some((block) => block.id === runtimeId))
          if (runtimeIds.length === 0) {
            throw new EventConfigError(
              `事件 ${id} 的目标组件 ${target.componentId}.${target.blockId} 未被实例化`,
            )
          }
          prepared = { ...prepared, runtimeIds }
          break
        }
      }
      return prepared
    })
  }

  private createNode(
    event: SimulationEvent,
    id: string,
    source: EventSource,
    order: number,
    project: Project,
    simulation: Simulation,
    origins: RuntimeBlockOrigin[],
  ): EventNode {
    const actions = this.prepareActions(event, id, project, origins)
    if (event.at) {
      const tickRate = simulation.tickRate
      const atTick =
        event.at.tick !== undefined
          ? event.at.tick
          : Math.max(0, Math.round((event.at.seconds ?? 0) * tickRate))
      return { event, id, source, order, triggerKind: 'at', atTick, actions }
    }
    if (event.when) {
      const { block, portIndex, signal } = resolveRuntimeSignal(
        project,
        simulation,
        event.when.signal,
        id,
      )
      return {
        event,
        id,
        source,
        order,
        triggerKind: 'when',
        when: {
          block,
          portIndex,
          signal,
          op: event.when.op,
          level: event.when.level,
          forTicks: event.when.forTicks ?? 1,
          once: event.once ?? true,
          consecutive: 0,
          armed: true,
          fired: false,
        },
        actions,
      }
    }
    if (event.after) {
      const delayTicks =
        event.after.delayTicks ?? Math.round((event.after.delaySeconds ?? 0) * simulation.tickRate)
      return {
        event,
        id,
        source,
        order,
        triggerKind: 'after',
        afterDelayTicks: Math.max(0, delayTicks),
        afterEventId: event.after.event,
        actions,
      }
    }
    throw new EventConfigError(`事件 ${id} 缺少 at / when / after 触发器`)
  }

  private enqueue(tick: number, occurrence: EventOccurrence): void {
    const queue = this.pendingByTick.get(tick) ?? []
    queue.push(occurrence)
    this.pendingByTick.set(tick, queue)
  }

  /** 在 tick 执行前调用：应用该 tick 到期的 at / after / when 动作。 */
  beforeTick(tick: number): void {
    const scheduled = this.pendingByTick.get(tick)
    if (!scheduled) {
      return
    }
    this.pendingByTick.delete(tick)
    const queue = [...scheduled]
    for (let index = 0; index < queue.length; index += 1) {
      const occurrence = queue[index]
      this.applyOccurrence(occurrence)
      this.scheduleChildren(queue, occurrence, tick)
    }
  }

  /** 在 tick 执行完成后调用：检查 when 信号条件，命中后排队到下一 tick 生效。 */
  afterTick(executedTick: number): void {
    if (this.whenNodes.length === 0) {
      return
    }
    const nextTick = executedTick + 1
    for (const node of this.whenNodes) {
      const state = node.when
      if (!state) {
        continue
      }
      if (state.once && state.fired) {
        continue
      }
      const value = state.block.outputValues[state.portIndex] ?? 0
      const matched = Number.isFinite(value) && compare(value, state.op, state.level)
      if (!matched) {
        state.consecutive = 0
        if (!state.once) {
          state.armed = true
        }
        continue
      }
      if (!state.armed) {
        continue
      }
      state.consecutive += 1
      if (state.consecutive < state.forTicks) {
        continue
      }
      state.fired = true
      state.armed = false
      state.consecutive = 0
      this.enqueue(nextTick, {
        node,
        triggerTick: executedTick,
        effectiveTick: nextTick,
        condition: { signal: state.signal, value },
      })
    }
  }

  private scheduleChildren(
    currentQueue: EventOccurrence[],
    parent: EventOccurrence,
    currentTick: number,
  ): void {
    const children = this.childrenByParent.get(parent.node.id)
    if (!children) {
      return
    }
    for (const child of children) {
      const delay = child.afterDelayTicks ?? 0
      const effectiveTick = parent.effectiveTick + delay
      const occurrence: EventOccurrence = {
        node: child,
        triggerTick: parent.effectiveTick,
        effectiveTick,
        triggeredBy: parent.node.id,
      }
      if (effectiveTick <= currentTick) {
        currentQueue.push(occurrence)
      } else {
        this.enqueue(effectiveTick, occurrence)
      }
    }
  }

  private applyPreparedAction(action: PreparedAction): void {
    const { simulation } = this.options
    const target = action.target
    switch (target.kind) {
      case 'blockParam': {
        simulation.updateParams(target.blockId, { [target.param]: action.value })
        return
      }
      case 'blockInputValue': {
        const current = this.inputValuesByBlock.get(target.blockId) ?? {}
        const next = { ...current, [target.port]: action.inputValue ?? 0 }
        this.inputValuesByBlock.set(target.blockId, next)
        simulation.updateInputValues(target.blockId, next)
        return
      }
      case 'functionInstance': {
        const moduleId = action.functionModuleId
        if (!moduleId) {
          throw new EventConfigError(`事件 action 缺少函数对象模块：${action.path}`)
        }
        const key = `${moduleId}\u0000${target.instanceId}`
        const current = this.initArgsByInstance.get(key) ?? {}
        const next = { ...current, [target.param]: action.value }
        this.initArgsByInstance.set(key, next)
        simulation.updateFunctionInstanceInitArgs(moduleId, target.instanceId, next)
        return
      }
      case 'componentBlockParam': {
        for (const runtimeId of action.runtimeIds ?? []) {
          simulation.updateParams(runtimeId, { [target.param]: action.value })
        }
        return
      }
    }
  }

  private applyOccurrence(occurrence: EventOccurrence): void {
    const node = occurrence.node
    for (const action of node.actions) {
      this.applyPreparedAction(action)
    }
    this.firedIds.add(node.id)
    this.occurrenceCount += 1
    const record: AppliedEventRecord = {
      id: node.id,
      source: node.source,
      triggerKind: node.triggerKind,
      triggerTick: occurrence.triggerTick,
      effectiveTick: occurrence.effectiveTick,
      actions: node.actions.map((action) => ({
        path: action.path,
        value: action.value,
      })),
      ...(occurrence.triggeredBy ? { triggeredBy: occurrence.triggeredBy } : {}),
      ...(occurrence.condition ? { condition: occurrence.condition } : {}),
    }
    if (this.items.length < MAX_RECORDED_EVENTS) {
      this.items.push(record)
      this.options.onApplied?.(record)
    } else {
      this.truncated = true
    }
  }

  hasEvent(id: string): boolean {
    return this.nodeById.has(id)
  }

  getSummary(): EventExecutionSummary {
    return {
      total: this.nodes.length,
      applied: this.firedIds.size,
      occurrences: this.occurrenceCount,
      items: [...this.items],
      ...(this.truncated ? { truncated: true } : {}),
    }
  }
}

export function createInlineEvent(
  index: number,
  at: { tick: number } | { seconds: number },
  path: string,
  value: unknown,
): SimulationEvent {
  return {
    id: `cli-${index}`,
    at,
    actions: [{ path, value }],
  }
}
