import type { BlockRole } from '../schema/project'

export const BLOCK_ROLE_OPTIONS: Array<{ value: BlockRole; label: string }> = [
  { value: 'reference', label: '参考' },
  { value: 'error', label: '误差' },
  { value: 'controller', label: '控制器' },
  { value: 'limiter', label: '限幅' },
  { value: 'modulator', label: '调制' },
  { value: 'mode', label: '模式' },
  { value: 'protection', label: '保护' },
  { value: 'plant', label: '被控对象' },
  { value: 'measurement', label: '测量' },
  { value: 'source', label: '信号源' },
  { value: 'scope', label: '示波' },
  { value: 'other', label: '其他' },
]

export const BLOCK_ROLE_LABELS: Record<BlockRole, string> = Object.fromEntries(
  BLOCK_ROLE_OPTIONS.map((option) => [option.value, option.label]),
) as Record<BlockRole, string>

export const BLOCK_ROLE_COLORS: Record<BlockRole, string> = {
  reference: '#f2b94b',
  error: '#e879f9',
  controller: '#4ea8ff',
  limiter: '#ff9f6b',
  modulator: '#a78bfa',
  mode: '#2dd4bf',
  protection: '#f87171',
  plant: '#9bd49d',
  measurement: '#3ecf8e',
  source: '#f2b94b',
  scope: '#3ecf8e',
  other: '#9aa7b8',
}
