#!/usr/bin/env node
import { createServer } from 'vite'

const server = await createServer({
  appType: 'custom',
  logLevel: 'error',
  server: { middlewareMode: true },
})

try {
  const { runSimulationCli } = await server.ssrLoadModule('/src/cli/simulate.ts')
  process.exitCode = await runSimulationCli(process.argv.slice(2))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
} finally {
  await server.close()
}
