import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import { hasErrors, validateProject } from '../../src/schema/validate'
import { builtinComponents } from '../../src/components/presets'
import { getBlockDefinition } from '../../src/blocks/catalog'
import { buildComponentPackage, parseComponentPackage } from '../../src/components/library'
import { collectComponentDependencies } from '../../src/components/definitions'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  Project,
} from '../../src/schema/project'

function block(id: string, type: string, params: Record<string, unknown> = {}): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x: 0, y: 0 },
    params,
    trigger: { period: 1, offset: 0, priority: 0 },
  }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return {
    id,
    from: { blockId: from[0], port: from[1] },
    to: { blockId: to[0], port: to[1] },
  }
}

function projectWith(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[],
): Project {
  return {
    version: 1,
    meta: { name: 'component-test', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components,
  }
}

function doubleComponent(): ComponentDefinition {
  return {
    id: 'double',
    name: '双倍',
    description: '',
    inputs: [{ id: 'in1', label: '输入' }],
    outputs: [{ id: 'out1', label: '输出' }],
    params: [],
    blocks: [
      block('in', 'componentInput', { portId: 'in1' }),
      block('gain', 'gain', { k: 2 }),
      block('out', 'componentOutput', { portId: 'out1' }),
    ],
    connections: [
      connection('c1', ['in', 'y'], ['gain', 'u']),
      connection('c2', ['gain', 'y'], ['out', 'u']),
    ],
  }
}

function rootWith(
  component: ComponentDefinition,
  instanceParams: Record<string, unknown>,
): Project {
  return projectWith(
    [
      block('v', 'variable', { initial: 3 }),
      block('inst', 'component', { componentId: component.id, ...instanceParams }),
      block('scope', 'scope', { bufferSize: 1000, timeWindow: 1 }),
    ],
    [
      connection('c1', ['v', 'v'], ['inst', 'in1']),
      connection('c2', ['inst', 'out1'], ['scope', 'ch1']),
    ],
    [component],
  )
}

describe('用户组件展开与运行', () => {
  it('组件内部无环连线在同一 tick 内传播到外部', () => {
    const project = rootWith(doubleComponent(), {})
    const issues = validateProject(project)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])

    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(1)
    const frame = simulation.getScopeFrames()[0]
    expect(frame.channels[0].data[0]).toBeCloseTo(6)
  })

  it('组件参数绑定到内部块参数，运行中修改即时生效', () => {
    const component: ComponentDefinition = {
      id: 'scaled',
      name: '比例',
      description: '',
      inputs: [{ id: 'in1', label: '输入' }],
      outputs: [{ id: 'out1', label: '输出' }],
      params: [
        {
          id: 'gain',
          label: '增益',
          kind: 'number',
          defaultValue: 2,
        },
      ],
      blocks: [
        block('in', 'componentInput', { portId: 'in1' }),
        block('gain', 'gain', { k: { $param: 'gain' } }),
        block('out', 'componentOutput', { portId: 'out1' }),
      ],
      connections: [
        connection('c1', ['in', 'y'], ['gain', 'u']),
        connection('c2', ['gain', 'y'], ['out', 'u']),
      ],
    }
    const project = rootWith(component, { gain: 5 })
    expect(hasErrors(validateProject(project))).toBe(false)
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }

    simulation.advance(1)
    expect(simulation.getScopeFrames()[0].channels[0].data[0]).toBeCloseTo(15)
    simulation.updateParams('inst', { gain: 7 })
    simulation.advance(1)
    expect(simulation.getScopeFrames()[0].channels[0].data[1]).toBeCloseTo(21)
  })

  it('组件参数源输出实例参数值', () => {
    const component: ComponentDefinition = {
      id: 'constant',
      name: '常数',
      description: '',
      inputs: [],
      outputs: [{ id: 'out1', label: '输出' }],
      params: [
        {
          id: 'value',
          label: '数值',
          kind: 'number',
          defaultValue: 1,
        },
      ],
      blocks: [
        block('param', 'componentParam', { paramId: 'value' }),
        block('out', 'componentOutput', { portId: 'out1' }),
      ],
      connections: [connection('c1', ['param', 'v'], ['out', 'u'])],
    }
    const project = projectWith(
      [
        block('inst', 'component', { componentId: 'constant', value: 4.2 }),
        block('scope', 'scope', { bufferSize: 1000, timeWindow: 1 }),
      ],
      [connection('c1', ['inst', 'out1'], ['scope', 'ch1'])],
      [component],
    )
    expect(hasErrors(validateProject(project))).toBe(false)
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(1)
    expect(simulation.getScopeFrames()[0].channels[0].data[0]).toBeCloseTo(4.2)
  })

  it('组件可以嵌套组件', () => {
    const inner = doubleComponent()
    const outer: ComponentDefinition = {
      id: 'outer',
      name: '外层',
      description: '',
      inputs: [{ id: 'in1', label: '输入' }],
      outputs: [{ id: 'out1', label: '输出' }],
      params: [],
      blocks: [
        block('in', 'componentInput', { portId: 'in1' }),
        block('nested', 'component', { componentId: inner.id }),
        block('out', 'componentOutput', { portId: 'out1' }),
      ],
      connections: [
        connection('c1', ['in', 'y'], ['nested', 'in1']),
        connection('c2', ['nested', 'out1'], ['out', 'u']),
      ],
    }
    const project = projectWith(
      [
        block('v', 'variable', { initial: 3 }),
        block('inst', 'component', { componentId: outer.id }),
        block('scope', 'scope', { bufferSize: 1000, timeWindow: 1 }),
      ],
      [
        connection('c1', ['v', 'v'], ['inst', 'in1']),
        connection('c2', ['inst', 'out1'], ['scope', 'ch1']),
      ],
      [outer, inner],
    )
    expect(hasErrors(validateProject(project))).toBe(false)
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(1)
    expect(simulation.getScopeFrames()[0].channels[0].data[0]).toBeCloseTo(6)
  })
})

describe('内置组件预设', () => {
  it('所有预设内部都有实际元件与连线', () => {
    for (const preset of builtinComponents) {
      expect(preset.blocks.length, preset.name).toBeGreaterThan(0)
      expect(preset.connections.length, preset.name).toBeGreaterThan(0)
    }
  })

  it('所有预设都通过组件校验', () => {
    for (const preset of builtinComponents) {
      const project = projectWith([], [], collectComponentDependencies(preset, builtinComponents))
      const errors = validateProject(project).filter((issue) => issue.severity === 'error')
      expect(errors, `${preset.name}: ${errors.map((issue) => issue.message).join('; ')}`).toEqual(
        [],
      )
    }
  })

  it('预设内部只使用元件库或组件接口中的块', () => {
    const special = new Set(['componentInput', 'componentOutput', 'componentParam', 'component'])
    for (const preset of builtinComponents) {
      for (const internal of preset.blocks) {
        if (internal.type === 'component') {
          continue
        }
        const definition = getBlockDefinition(internal.type)
        expect(definition, `${preset.name} 使用了未知块 ${internal.type}`).toBeDefined()
        if (!special.has(internal.type)) {
          expect(definition?.hidden, `${preset.name} 使用了隐藏块 ${internal.type}`).not.toBe(true)
        }
      }
    }
  })

  it.each(builtinComponents)('$name 可以实例化并运行', (preset) => {
    const outputPort = preset.outputs[0]
    expect(preset.inputs.length).toBeGreaterThan(0)
    expect(outputPort).toBeDefined()
    if (!outputPort) {
      return
    }
    const blocks: BlockInstance[] = []
    const connections: Connection[] = []
    preset.inputs.forEach((inputPort, index) => {
      const sourceId = `v${index}`
      blocks.push(block(sourceId, 'variable', { initial: 1 }))
      connections.push(connection(`in${index}`, [sourceId, 'v'], ['inst', inputPort.id]))
    })
    blocks.push(block('inst', 'component', { componentId: preset.id }))
    blocks.push(block('scope', 'scope', { bufferSize: 1000, timeWindow: 1 }))
    connections.push(connection('out', ['inst', outputPort.id], ['scope', 'ch1']))

    const project = projectWith(
      blocks,
      connections,
      collectComponentDependencies(preset, builtinComponents),
    )
    expect(hasErrors(validateProject(project))).toBe(false)
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(100)
    const frame = simulation.getScopeFrames()[0]
    expect(frame.channels).toHaveLength(1)
    for (const value of frame.channels[0].data) {
      expect(Number.isFinite(value)).toBe(true)
    }
  })
})

describe('组件包导出', () => {
  it('导出包含嵌套依赖并可重新解析', () => {
    const inner = doubleComponent()
    const outer: ComponentDefinition = {
      id: 'outer-package',
      name: '外层包',
      description: '',
      inputs: [{ id: 'in1', label: '输入' }],
      outputs: [{ id: 'out1', label: '输出' }],
      params: [],
      blocks: [
        block('in', 'componentInput', { portId: 'in1' }),
        block('nested', 'component', { componentId: inner.id }),
        block('out', 'componentOutput', { portId: 'out1' }),
      ],
      connections: [
        connection('c1', ['in', 'y'], ['nested', 'in1']),
        connection('c2', ['nested', 'out1'], ['out', 'u']),
      ],
    }
    const pkg = buildComponentPackage(outer, [outer, inner])
    expect(pkg.components.map((component) => component.id)).toEqual(['outer-package', 'double'])
    const parsed = parseComponentPackage(JSON.stringify(pkg))
    expect(parsed).toHaveLength(2)
    expect(parsed[0].name).toBe('外层包')
  })
})
