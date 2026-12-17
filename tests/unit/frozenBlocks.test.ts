import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import { resolveFrozenBlockIds } from '../../src/lib/frozenBlocks'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  Project,
} from '../../src/schema/project'

function block(
  id: string,
  type: string,
  name = id,
  params: Record<string, unknown> = {},
  inputValues?: Record<string, number>,
): BlockInstance {
  return {
    id,
    type,
    name,
    position: { x: 0, y: 0 },
    params,
    ...(inputValues ? { inputValues } : {}),
  }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function projectWith(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[],
): Project {
  return {
    version: 1,
    meta: { name: 'frozen-blocks', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components,
  }
}

/** 嵌套组件内部自带触发作用域：外层组件本身没有 __trigger，不应被标成跳过。 */
function nestedInternalScopeProject(): Project {
  const nested: ComponentDefinition = {
    id: 'comp.nested',
    name: '内层触发',
    description: '',
    inputs: [],
    outputs: [{ id: 'y', label: 'y' }],
    params: [],
    blocks: [
      block('gate', 'constant', '门控', { value: 0 }),
      block('trig', 'triggerOut', '电平触发', { mode: 'level' }),
      block('gain', 'gain', '内部增益', { k: 1 }, { u: 1 }),
      block('out', 'componentOutput', '输出', { portId: 'y' }),
    ],
    connections: [
      connection('c1', ['gate', 'v'], ['trig', 'u']),
      connection('c2', ['trig', 'trig'], ['gain', '__trigger']),
      connection('c3', ['gain', 'y'], ['out', 'u']),
    ],
  }
  const outer: ComponentDefinition = {
    id: 'comp.outer',
    name: '外层组件',
    description: '',
    inputs: [],
    outputs: [{ id: 'y', label: 'y' }],
    params: [],
    blocks: [
      block('nested', 'component', '内层组件', { componentId: nested.id }),
      block('out', 'componentOutput', '输出', { portId: 'y' }),
    ],
    connections: [connection('oc1', ['nested', 'y'], ['out', 'u'])],
  }
  return projectWith(
    [block('outer', 'component', '顶层组件', { componentId: outer.id })],
    [],
    [outer, nested],
  )
}

describe('冻结块 id 到画布节点的映射', () => {
  it('未触发的顶层组件不会因内部子作用域冻结而显示跳过', () => {
    const project = nestedInternalScopeProject()
    const { simulation, issues } = compileProject(project)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    simulation!.advance(1)
    const frozen = [...simulation!.getFrozenBlockIds()]
    expect(frozen).toContain('outer::nested::gain')
    expect(frozen).not.toContain('outer')

    // 顶层画布：只有顶层组件节点，内部冻结不外溢
    expect([...resolveFrozenBlockIds(['outer'], frozen, false)]).toEqual([])
    // 外层组件编辑器：嵌套组件 block 本身没有冻结，仅内部块冻结
    expect([...resolveFrozenBlockIds(['nested', 'out'], frozen, true)]).toEqual([])
    // 内层组件编辑器：内部增益块命中冻结
    expect([...resolveFrozenBlockIds(['gain', 'out'], frozen, true)]).toEqual(['gain'])
  })

  it('被触发且门控为低的组件实例仍会在顶层显示跳过', () => {
    const project = nestedInternalScopeProject()
    project.blocks.push(
      block('gate', 'constant', '触发门控', { value: 0 }),
      block('trig', 'triggerOut', '触发源', { mode: 'level' }),
    )
    project.connections.push(
      connection('tc1', ['gate', 'v'], ['trig', 'u']),
      connection('tc2', ['trig', 'trig'], ['outer', '__trigger']),
    )
    const { simulation, issues } = compileProject(project)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    simulation!.advance(1)
    const frozen = [...simulation!.getFrozenBlockIds()]
    expect(frozen).toContain('outer')
    expect([...resolveFrozenBlockIds(['outer'], frozen, false)]).toEqual(['outer'])
  })
})
