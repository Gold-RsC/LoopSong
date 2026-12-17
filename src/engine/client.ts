import * as Comlink from 'comlink'
import type { Project } from '../schema/project'
import type { ValidationIssue } from '../schema/validate'
import { useEngineStore } from '../store/engineStore'
import type { EngineApi, StartResult } from './api'
import { idleStatus, type CompileResult } from './types'

let api: Comlink.Remote<EngineApi> | null = null
let loadedProject: Project | null = null
let loadedSignature: string | null = null

function projectSignature(project: Project): string {
  return JSON.stringify(project)
}

function structureKey(project: Project): string {
  return JSON.stringify({
    global: project.global,
    blocks: project.blocks.map((block) => ({
      id: block.id,
      type: block.type,
      constexpr: block.constexpr === true,
      ...(block.type === 'functionCall' ? { params: block.params } : {}),
    })),
    connections: project.connections.map((connection) => ({
      id: connection.id,
      from: connection.from,
      to: connection.to,
    })),
    components: project.components,
    functionModules: project.functionModules ?? [],
    functionInstances: project.functionInstances ?? [],
  })
}

function rememberProject(project: Project): void {
  loadedProject = structuredClone(project)
  loadedSignature = projectSignature(project)
}

function getApi(): Comlink.Remote<EngineApi> {
  if (!api) {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    api = Comlink.wrap<EngineApi>(worker)
    void api.subscribeStatus(
      Comlink.proxy((status) => {
        useEngineStore.getState().setStatus(status)
      }),
    )
    void api.subscribeScope(
      Comlink.proxy((frames) => {
        useEngineStore.getState().setScopeFrames(frames)
      }),
    )
  }
  return api
}

export function isProjectLoaded(project: Project): boolean {
  return loadedSignature === projectSignature(project)
}

export async function loadEngineProject(project: Project): Promise<CompileResult> {
  try {
    const result = await getApi().load(project)
    rememberProject(project)
    useEngineStore.getState().setIssues(result.issues)
    return result
  } catch (error) {
    const message = error instanceof Error ? error.message : '仿真 Worker 通信失败'
    const issues: ValidationIssue[] = [{ severity: 'error', message }]
    useEngineStore.getState().setIssues(issues)
    useEngineStore.getState().setStatus({
      ...idleStatus(project.global.tickRate, project.global.mode),
      error: message,
    })
    return { ok: false, issues }
  }
}

/**
 * 仅参数变化时通过 updateParams 增量下发，避免重新编译 / tick 归零；
 * 拓扑、触发或全局设置变化才重新加载工程。
 */
export async function syncEngineProject(project: Project): Promise<CompileResult> {
  if (
    !loadedProject ||
    !useEngineStore.getState().status.compiled ||
    structureKey(loadedProject) !== structureKey(project)
  ) {
    return loadEngineProject(project)
  }

  const previous = loadedProject
  try {
    for (const block of project.blocks) {
      const cached = previous.blocks.find((candidate) => candidate.id === block.id)
      if (!cached || JSON.stringify(cached.params) !== JSON.stringify(block.params)) {
        await getApi().updateParams(block.id, block.params)
      }
      if (JSON.stringify(cached?.inputValues ?? {}) !== JSON.stringify(block.inputValues ?? {})) {
        await getApi().updateInputValues(block.id, block.inputValues ?? {})
      }
    }
    rememberProject(project)
    return { ok: true, issues: useEngineStore.getState().issues }
  } catch (error) {
    const message = error instanceof Error ? error.message : '参数同步失败'
    const issues: ValidationIssue[] = [{ severity: 'error', message }]
    useEngineStore.getState().setIssues(issues)
    return { ok: false, issues }
  }
}

export async function startEngine(): Promise<StartResult> {
  try {
    return await getApi().start()
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '启动仿真失败' }
  }
}

export async function pauseEngine(): Promise<void> {
  try {
    await getApi().pause()
  } catch {
    // Worker 已销毁时忽略
  }
}

export async function stepEngine(count = 1): Promise<void> {
  try {
    await getApi().step(count)
  } catch {
    // Worker 已销毁时忽略
  }
}

export async function debugStepEngine(): Promise<void> {
  try {
    await getApi().debugStep()
  } catch {
    // Worker 已销毁时忽略
  }
}

export async function clearDebugEngine(): Promise<void> {
  try {
    await getApi().clearDebug()
  } catch {
    // Worker 已销毁时忽略
  }
}

export async function resetEngine(): Promise<void> {
  try {
    await getApi().reset()
  } catch {
    // Worker 已销毁时忽略
  }
}

export async function updateEngineParams(
  blockId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  try {
    await getApi().updateParams(blockId, patch)
    if (loadedProject) {
      const block = loadedProject.blocks.find((candidate) => candidate.id === blockId)
      if (block) {
        block.params = { ...block.params, ...patch }
        loadedSignature = projectSignature(loadedProject)
      }
    }
  } catch {
    // Worker 已销毁时忽略
  }
}

export async function updateEngineInputValues(
  blockId: string,
  inputValues: Record<string, number>,
): Promise<void> {
  try {
    await getApi().updateInputValues(blockId, inputValues)
    if (loadedProject) {
      const block = loadedProject.blocks.find((candidate) => candidate.id === blockId)
      if (block) {
        block.inputValues = { ...inputValues }
        loadedSignature = projectSignature(loadedProject)
      }
    }
  } catch {
    // Worker 已销毁时忽略
  }
}

export async function getEngineScopeCsv(scopeId: string): Promise<string | null> {
  try {
    return await getApi().getScopeCsv(scopeId)
  } catch {
    return null
  }
}

export async function resetProbeReading(blockId: string): Promise<void> {
  try {
    await getApi().resetProbeReading(blockId)
  } catch {
    // Worker 已销毁时忽略
  }
}
