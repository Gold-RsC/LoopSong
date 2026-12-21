/** 命令层：runSimulationCli 总调度（加载工程并分派命令）。 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { hydrateBuiltinProject } from '../../components/hydrate'
import type { SimulationEvent } from '../../schema/events'
import { decodeProject, ProjectFormatError, type Project } from '../../schema/project'
import type { TestbenchConfig } from '../../schema/testbench'
import { loadEventScheduleFile, loadTestbenchFile } from '../io/files'
import { parseArgs } from '../options/parse'
import type { CliOptions } from '../options/types'
import { applyOverrides } from '../options/overrides'
import { buildEventBatches } from '../shared/events'
import { CliUsageError } from '../options/usage'
import { emitEvaluationConfigError, runEvaluateMode } from './evaluate'
import { runAuditLayout, runDescribeBlock, runDescribeFunction, runListFunctions } from './query'
import { runAutoLayoutMode } from './autolayout'
import { runOrderCheckMode } from './order'
import { runPinCheckMode } from './pins'
import { runSimulateMode } from './simulate'
import { runSweepMode } from './sweep'
import { runValidateMode } from './validate'

export async function runSimulationCli(argv: string[]): Promise<number> {
  let options: CliOptions
  try {
    const parsed = parseArgs(argv)
    if ('help' in parsed) {
      console.log(parsed.help)
      return 0
    }
    options = parsed
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    console.error('使用 --help 查看用法。')
    return 2
  }

  if (options.describeBlock !== undefined) {
    return runDescribeBlock(options.describeBlock, options)
  }
  if (options.describeFunction && !options.projectPath) {
    return runDescribeFunction(undefined, options.describeFunction, options)
  }
  if (options.listFunctions && !options.projectPath) {
    return runListFunctions(undefined, options)
  }
  if (options.validate) {
    return runValidateMode(options)
  }
  if (options.checkPins) {
    return runPinCheckMode(options)
  }
  if (options.checkOrder) {
    return runOrderCheckMode(options)
  }
  if (options.autoLayout) {
    return runAutoLayoutMode(options)
  }

  let project: Project
  try {
    const text = readFileSync(resolve(options.projectPath), 'utf8')
    project = hydrateBuiltinProject(decodeProject(text))
    applyOverrides(project, options.overrides)
    project.global = { ...project.global, mode: 'max' }
  } catch (error) {
    let message: string
    let usage = false
    if (error instanceof ProjectFormatError) {
      message = `工程格式错误：${error.issues.join('；')}`
    } else if (error instanceof CliUsageError) {
      message = error.message
      usage = true
    } else {
      message = `读取工程失败：${error instanceof Error ? error.message : String(error)}`
    }
    if (options.evaluate) {
      const code = emitEvaluationConfigError(
        { project: resolve(options.projectPath), projectName: '' },
        { name: '' },
        message,
        options,
      )
      if (usage && !options.quiet) {
        console.error('使用 --help 查看用法。')
      }
      return code
    }
    console.error(message)
    if (usage) {
      console.error('使用 --help 查看用法。')
      return 2
    }
    return 1
  }

  if (options.listFunctions) {
    return runListFunctions(project, options)
  }
  if (options.describeFunction) {
    return runDescribeFunction(project, options.describeFunction, options)
  }

  let externalTestbench: TestbenchConfig | undefined
  if (options.testbenchPath) {
    try {
      externalTestbench = loadTestbenchFile(options.testbenchPath)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (options.evaluate) {
        return emitEvaluationConfigError(
          { project: resolve(options.projectPath), projectName: project.meta.name },
          { name: project.meta.name, tickRate: project.global.tickRate },
          message,
          options,
        )
      }
      console.error(message)
      return 2
    }
  }
  const testbench = externalTestbench ?? project.testbench

  let fileEvents: SimulationEvent[] = []
  if (options.eventsPath) {
    try {
      fileEvents = loadEventScheduleFile(options.eventsPath)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (options.evaluate) {
        return emitEvaluationConfigError(
          { project: resolve(options.projectPath), projectName: project.meta.name },
          { name: project.meta.name, tickRate: project.global.tickRate },
          message,
          options,
        )
      }
      console.error(message)
      return 2
    }
  }
  const eventBatches = buildEventBatches(options.inlineEvents, fileEvents)

  if (options.auditLayout) {
    return runAuditLayout(project, options)
  }

  const payloadBase = {
    project: resolve(options.projectPath),
    projectName: project.meta.name,
  }

  if (options.evaluate) {
    if (!testbench) {
      return emitEvaluationConfigError(
        payloadBase,
        { name: project.meta.name, tickRate: project.global.tickRate },
        '工程未定义 testbench；请使用 --testbench <文件> 或在工程 JSON 中添加 testbench 字段。',
        options,
      )
    }
    return runEvaluateMode(project, options, testbench, payloadBase, eventBatches)
  }

  if (options.sweepAxes.length > 0) {
    return runSweepMode(project, options, testbench, payloadBase, eventBatches)
  }

  return runSimulateMode(project, options, eventBatches, payloadBase)
}
