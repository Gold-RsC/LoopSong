export type BlockCategoryId = 'source' | 'math' | 'controller' | 'scope'

export interface PaletteItem {
  id: string
  type: string
  label: string
}

export interface PaletteCategory {
  id: BlockCategoryId
  label: string
  color: string
  items: PaletteItem[]
}

/**
 * 元件库静态清单（M0）。
 * 拖拽、端口与仿真行为在后续里程碑接入，类型名与策划书 9.2 节保持一致。
 */
export const paletteCategories: PaletteCategory[] = [
  {
    id: 'source',
    label: '信号源',
    color: '#f2b94b',
    items: [
      { id: 'variable', type: 'variable', label: '变量' },
      { id: 'function', type: 'function', label: '函数发生器' },
    ],
  },
  {
    id: 'math',
    label: '数学 / 对象',
    color: '#9b8cff',
    items: [
      { id: 'sum', type: 'sum', label: '求和' },
      { id: 'gain', type: 'gain', label: '增益' },
      { id: 'integrator', type: 'integrator', label: '积分' },
      { id: 'firstOrder', type: 'firstOrder', label: '一阶' },
      { id: 'lc', type: 'lc', label: 'LC' },
      { id: 'stateSpace', type: 'stateSpace', label: '状态空间' },
      { id: 'saturation', type: 'saturation', label: '饱和' },
      { id: 'bridgeGain', type: 'bridgeGain', label: '桥增益' },
      { id: 'unitDelay', type: 'unitDelay', label: '延迟' },
    ],
  },
  {
    id: 'controller',
    label: '控制器',
    color: '#4ea8ff',
    items: [
      { id: 'pOnly', type: 'pOnly', label: 'P-only' },
      { id: 'pi', type: 'pi', label: 'PI' },
      { id: 'pd', type: 'pd', label: 'PD' },
      { id: 'pid', type: 'pid', label: 'PID' },
      { id: 'pr', type: 'pr', label: 'PR' },
      { id: 'qpr', type: 'qpr', label: 'QPR' },
    ],
  },
  {
    id: 'scope',
    label: '示波器',
    color: '#3ecf8e',
    items: [{ id: 'scope', type: 'scope', label: '示波器' }],
  },
]
