import { lazy, Suspense, useEffect, useId, useMemo, useState } from 'react'
import { detectJsFunctionNames, suggestBindings } from '../functions/import'
import { functionDefinitionSchema, type FunctionDefinition } from '../functions/types'
import FunctionInterfaceEditor from './FunctionInterfaceEditor'
import { useDialogFocus } from '../lib/useDialogFocus'

const FunctionCodeEditor = lazy(() => import('./FunctionCodeEditor'))

interface FunctionBindingDialogProps {
  initial: FunctionDefinition
  isBuiltin?: boolean
  onSave: (definition: FunctionDefinition) => void
  onClose: () => void
}

export default function FunctionBindingDialog({
  initial,
  isBuiltin = false,
  onSave,
  onClose,
}: FunctionBindingDialogProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>()
  const namesId = useId()
  const [name, setName] = useState(initial.name)
  const [libraryName, setLibraryName] = useState(
    initial.libraryName ?? initial.libraryId ?? '本地函数',
  )
  const [description, setDescription] = useState(initial.description)
  const [implementation, setImplementation] = useState(initial.implementation)
  const [inputs, setInputs] = useState(initial.inputs)
  const [outputs, setOutputs] = useState(initial.outputs)
  const [params, setParams] = useState(initial.params)
  const [initBinding, setInitBinding] = useState(initial.bindings.init ?? '')
  const [updateBinding, setUpdateBinding] = useState(initial.bindings.update)
  const [resetBinding, setResetBinding] = useState(initial.bindings.reset ?? '')
  const [triggerBinding, setTriggerBinding] = useState(initial.bindings.trigger ?? '')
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

  const detectedNames = useMemo(() => detectJsFunctionNames(implementation), [implementation])

  const handleAutoMatch = () => {
    if (detectedNames.length === 0) {
      setError('没有检测到可绑定的函数名')
      return
    }
    const suggestion = suggestBindings(detectedNames)
    setInitBinding(suggestion.init ?? '')
    setUpdateBinding(suggestion.update)
    setResetBinding(suggestion.reset ?? '')
    setTriggerBinding(suggestion.trigger ?? '')
    setError(null)
  }

  const handleSave = () => {
    const candidate = {
      ...structuredClone(initial),
      name: name.trim(),
      description: description.trim(),
      libraryName: libraryName.trim() || (initial.libraryName ?? initial.libraryId ?? '本地函数'),
      inputs,
      outputs,
      params,
      implementation,
      bindings: {
        init: initBinding.trim() || undefined,
        update: updateBinding.trim(),
        reset: resetBinding.trim() || undefined,
        trigger: triggerBinding.trim() || undefined,
      },
    }
    const result = functionDefinitionSchema.safeParse(candidate)
    if (!result.success) {
      setError(
        result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'),
      )
      return
    }
    const portIds = new Set<string>()
    for (const port of [...result.data.inputs, ...result.data.outputs]) {
      if (portIds.has(port.id)) {
        setError(`接口 id 重复：${port.id}`)
        return
      }
      portIds.add(port.id)
    }
    const paramIds = new Set<string>()
    for (const param of result.data.params) {
      if (param.id === 'functionDefinition' || param.id === 'componentId') {
        setError(`参数 id 不能使用保留名：${param.id}`)
        return
      }
      if (paramIds.has(param.id)) {
        setError(`参数 id 重复：${param.id}`)
        return
      }
      paramIds.add(param.id)
    }
    if (!result.data.bindings.update) {
      setError('必须绑定 Update 函数')
      return
    }
    if (implementation.trim() === '') {
      setError('JavaScript 实现不能为空')
      return
    }
    onSave(result.data)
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
        aria-labelledby="function-binding-title"
      >
        <header className="modal-header">
          <h2 id="function-binding-title">函数绑定</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="modal-body function-binding-body">
          <p className="field-help">
            仿真执行下面的 JavaScript。实现需通过 <code>module.exports</code> 导出绑定函数， Update
            返回 <code>{'{ 输出端口id: 数值 }'}</code>。
          </p>
          {isBuiltin && (
            <p className="function-binding-note">
              这是内置算法示例。保存会创建一个本地副本，内置示例与工程中已放置的示例实例不会被修改。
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

          <div className="function-binding-toolbar">
            <span>生命周期绑定（函数名需与 JS 导出名一致）</span>
            <button className="btn btn-small" type="button" onClick={handleAutoMatch}>
              从实现自动匹配
            </button>
          </div>
          <div className="function-binding-grid function-binding-bindings">
            <label className="field-row">
              <span>Init（可选）</span>
              <input
                className="field-input"
                list={namesId}
                value={initBinding}
                placeholder="未绑定"
                onChange={(event) => setInitBinding(event.target.value)}
              />
            </label>
            <label className="field-row">
              <span>Update（必需）</span>
              <input
                className="field-input"
                list={namesId}
                value={updateBinding}
                onChange={(event) => setUpdateBinding(event.target.value)}
              />
            </label>
            <label className="field-row">
              <span>Reset（可选）</span>
              <input
                className="field-input"
                list={namesId}
                value={resetBinding}
                placeholder="未绑定"
                onChange={(event) => setResetBinding(event.target.value)}
              />
            </label>
            <label className="field-row">
              <span>Trigger（可选）</span>
              <input
                className="field-input"
                list={namesId}
                value={triggerBinding}
                placeholder="返回布尔或 { 输出id: 值 }"
                onChange={(event) => setTriggerBinding(event.target.value)}
              />
            </label>
            <datalist id={namesId}>
              {detectedNames.map((entry) => (
                <option key={entry} value={entry} />
              ))}
            </datalist>
          </div>
          <p className="field-help">
            {triggerBinding.trim()
              ? 'Init 首次 Update 前执行；Reset 在仿真复位时执行；Update 每 tick 执行（必需）；Trigger 在 Update 后执行，返回 true / false 写入唯一的 trigger 类型输出（多个触发输出请返回对象），也可返回 { 输出id: 值 }。'
              : 'Init 首次 Update 前执行；Reset 在仿真复位时执行；Update 每 tick 执行（必需）；Trigger 未绑定。持续控制器通常不需要 Trigger，带 data_ready 的分析器可绑定 Data_Ready 函数。'}
          </p>

          <FunctionInterfaceEditor
            inputs={inputs}
            outputs={outputs}
            params={params}
            onInputsChange={setInputs}
            onOutputsChange={setOutputs}
            onParamsChange={setParams}
          />

          <div className="field-row">
            <span>JavaScript 实现</span>
            <Suspense
              fallback={
                <textarea
                  className="field-textarea function-binding-code"
                  rows={14}
                  spellCheck={false}
                  value={implementation}
                  onChange={(event) => setImplementation(event.target.value)}
                />
              }
            >
              <FunctionCodeEditor value={implementation} onChange={setImplementation} />
            </Suspense>
          </div>
          <p className="field-help">
            行号、语法高亮、自动缩进、括号补全、Tab 缩进、Ctrl+Z / Ctrl+F 可用。
            <code>ctx</code> 提供 <code>state</code>、<code>params</code>、<code>inputs</code>、
            <code>outputs</code>、<code>tick</code>、<code>time</code>、<code>dt</code>
            ；实现运行在 Web Worker 中，不支持 <code>import</code> / <code>require</code>
            ，可使用 <code>Math</code> 等内置全局对象。检测到的函数名：
            {detectedNames.length > 0 ? ` ${detectedNames.join(', ')}` : ' 无'}
          </p>
          {error && <p className="field-error">{error}</p>}
        </div>

        <footer className="modal-footer">
          <button className="btn" type="button" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" type="button" onClick={handleSave}>
            保存函数
          </button>
        </footer>
      </div>
    </div>
  )
}
