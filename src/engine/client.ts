import * as Comlink from 'comlink'
import type { Project } from '../schema/project'
import type { ValidationIssue } from '../schema/validate'
import { useEngineStore } from '../store/engineStore'
import type { EngineApi, StartResult } from './api'
import { idleStatus, type CompileResult } from './types'

let api: Comlink.Remote<EngineApi> | null = null
let loadedSignature: string | null = null

function projectSignature(project: Project): string {
  return JSON.stringify(project)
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
    loadedSignature = projectSignature(project)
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
