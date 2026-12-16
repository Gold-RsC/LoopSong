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
  it('高阻并联读取读数，并统计最小 / 最大 / 平均 / RMS', () => {
    const simulation = compile(
      projectWith(
        [block('src', 'constant', { value: 4 }), block('p', 'probe', { decimals: 2 })],
        [connection('c1', ['src', 'v'], ['p', 'u'])],
      ),
    )
    const probe = simulation.blocks.find((entry) => entry.id === 'p')
    expect(probe?.outputValues.length).toBe(0)
    expect(simulation.getProbeReadings()).toEqual({})

    simulation.advance(1)
    expect(simulation.getProbeReadings().p).toEqual({
      value: 4,
      min: 4,
      max: 4,
      average: 4,
      rms: 4,
    })

    simulation.updateParams('src', { value: 2 })
    simulation.advance(1)
    let reading = simulation.getProbeReadings().p
    expect(reading.value).toBe(2)
    expect(reading.min).toBe(2)
    expect(reading.max).toBe(4)
    expect(reading.average).toBeCloseTo(3)
    expect(reading.rms).toBeCloseTo(Math.sqrt(10))

    simulation.updateParams('src', { value: 6 })
    simulation.advance(1)
    reading = simulation.getProbeReadings().p
    expect(reading.value).toBe(6)
    expect(reading.min).toBe(2)
    expect(reading.max).toBe(6)
    expect(reading.average).toBeCloseTo(4)
    expect(reading.rms).toBeCloseTo(Math.sqrt((16 + 4 + 36) / 3))
  })

  it('归零清空当前读数与累计统计，之后重新开始统计', () => {
    const simulation = compile(
      projectWith(
        [block('src', 'constant', { value: 3 }), block('p', 'probe')],
        [connection('c1', ['src', 'v'], ['p', 'u'])],
      ),
    )
    simulation.advance(1)
    simulation.resetProbeReading('p')
    expect(simulation.getProbeReadings()).toEqual({})

    simulation.advance(1)
    expect(simulation.getProbeReadings().p).toEqual({
      value: 3,
      min: 3,
      max: 3,
      average: 3,
      rms: 3,
    })
  })

  it('可并联采集触发 / 布尔信号，且只有探针输入、不自动添加触发端口', () => {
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
    expect(definition?.inputs.map((port) => port.id)).toEqual(['u'])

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

  it('EngineHost 状态帧包含数显笔读数，并可重置单个数显笔', async () => {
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
    expect(statuses[statuses.length - 1].probeReadings.p).toEqual({
      value: 6,
      min: 6,
      max: 6,
      average: 6,
      rms: 6,
    })

    await host.resetProbeReading('p')
    expect(statuses[statuses.length - 1].probeReadings).toEqual({})
    await host.step(1)
    expect(statuses[statuses.length - 1].probeReadings.p.value).toBe(6)
  })
})
