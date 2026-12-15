import { lazy, Suspense, useEffect, useState } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import { functionModuleSchema } from '../schema/project'
import type {
  ComponentParam,
  FunctionMethodDefinition,
  FunctionModuleDefinition,
} from '../schema/project'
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

  const handleSave = () => {
    const candidate: FunctionModuleDefinition = {
      ...structuredClone(initial),
      name: name.trim(),
      description: description.trim(),
      libraryName: libraryName.trim() || initial.libraryName || '本地函数',
      source,
      params: structuredClone(params),
      methods: structuredClone(methods),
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
      if (methodNames.has(method.name)) {
        setError(`方法名重复：${method.name}`)
        return
      }
      methodNames.add(method.name)
      const portIds = new Set<string>()
      for (const port of [...method.inputs, ...method.outputs]) {
        if (port.id === '__trigger') {
          setError(`方法 ${method.name} 不能使用保留端口名 __trigger`)
          return
        }
        if (portIds.has(port.id)) {
          setError(`方法 ${method.name} 接口 id 重复：${port.id}`)
          return
        }
        portIds.add(port.id)
      }
    }
    setError(null)
    onSave(parsed.data)
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        ref={dialogRef}
        className="modal function-binding-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="function-module-title"
      >
        <header className="modal-header">
          <h2 id="function-module-title">函数对象</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="modal-body function-binding-body">
          <p className="field-help">
            源码导出一个 JS 方法对象（<code>module.exports = {'{ ... }'}</code>
            ）。实例创建或仿真复位时自动调用 <code>init(...)</code>
            ；其他导出函数是普通方法，由画布上的函数调用节点在触发有效时调用，方法内通过{' '}
            <code>this</code> 读写实例状态，并可读取 <code>this.tickRate</code> /{' '}
            <code>this.dt</code>。
          </p>
          {isBuiltin && (
            <p className="function-binding-note">
              这是内置函数对象。保存会创建一个本地副本，内置对象与工程中已放置的内置实例不会被修改。
            </p>
          )}

          <div className="function-binding-grid">
            <label className="field-row">
              <span>名称</span>
              <input
                className="field-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="field-row">
              <span>函数库</span>
              <input
                className="field-input"
                value={libraryName}
                onChange={(event) => setLibraryName(event.target.value)}
              />
            </label>
          </div>

          <label className="field-row">
            <span>说明</span>
            <input
              className="field-input"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>

          <section className="function-interface-editor" aria-label="初始化参数">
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

          <div className="field-row">
            <span>JavaScript 对象源码</span>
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
          {error && <p className="field-error">{error}</p>}
        </div>

        <footer className="modal-footer">
          <button className="btn" type="button" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" type="button" onClick={handleSave}>
            保存函数对象
          </button>
        </footer>
      </div>
    </div>
  )
}
