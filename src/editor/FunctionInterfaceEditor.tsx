import type { FunctionPort } from '../functions/types'
import type { ComponentParam } from '../schema/project'

interface FunctionInterfaceEditorProps {
  inputs: FunctionPort[]
  outputs: FunctionPort[]
  params: ComponentParam[]
  onInputsChange: (inputs: FunctionPort[]) => void
  onOutputsChange: (outputs: FunctionPort[]) => void
  onParamsChange: (params: ComponentParam[]) => void
  showInputs?: boolean
  showOutputs?: boolean
  showParams?: boolean
  helpText?: string
}

const PORT_KIND_LABELS: Record<string, string> = {
  number: '数值',
  bool: '布尔',
  trigger: '触发',
}

function defaultValueForKind(kind: ComponentParam['kind']): unknown {
  if (kind === 'boolean') {
    return false
  }
  if (kind === 'text') {
    return ''
  }
  if (kind === 'json') {
    return null
  }
  if (kind === 'select') {
    return ''
  }
  return 0
}

function nextId(prefix: string, ids: Set<string>): string {
  let index = 1
  while (ids.has(`${prefix}${index}`)) {
    index += 1
  }
  return `${prefix}${index}`
}

function updateAt<T>(items: T[], index: number, patch: Partial<T>): T[] {
  return items.map((item, current) => (current === index ? { ...item, ...patch } : item))
}

function removeAt<T>(items: T[], index: number): T[] {
  return items.filter((_, current) => current !== index)
}

function PortRow({
  port,
  index,
  direction,
  onPatch,
  onRemove,
}: {
  port: FunctionPort
  index: number
  direction: 'input' | 'output'
  onPatch: (patch: Partial<FunctionPort>) => void
  onRemove: () => void
}) {
  const directionName = direction === 'input' ? '输入' : '输出'
  return (
    <div className="function-interface-row">
      <input
        className="field-input function-interface-id"
        value={port.id}
        aria-label={`${directionName} ${index + 1} id`}
        placeholder="id"
        onChange={(event) => onPatch({ id: event.target.value })}
      />
      <input
        className="field-input function-interface-label"
        value={port.label}
        aria-label={`${directionName} ${index + 1} 名称`}
        placeholder="显示名称"
        onChange={(event) => onPatch({ label: event.target.value })}
      />
      <input
        className="field-input function-interface-unit"
        value={port.unit ?? ''}
        aria-label={`${directionName} ${index + 1} 单位`}
        placeholder="单位"
        onChange={(event) => onPatch({ unit: event.target.value || undefined })}
      />
      {direction === 'output' && (
        <select
          className="field-input function-interface-kind"
          value={port.kind ?? 'number'}
          aria-label={`输出 ${index + 1} 类型`}
          onChange={(event) => onPatch({ kind: event.target.value as FunctionPort['kind'] })}
        >
          {Object.entries(PORT_KIND_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      )}
      <button
        className="icon-btn"
        type="button"
        aria-label={`删除${directionName} ${port.id}`}
        title={`删除${directionName}`}
        onClick={onRemove}
      >
        ✕
      </button>
    </div>
  )
}

function ParamDefaultEditor({
  param,
  onPatch,
}: {
  param: ComponentParam
  onPatch: (patch: Partial<ComponentParam>) => void
}) {
  if (param.kind === 'boolean') {
    return (
      <select
        className="field-input function-param-default"
        value={param.defaultValue === true ? 'true' : 'false'}
        aria-label={`参数 ${param.id} 默认值`}
        onChange={(event) => onPatch({ defaultValue: event.target.value === 'true' })}
      >
        <option value="false">假</option>
        <option value="true">真</option>
      </select>
    )
  }
  if (param.kind === 'number') {
    return (
      <input
        className="field-input function-param-default"
        type="number"
        value={typeof param.defaultValue === 'number' ? param.defaultValue : 0}
        aria-label={`参数 ${param.id} 默认值`}
        onChange={(event) => onPatch({ defaultValue: Number(event.target.value) })}
      />
    )
  }
  if (param.kind === 'text') {
    return (
      <input
        className="field-input function-param-default"
        value={typeof param.defaultValue === 'string' ? param.defaultValue : ''}
        aria-label={`参数 ${param.id} 默认值`}
        onChange={(event) => onPatch({ defaultValue: event.target.value })}
      />
    )
  }
  return (
    <input
      className="field-input function-param-default"
      key={`${param.id}-${JSON.stringify(param.defaultValue)}`}
      defaultValue={JSON.stringify(param.defaultValue ?? null)}
      aria-label={`参数 ${param.id} 默认值 JSON`}
      title="JSON 默认值，失焦时解析"
      onBlur={(event) => {
        try {
          onPatch({ defaultValue: JSON.parse(event.target.value) })
        } catch {
          // 非法 JSON 保持原值，输入框继续显示原始文本
        }
      }}
    />
  )
}

export default function FunctionInterfaceEditor({
  inputs,
  outputs,
  params,
  onInputsChange,
  onOutputsChange,
  onParamsChange,
  showInputs = true,
  showOutputs = true,
  showParams = true,
  helpText,
}: FunctionInterfaceEditorProps) {
  const allPortIds = new Set([...inputs.map((port) => port.id), ...outputs.map((port) => port.id)])

  const addInput = () => {
    const id = nextId('in', allPortIds)
    onInputsChange([...inputs, { id, label: `输入 ${inputs.length + 1}` }])
  }

  const addOutput = () => {
    const id = nextId('out', allPortIds)
    onOutputsChange([...outputs, { id, label: `输出 ${outputs.length + 1}`, kind: 'number' }])
  }

  const addParam = () => {
    const ids = new Set(params.map((param) => param.id))
    const id = nextId('p', ids)
    onParamsChange([
      ...params,
      {
        id,
        label: `参数 ${params.length + 1}`,
        kind: 'number',
        defaultValue: 0,
      },
    ])
  }

  return (
    <section className="function-interface-editor" aria-label="函数接口与参数">
      <p className="field-help">
        {helpText ??
          '方法输入按顺序映射为 JS 实参；返回值对象按输出 id 映射到端口；输出类型决定端口颜色与信号语义。'}
      </p>

      {showInputs && (
        <div className="function-interface-section">
          <div className="function-interface-heading">
            <h4>输入</h4>
            <button className="btn btn-small" type="button" onClick={addInput}>
              + 输入
            </button>
          </div>
          {inputs.length === 0 && <p className="component-config-empty">还没有输入接口</p>}
          {inputs.map((port, index) => (
            <PortRow
              key={index}
              port={port}
              index={index}
              direction="input"
              onPatch={(patch) => onInputsChange(updateAt(inputs, index, patch))}
              onRemove={() => onInputsChange(removeAt(inputs, index))}
            />
          ))}
        </div>
      )}

      {showOutputs && (
        <div className="function-interface-section">
          <div className="function-interface-heading">
            <h4>输出</h4>
            <button className="btn btn-small" type="button" onClick={addOutput}>
              + 输出
            </button>
          </div>
          {outputs.length === 0 && <p className="component-config-empty">还没有输出接口</p>}
          {outputs.map((port, index) => (
            <PortRow
              key={index}
              port={port}
              index={index}
              direction="output"
              onPatch={(patch) => onOutputsChange(updateAt(outputs, index, patch))}
              onRemove={() => onOutputsChange(removeAt(outputs, index))}
            />
          ))}
        </div>
      )}

      {showParams && (
        <div className="function-interface-section">
          <div className="function-interface-heading">
            <h4>参数</h4>
            <button className="btn btn-small" type="button" onClick={addParam}>
              + 参数
            </button>
          </div>
          {params.length === 0 && <p className="component-config-empty">还没有参数</p>}
          {params.map((param, index) => (
            <div className="function-interface-row function-param-row" key={index}>
              <input
                className="field-input function-interface-id"
                value={param.id}
                aria-label={`参数 ${index + 1} id`}
                placeholder="id"
                onChange={(event) =>
                  onParamsChange(updateAt(params, index, { id: event.target.value }))
                }
              />
              <input
                className="field-input function-interface-label"
                value={param.label}
                aria-label={`参数 ${index + 1} 名称`}
                placeholder="显示名称"
                onChange={(event) =>
                  onParamsChange(updateAt(params, index, { label: event.target.value }))
                }
              />
              <select
                className="field-input function-param-kind"
                value={param.kind}
                aria-label={`参数 ${index + 1} 类型`}
                onChange={(event) => {
                  const kind = event.target.value as ComponentParam['kind']
                  onParamsChange(
                    updateAt(params, index, {
                      kind,
                      defaultValue: defaultValueForKind(kind),
                    }),
                  )
                }}
              >
                <option value="number">数值</option>
                <option value="boolean">布尔</option>
                <option value="text">文本</option>
                {param.kind === 'json' && <option value="json">JSON</option>}
                {param.kind === 'select' && <option value="select">选择</option>}
              </select>
              <ParamDefaultEditor
                param={param}
                onPatch={(patch) => onParamsChange(updateAt(params, index, patch))}
              />
              <button
                className="icon-btn"
                type="button"
                aria-label={`删除参数 ${param.id}`}
                title="删除参数"
                onClick={() => onParamsChange(removeAt(params, index))}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
