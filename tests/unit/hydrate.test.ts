import { describe, expect, it } from 'vitest'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { compileProject } from '../../src/engine/compile'
import { createEmptyProject, type BlockInstance, type Connection } from '../../src/schema/project'
import { hasErrors, validateProject } from '../../src/schema/validate'
import type { FunctionDefinition } from '../../src/functions/types'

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

describe('工程导入内置库解析', () => {
  it('组件实例只写 componentId 时自动补齐内置定义与嵌套依赖', () => {
    const project = createEmptyProject('hydrate-test')
    project.blocks = [
      block('src', 'constant', { value: 1 }),
      block('inst', 'component', { componentId: 'builtin.diansai-sin-analyzer' }),
    ]
    project.connections = [connection('c1', ['src', 'v'], ['inst', 'in1'])]

    const hydrated = hydrateBuiltinProject(project)
    expect(project.components).toHaveLength(0)
    expect(
      hydrated.components.some((component) => component.id === 'builtin.diansai-sin-analyzer'),
    ).toBe(true)
    expect(hydrated.components.some((component) => component.id === 'builtin.diansai-sogi')).toBe(
      true,
    )
    expect(hasErrors(validateProject(hydrated))).toBe(false)
  })

  it('函数实例只写 functionId 时自动展开内置函数定义', () => {
    const project = createEmptyProject('hydrate-function')
    project.blocks = [block('fn', 'userFunction', { functionId: 'builtin.fn.pi', kp: 2 })]

    const hydrated = hydrateBuiltinProject(project)
    const params = hydrated.blocks[0].params
    expect(params.functionId).toBeUndefined()
    expect(params.kp).toBe(2)
    expect(params.ki).toBe(50)
    expect((params.functionDefinition as FunctionDefinition).id).toBe('builtin.fn.pi')
  })

  it('内置组件引用会替换工程内的旧副本并可正常编译', () => {
    const project = createEmptyProject('hydrate-compile')
    project.blocks = [
      block('ref', 'constant', { value: 1 }),
      block('fb', 'constant', { value: 0 }),
      block('pi', 'component', {
        componentId: 'builtin.diansai-pi',
        kp: 2,
        ki: 10,
        out_min: -10,
        out_max: 10,
        initial_output: 0,
      }),
    ]
    project.connections = [
      connection('c1', ['ref', 'v'], ['pi', 'r']),
      connection('c2', ['fb', 'v'], ['pi', 'y']),
    ]
    project.components = [
      {
        id: 'builtin.diansai-pi',
        name: '旧副本',
        description: '',
        inputs: [],
        outputs: [],
        params: [],
        blocks: [],
        connections: [],
      },
    ]

    const hydrated = hydrateBuiltinProject(project)
    const pi = hydrated.components.find((component) => component.id === 'builtin.diansai-pi')
    expect(pi?.name).toBe('PI 控制器')
    expect(pi?.blocks.length).toBeGreaterThan(0)
    expect(hasErrors(validateProject(hydrated))).toBe(false)
    expect(compileProject(hydrated).simulation).not.toBeNull()
  })
})
