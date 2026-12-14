import type { ComponentDefinition } from '../schema/project'
import { diansaiComponents } from './diansai'

/**
 * 组件库中可见的内置组件。
 *
 * 旧的一阶 / 二阶 / LC / 电机等对象预设已移到示例工程内部
 * （src/examples/objects.ts），不再作为全局内置组件展示或导出。
 */
export const builtinComponents: ComponentDefinition[] = [...diansaiComponents]
