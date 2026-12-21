import { lazy, Suspense, useEffect, useState } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import { functionModuleSchema } from '../schema/project'
import type {
  ComponentParam,
  FunctionGetterField,
  FunctionMethodDefinition,
  FunctionModuleDefinition,
} from '../schema/project'
import { isSystemPortId } from '../schema/ports'
import FunctionInterfaceEditor from './FunctionInterfaceEditor'

const FunctionCodeEditor = lazy(() => import('./FunctionCodeEditor'))

interface FunctionModuleDialogProps {
  initial: FunctionModuleDefinition
  isBuiltin?: boolean
  onSave: (module: FunctionModuleDefinition) => void
  onClose: () => void
}

function uniqueMethodName(methods: FunctionMethodDefinition[]): string {
  const names = new Set(methods.map((method) => method.name))
  let index = methods.length + 1
  let candidate = `method${index}`
  while (names.has(candidate)) {
    index += 1
    candidate = `method${index}`
  }
  return candidate
}

export default function FunctionModuleDialog({
  initial,
  isBuiltin = false,
  onSave,
  onClose,
}: FunctionModuleDialogProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>()
  const [name, setName] = useState(initial.name)
  const [libraryName, setLibraryName] = useState(initial.libraryName ?? '本地函数')
  const [description, setDescription] = useState(initial.description)
  const [source, setSource] = useState(initial.source)
  const [params, setParams] = useState<ComponentParam[]>(initial.params)
  const [methods, setMethods] = useState<FunctionMethodDefinition[]>(initial.methods)
  const [getterName, setGetterName] = useState(initial.getter?.name ?? 'get')
  const [getterLabel, setGetterLabel] = useState(initial.getter?.label ?? '读取状态')
  const [getterFields, setGetterFields] = useState<FunctionGetterField[]>(
    initial.getter?.fields ?? [],
  )
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const selectedMethod = methods[selectedIndex]

  const updateMethod = (index: number, patch: Partial<FunctionMethodDefinition>) => {
    setMethods((current) =>
      current.map((entry, currentIndex) =>
        currentIndex === index ? { ...entry, ...patch } : entry,
      ),
    )
  }

  const addMethod = () => {
    const methodName = uniqueMethodName(methods)
    setMethods((current) => [
      ...current,
      {
        name: methodName,
        label: '新方法',
        inputs: [],
        outputs: [{ id: 'y', label: 'y', kind: 'number' }],
      },
    ])
    setSelectedIndex(methods.length)
  }

  const removeMethod = (index: number) => {
    setMethods((current) => current.filter((_, currentIndex) => currentIndex !== index))
    setSelectedIndex((current) => {
      if (current > index) {
        return current - 1
      }
      return Math.max(0, Math.min(current, methods.length - 2))
    })
  }

  const updateGetterField = (index: number, patch: Partial<FunctionGetterField>) => {
    setGetterFields((current) =>
      current.map((entry, currentIndex) =>
        currentIndex === index ? { ...entry, ...patch } : entry,
      ),
    )
  }

  const addGetterField = () => {
    const ids = new Set(getterFields.map((field) => field.id))
    let index = getterFields.length + 1
    let id = `field${index}`
    while (ids.has(id)) {
      index += 1
      id = `field${index}`
    }
    setGetterFields((current) => [...current, { id, label: `字段 ${index}`, kind: 'number' }])
  }

  const removeGetterField = (index: number) => {
    setGetterFields((current) => current.filter((_, currentIndex) => currentIndex !== index))
  }

  const handleSave = () => {
    const candidate: FunctionModuleDefinition = {
      ...structuredClone(initial),
      name: name.trim(),
      description: description.trim(),
      libraryName: libraryName.trim() || initial.libraryName || '本地函数',
      source,
      params: structuredClone(params),
      methods: structuredClone(methods),
      getter: {
        name: getterName.trim() || 'get',
        label: getterLabel.trim() || '读取状态',
        description: initial.getter?.description,
        fields: structuredClone(getterFields),
      },
    }
    const parsed = functionModuleSchema.safeParse(candidate)
    if (!parsed.success) {
      setError(
        parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'),
      )
      return
    }
    if (parsed.data.source.trim() === '') {
      setError('JavaScript 对象源码不能为空')
      return
    }
    const methodNames = new Set<string>()
    for (const method of parsed.data.methods) {
      if (!/^[A-Za-z_$][\w$]*$/.test(method.name)) {
        setError(`方法名「${method.name}」必须是合法的 JS 标识符`)
        return
      }
      if (method.name === 'init') {
        setError('init 是自动调用的特殊固定钩子，不能定义为普通方法')
        return
      }
      if (methodNames.has(method.name)) {
        setError(`方法名重复：${method.name}`)
        return
      }
      methodNames.add(method.name)
      const portIds = new Set<string>()
      for (const port of [...method.inputs, ...method.outputs]) {
        if (isSystemPortId(port.id)) {
          setError(`方法 ${method.name} 不能使用保留系统端口名 ${port.id}`)
          return
        }
        if (portIds.has(port.id)) {
          setError(`方法 ${method.name} 接口 id 重复：${port.id}`)
          return
        }
        portIds.add(port.id)
      }
    }
    const getter = parsed.data.getter
    if (!getter || !/^[A-Za-z_$][\w$]*$/.test(getter.name)) {
      setError(`getter 方法名「${getterName}」必须是合法的 JS 标识符`)
      return
    }
    if (getter.name === 'init') {
      setError('getter 不能命名为 init')
      return
    }
    if (methodNames.has(getter.name)) {
      setError(`getter 名称「${getter.name}」与普通方法重名`)
      return
    }
    const fieldIds = new Set<string>()
    for (const field of getter.fields) {
      if (isSystemPortId(field.id)) {
        setError(`getter 字段不能使用保留系统端口名 ${field.id}`)
        return
      }
      if (field.id === 'data_ready') {
        setError(
          'getter 字段不能使用 data_ready：就绪标志只能由函数体内的 dataReady() 特殊方法读取并清除',
        )
        return
      }
      if (fieldIds.has(field.id)) {
        setError(`getter 字段 id 重复：${field.id}`)
        return
      }
      fieldIds.add(field.id)
    }
    setError(null)
    onSave(parsed.data)
  }

  return (
    <div
      className="function-editor-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        ref={dialogRef}
        className="function-editor-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="function-module-title"
        data-testid="function-module-dialog"
      >
        <header className="function-editor-header">
          <span id="function-module-title" className="function-editor-badge">
            函数对象
          </span>
          <input
            className="component-title-input function-editor-name"
            value={name}
            aria-label="名称"
            placeholder="函数对象名称"
            onChange={(event) => setName(event.target.value)}
          />
          <input
            className="component-description-input function-editor-description"
            value={description}
            aria-label="说明"
            placeholder="说明"
            onChange={(event) => setDescription(event.target.value)}
          />
          <div className="component-editor-actions">
            <button className="btn btn-small" type="button" onClick={onClose}>
              取消
            </button>
            <button className="btn btn-small btn-primary" type="button" onClick={handleSave}>
              保存函数对象
            </button>
          </div>
        </header>

        <div className="function-editor-body">
          <div className="function-editor-config">
            <p className="field-help function-editor-intro">
              源码导出一个 JS 方法对象（<code>module.exports = {'{ ... }'}</code>
              ）。必须提供两个特殊固定钩子：<code>init(...)</code> 在实例创建或仿真复位时自动调用，
              接收下方初始化参数；<code>{getterName || 'get'}()</code>{' '}
              只读返回内部状态快照，不改变实例状态。其他导出函数是与 template 一一对应的普通方法，
              方法内通过 <code>this</code> 读写实例状态，并可读取 <code>this.tickRate</code> /{' '}
              <code>this.dt</code>（初始化配置只在 init 时固定，不提供运行中动态 setter）。
            </p>
            {isBuiltin && (
              <p className="function-binding-note">
                这是内置函数对象。保存会创建一个本地副本，内置对象与工程中已放置的内置实例不会被修改。
              </p>
            )}

            <section className="function-interface-editor" aria-label="基本信息">
              <div className="function-interface-heading">
                <h4>基本信息</h4>
              </div>
              <label className="field-row">
                <span>函数库</span>
                <input
                  className="field-input"
                  value={libraryName}
                  aria-label="函数库"
                  onChange={(event) => setLibraryName(event.target.value)}
                />
              </label>
            </section>

            <section className="function-interface-editor" aria-label="初始化参数">
              <div className="function-interface-heading">
                <h4>初始化参数</h4>
              </div>
              <p className="field-help">
                <code>init</code> 的构造参数：按顺序传给
                init；每个对象实例可在调用节点属性面板中覆盖这些值。
              </p>
              <FunctionInterfaceEditor
                inputs={[]}
                outputs={[]}
                params={params}
                onInputsChange={() => undefined}
                onOutputsChange={() => undefined}
                onParamsChange={setParams}
                showInputs={false}
                showOutputs={false}
                helpText=""
              />
            </section>

            <section
              className="function-interface-editor function-special-hooks-editor"
              aria-label="特殊固定钩子"
            >
              <div className="function-interface-heading">
                <h4>特殊固定钩子</h4>
                <span className="badge getter-badge">必选</span>
              </div>
              <p className="field-help">
                <code>init</code> 与 getter 是框架级特殊固定函数，在函数库与画布上使用特殊样式；
                它们不是普通 template 方法，也不计入普通方法列表。
              </p>
              <div className="function-binding-grid">
                <label className="field-row">
                  <span>getter 导出方法名</span>
                  <input
                    className="field-input"
                    value={getterName}
                    aria-label="getter 导出方法名"
                    onChange={(event) => setGetterName(event.target.value.trim())}
                  />
                </label>
                <label className="field-row">
                  <span>getter 显示名称</span>
                  <input
                    className="field-input"
                    value={getterLabel}
                    aria-label="getter 显示名称"
                    onChange={(event) => setGetterLabel(event.target.value)}
                  />
                </label>
              </div>
              <div className="getter-field-editor-heading">
                <span className="field-help">可读取字段（getter 节点按需勾选输出）</span>
                <button className="btn btn-small" type="button" onClick={addGetterField}>
                  + 字段
                </button>
              </div>
              <div className="getter-field-editor">
                {getterFields.length === 0 && (
                  <p className="field-help">尚未声明字段；getter 节点将没有可选输出。</p>
                )}
                {getterFields.map((field, index) => (
                  <div className="getter-field-row" key={index}>
                    <input
                      className="field-input"
                      value={field.id}
                      placeholder="字段 id"
                      aria-label={`getter 字段 ${index + 1} id`}
                      onChange={(event) =>
                        updateGetterField(index, { id: event.target.value.trim() })
                      }
                    />
                    <input
                      className="field-input"
                      value={field.label ?? ''}
                      placeholder="显示名称"
                      aria-label={`getter 字段 ${index + 1} 显示名称`}
                      onChange={(event) => updateGetterField(index, { label: event.target.value })}
                    />
                    <select
                      className="field-input"
                      value={field.kind ?? 'number'}
                      aria-label={`getter 字段 ${index + 1} 类型`}
                      onChange={(event) =>
                        updateGetterField(index, {
                          kind: event.target.value as FunctionGetterField['kind'],
                        })
                      }
                    >
                      <option value="number">number</option>
                      <option value="bool">bool</option>
                      <option value="trigger">trigger</option>
                    </select>
                    <button
                      className="icon-btn"
                      type="button"
                      aria-label={`删除 getter 字段 ${field.id}`}
                      onClick={() => removeGetterField(index)}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="function-interface-editor" aria-label="对象方法">
              <div className="function-interface-heading">
                <h4>方法</h4>
                <button className="btn btn-small" type="button" onClick={addMethod}>
                  + 方法
                </button>
              </div>
              <div className="function-module-methods">
                {methods.map((method, index) => (
                  <div
                    key={index}
                    className={`function-module-method-row${
                      index === selectedIndex ? ' is-selected' : ''
                    }`}
                  >
                    <button
                      type="button"
                      className="btn btn-small"
                      aria-pressed={index === selectedIndex}
                      onClick={() => setSelectedIndex(index)}
                    >
                      {method.label || method.name}
                    </button>
                    <span className="field-help">{method.name}</span>
                    <button
                      className="icon-btn"
                      type="button"
                      aria-label={`删除方法 ${method.name}`}
                      onClick={() => removeMethod(index)}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
              {selectedMethod && (
                <div className="function-module-method-editor">
                  <div className="function-binding-grid">
                    <label className="field-row">
                      <span>导出方法名</span>
                      <input
                        className="field-input"
                        value={selectedMethod.name}
                        aria-label="导出方法名"
                        onChange={(event) =>
                          updateMethod(selectedIndex, { name: event.target.value.trim() })
                        }
                      />
                    </label>
                    <label className="field-row">
                      <span>显示名称</span>
                      <input
                        className="field-input"
                        value={selectedMethod.label ?? ''}
                        aria-label="方法显示名称"
                        onChange={(event) =>
                          updateMethod(selectedIndex, { label: event.target.value })
                        }
                      />
                    </label>
                  </div>
                  <FunctionInterfaceEditor
                    inputs={selectedMethod.inputs}
                    outputs={selectedMethod.outputs}
                    params={[]}
                    onInputsChange={(inputs) => updateMethod(selectedIndex, { inputs })}
                    onOutputsChange={(outputs) => updateMethod(selectedIndex, { outputs })}
                    onParamsChange={() => undefined}
                    showParams={false}
                  />
                </div>
              )}
            </section>
          </div>

          <section className="function-editor-code-pane" aria-label="JavaScript 对象源码">
            <div className="function-editor-code-heading">
              <h4>JavaScript 对象源码</h4>
              <span className="field-help">通过 module.exports 导出 init、普通方法与 getter</span>
            </div>
            <div className="function-editor-code-frame">
              <Suspense
                fallback={
                  <textarea
                    className="field-textarea function-binding-code"
                    rows={12}
                    spellCheck={false}
                    value={source}
                    onChange={(event) => setSource(event.target.value)}
                  />
                }
              >
                <FunctionCodeEditor value={source} onChange={setSource} />
              </Suspense>
            </div>
            {error && <p className="field-error function-editor-error">{error}</p>}
          </section>
        </div>
      </div>
    </div>
  )
}
