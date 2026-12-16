import { describe, expect, it } from 'vitest'
import { checkConstexprMark } from '../../src/engine/constexpr'
import { EngineHost } from '../../src/engine/host'
import { compileProject } from '../../src/engine/compile'
import { getDefinitionForBlock } from '../../src/components/definitions'
import { validateProject } from '../../src/schema/validate'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  Project,
} from '../../src/schema/project'
import type { EngineStatus } from '../../src/engine/types'

function block(id: string, type: string, params: Record<string, unknown> = {}): BlockInstance {
  return { id, type, name: id, position: { x: 0, y: 0 }, params }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function projectWith(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[] = [],
): Project {
  return {
    version: 1,
    meta: { name: 'probe-test', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components,
  }
}

function compile(project: Project) {
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

describe('数显笔（测试笔 / 探针）', () => {
  it('高阻并联读取探针减参考值，并记录最大 / 最小值', () => {
    const simulation = compile(
      projectWith(
        [
          block('tip', 'constant', { value: 5 }),
          block('ref', 'constant', { value: 2 }),
          block('p', 'probe', { unit: 'V', decimals: 2, showMinMax: true }),
        ],
        [connection('c1', ['tip', 'v'], ['p', 'u']), connection('c2', ['ref', 'v'], ['p', 'ref'])],
      ),
    )
    const probe = simulation.blocks.find((entry) => entry.id === 'p')
    expect(probe?.outputValues.length).toBe(0)
    expect(simulation.getProbeReadings()).toEqual({})

    simulation.advance(1)
    expect(simulation.getProbeReadings().p).toEqual({ value: 3, min: 3, max: 3 })

    simulation.updateParams('tip', { value: 9 })
    simulation.advance(1)
    expect(simulation.getProbeReadings().p).toEqual({ value: 7, min: 3, max: 7 })

    simulation.reset()
    expect(simulation.getProbeReadings()).toEqual({})
    simulation.advance(1)
    expect(simulation.getProbeReadings().p).toEqual({ value: 7, min: 7, max: 7 })
  })

  it('ref 未连接时按 0 相减，hold 冻结当前读数', () => {
    const simulation = compile(
      projectWith(
        [block('src', 'constant', { value: 4 }), block('p', 'probe', { hold: false })],
        [connection('c1', ['src', 'v'], ['p', 'u'])],
      ),
    )
    simulation.advance(1)
    expect(simulation.getProbeReadings().p.value).toBe(4)

    simulation.updateParams('p', { hold: true })
    simulation.updateParams('src', { value: 10 })
    simulation.advance(1)
    expect(simulation.getProbeReadings().p).toEqual({ value: 4, min: 4, max: 4 })

    simulation.updateParams('p', { hold: false })
    simulation.advance(1)
    expect(simulation.getProbeReadings().p).toEqual({ value: 10, min: 4, max: 10 })
  })

  it('可并联采集触发 / 布尔信号，且不自动添加触发输入端口', () => {
    const project = projectWith(
      [
        block('src', 'constant', { value: 1 }),
        block('trig', 'triggerOut', { mode: 'level' }),
        block('p', 'probe'),
      ],
      [
        connection('c0', ['src', 'v'], ['trig', 'u']),
        connection('c1', ['trig', 'trig'], ['p', 'u']),
      ],
    )
    expect(validateProject(project).filter((issue) => issue.severity === 'error')).toEqual([])
    const definition = getDefinitionForBlock(block('p', 'probe'), [], [])
    expect(definition?.inputs.map((port) => port.id)).toEqual(['u', 'ref'])

    const simulation = compile(project)
    simulation.advance(1)
    expect(simulation.getProbeReadings().p.value).toBe(1)
  })

  it('只能放在顶层，且不支持 constexpr 标记', () => {
    const component: ComponentDefinition = {
      id: 'with-probe',
      name: '含数显笔组件',
      description: '',
      inputs: [],
      outputs: [],
      params: [],
      blocks: [block('p', 'probe')],
      connections: [],
    }
    const issues = validateProject(projectWith([], [], [component]))
    expect(issues.some((issue) => issue.message.includes('组件内部暂不支持示波器 / 数显笔'))).toBe(
      true,
    )

    const project = projectWith(
      [block('src', 'constant', { value: 1 }), block('p', 'probe')],
      [connection('c1', ['src', 'v'], ['p', 'u'])],
    )
    const check = checkConstexprMark('p', project.blocks, project.connections, [])
    expect(check.ok).toBe(false)
    expect(check.reason).toContain('数显笔')
  })

  it('EngineHost 状态帧包含数显笔读数', async () => {
    const host = new EngineHost()
    const statuses: EngineStatus[] = []
    await host.subscribeStatus((status) => {
      statuses.push(status)
    })
    const project = projectWith(
      [block('src', 'constant', { value: 6 }), block('p', 'probe')],
      [connection('c1', ['src', 'v'], ['p', 'u'])],
    )
    await host.load(project)
    await host.step(1)
    const status = statuses[statuses.length - 1]
    expect(status.probeReadings.p).toEqual({ value: 6, min: 6, max: 6 })
  })
})
