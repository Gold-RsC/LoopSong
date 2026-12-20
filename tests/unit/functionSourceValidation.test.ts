import { describe, expect, it } from 'vitest'
import type { FunctionModuleDefinition, Project } from '../../src/schema/project'
import { validateProject } from '../../src/schema/validate'

function baseModule(overrides: Partial<FunctionModuleDefinition> = {}): FunctionModuleDefinition {
  return {
    id: 'module.test',
    name: '测试模块',
    description: '',
    source: `function init(k) { this.k = k }
function update(u) { return u * this.k }
function get() { return { y: this.k } }
module.exports = { init, update, get }`,
    params: [{ id: 'k', label: 'k', kind: 'number', defaultValue: 1 }],
    methods: [
      {
        name: 'update',
        inputs: [{ id: 'u', label: 'u' }],
        outputs: [{ id: 'y', label: 'y' }],
      },
    ],
    getter: {
      name: 'get',
      fields: [{ id: 'y', label: 'y' }],
    },
    ...overrides,
  }
}

function projectWith(module: FunctionModuleDefinition): Project {
  return {
    version: 1,
    meta: { name: '函数校验', createdAt: '', updatedAt: '' },
    global: { tickRate: 1000, mode: 'realtime' },
    blocks: [],
    connections: [],
    components: [],
    functionModules: [module],
    functionInstances: [],
  }
}

function messages(module: FunctionModuleDefinition) {
  return validateProject(projectWith(module))
}

function errors(module: FunctionModuleDefinition): string[] {
  return messages(module)
    .filter((issue) => issue.severity === 'error')
    .map((issue) => issue.message)
}

function warnings(module: FunctionModuleDefinition): string[] {
  return messages(module)
    .filter((issue) => issue.severity === 'warning')
    .map((issue) => issue.message)
}

describe('自定义函数对象源码静态校验', () => {
  it('合法的对象导出、箭头函数导出与 module.exports.foo 写法通过', () => {
    expect(errors(baseModule())).toEqual([])
    expect(warnings(baseModule())).toEqual([])

    const arrow = baseModule({
      source: `const init = (k) => { this.k = k }
const update = (u) => u * this.k
module.exports = { init, update }`,
      getter: undefined,
    })
    expect(errors(arrow)).toEqual([])

    const member = baseModule({
      source: `function init(k) { this.k = k }
function update(u) { return u * this.k }
module.exports.init = init
module.exports.update = update`,
      getter: undefined,
    })
    expect(errors(member)).toEqual([])

    const returned = baseModule({
      source: `function init(k) { this.k = k }
function update(u) { return u * this.k }
return { init, update }`,
      getter: undefined,
    })
    expect(errors(returned)).toEqual([])
  })

  it('语法错误给出带位置的清晰报错', () => {
    const issues = errors(
      baseModule({
        source: `function init() {
  this.x = ;
}`,
      }),
    )
    expect(issues[0]).toContain('源码语法错误')
    expect(issues[0]).toMatch(/第 \d+ 行/)
  })

  it('缺少导出、方法 / init 参数数量不一致均报错', () => {
    const missingMethod = errors(
      baseModule({
        source: `function init(k) { this.k = k }
module.exports = { init }`,
      }),
    )
    expect(
      missingMethod.some((message) => message.includes('方法「update」未在源码导出对象中提供')),
    ).toBe(true)

    const wrongArity = errors(
      baseModule({
        source: `function init(k) { this.k = k }
function update(a, b) { return a + b }
module.exports = { init, update }`,
        getter: undefined,
      }),
    )
    expect(
      wrongArity.some(
        (message) =>
          message.includes('方法「update」源码参数数量（2）') &&
          message.includes('inputs 声明数量（1）'),
      ),
    ).toBe(true)

    const wrongInit = errors(
      baseModule({
        source: `function init() {}
function update(u) { return u }
module.exports = { init, update }`,
        getter: undefined,
      }),
    )
    expect(
      wrongInit.some(
        (message) =>
          message.includes('init 参数数量（0）') && message.includes('params 声明数量（1）'),
      ),
    ).toBe(true)

    const missingInit = errors(
      baseModule({
        source: `function update(u) { return u }
module.exports = { update }`,
        getter: undefined,
      }),
    )
    expect(missingInit.some((message) => message.includes('未导出 init'))).toBe(true)

    const noExports = errors(
      baseModule({
        source: `function init(k) { this.k = k }
function update(u) { return u }`,
      }),
    )
    expect(noExports.some((message) => message.includes('未找到 module.exports'))).toBe(true)
  })

  it('getter 未导出报错，字段未出现在 return 对象中给警告，工厂导出降级为警告', () => {
    const missingGetter = errors(
      baseModule({
        source: `function init(k) { this.k = k }
function update(u) { return u * this.k }
module.exports = { init, update }`,
      }),
    )
    expect(
      missingGetter.some((message) => message.includes('getter 方法「get」未在源码导出对象中提供')),
    ).toBe(true)

    const sparseGetter = baseModule({
      getter: {
        name: 'get',
        fields: [
          { id: 'y', label: 'y' },
          { id: 'missing', label: 'missing' },
        ],
      },
    })
    expect(errors(sparseGetter)).toEqual([])
    const getterWarnings = warnings(sparseGetter)
    expect(
      getterWarnings.some((message) =>
        message.includes('getter 字段「missing」未在源码返回对象中出现'),
      ),
    ).toBe(true)

    const factory = baseModule({
      source: `module.exports = function () { return {} }`,
      getter: undefined,
    })
    expect(errors(factory)).toEqual([])
    expect(warnings(factory).some((message) => message.includes('工厂函数导出形式'))).toBe(true)
  })

  it('方法返回对象字段与 outputs 声明不一致时给警告，非字面量返回不误报', () => {
    const mismatched = baseModule({
      source: `function init(k) { this.k = k }
function update(u) { return { y: u, extra: 1 } }
function get() { return { y: this.k } }
module.exports = { init, update, get }`,
      methods: [
        {
          name: 'update',
          inputs: [{ id: 'u', label: 'u' }],
          outputs: [
            { id: 'y', label: 'y' },
            { id: 'z', label: 'z' },
          ],
        },
      ],
    })
    expect(errors(mismatched)).toEqual([])
    const mismatchedWarnings = warnings(mismatched)
    expect(
      mismatchedWarnings.some((message) =>
        message.includes('方法「update」输出字段「z」未在源码返回对象中出现'),
      ),
    ).toBe(true)
    expect(
      mismatchedWarnings.some((message) =>
        message.includes('方法「update」源码返回对象包含未声明的输出字段「extra」'),
      ),
    ).toBe(true)

    const mixedReturns = baseModule({
      source: `function init(k) { this.k = k }
function update(u) {
  if (u > 0) return { y: u }
  return u * 2
}
function get() { return { y: this.k } }
module.exports = { init, update, get }`,
    })
    expect(warnings(mixedReturns)).toEqual([])
  })

  it('getter 使用箭头函数直接返回对象时也能校验字段', () => {
    const module = baseModule({
      source: `function init(k) { this.k = k }
function update(u) { return u * this.k }
const get = () => ({ y: this.k })
module.exports = { init, update, get }`,
      getter: { name: 'get', fields: [{ id: 'z', label: 'z' }] },
    })
    expect(errors(module)).toEqual([])
    expect(warnings(module).some((message) => message.includes('getter 字段「z」'))).toBe(true)
  })
})
