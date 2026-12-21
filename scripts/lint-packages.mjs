#!/usr/bin/env node
/**
 * Runs the Oxlint and ESLint passes over `packages/` concurrently.
 *
 * `lint:packages:fix` stays sequential because both tools write files.
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const webRoot = fileURLToPath(new URL('..', import.meta.url))

const commands = [
  { name: 'oxlint', args: ['packages'] },
  {
    name: 'eslint',
    args: ['--cache', '--no-warn-ignored', 'packages/**/*.{js,ts,vue}'],
  },
]

function run({ name, args }) {
  return new Promise((resolve) => {
    const child = spawn(name, args, {
      cwd: webRoot,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    })

    child.on('error', (error) => {
      console.error(`lint:packages: failed to start ${name}: ${error.message}`)
      resolve(1)
    })

    child.on('exit', (code, signal) => {
      if (signal) {
        console.error(`lint:packages: ${name} terminated by ${signal}`)
        resolve(1)
        return
      }

      resolve(code ?? 1)
    })
  })
}

const statuses = await Promise.all(commands.map(run))

if (statuses.some((status) => status !== 0)) {
  process.exit(1)
}
