import { computed, readonly } from 'vue'
import { useRuntimeConfig, useState } from '#app'

export type BackendStatus = 'unknown' | 'checking' | 'waking' | 'ready' | 'error'

export type UseBackendStatusOptions = {
  pingTimeoutMs?: number
  readyEndpoint?: string
  retryDelaysMs?: number[]
  stateKey?: string
}

// Browser clients wake a cold backend, so the probe targets liveness: it
// answers from the process without touching any dependency. Readiness stays an
// orchestrator concern and is never called from a page.
const DEFAULT_READY_PATH = '/health/live'
const DEFAULT_PING_TIMEOUT_MS = 2500
const WAKE_UP_DEADLINE_MS = 90_000
const DEFAULT_RETRY_DELAY_MS = 2000
const AUTO_RETRY_DELAY_MS = 5000

const wakeUpPromises = new Map<string, Promise<boolean>>()
const autoRetryTimers = new Map<string, ReturnType<typeof setTimeout>>()

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function joinURL(baseURL: string, path: string) {
  return `${baseURL.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

function clearAutoRetryTimer(stateKey: string) {
  const timer = autoRetryTimers.get(stateKey)

  if (timer !== undefined) {
    clearTimeout(timer)
    autoRetryTimers.delete(stateKey)
  }
}

export function useBackendStatus(options: UseBackendStatusOptions = {}) {
  const config = useRuntimeConfig()
  const stateKey = options.stateKey ?? 'backend-status'
  const status = useState<BackendStatus>(stateKey, () => 'unknown')
  const isUnknown = computed(() => status.value === 'unknown')
  const isPending = computed(() => ['checking', 'waking'].includes(status.value))
  const isError = computed(() => status.value === 'error')
  const isReady = computed(() => status.value === 'ready')

  const setStatus = (nextStatus: BackendStatus) => {
    if (nextStatus === 'ready') {
      clearAutoRetryTimer(stateKey)
    }

    status.value = nextStatus

    // SSR keeps `unknown` on failures (markWaking/waitForBackend are client-only),
    // but a settled SSR probe still marks the app ready for this render.
    if (typeof window !== 'undefined' && nextStatus === 'error') {
      scheduleAutoRetry()
    }
  }

  const markReady = () => {
    setStatus('ready')
  }

  const markWaking = () => {
    if (typeof window === 'undefined') {
      return
    }

    if (status.value !== 'ready') {
      setStatus('waking')
    }
  }

  const pingBackend = async () => {
    const apiBaseURL = String(config.public.apiBaseURL ?? '')

    const readyEndpoint = options.readyEndpoint
      ?? (apiBaseURL ? joinURL(apiBaseURL, DEFAULT_READY_PATH) : DEFAULT_READY_PATH)

    await $fetch(readyEndpoint, {
      retry: 0,
      timeout: options.pingTimeoutMs ?? DEFAULT_PING_TIMEOUT_MS,
    })
  }

  let waitForBackend: (waitOptions?: { force?: boolean }) => Promise<boolean>

  const scheduleAutoRetry = () => {
    if (typeof window === 'undefined' || autoRetryTimers.has(stateKey)) {
      return
    }

    const timer = setTimeout(() => {
      autoRetryTimers.delete(stateKey)

      if (status.value === 'error') {
        void waitForBackend()
      }
    }, AUTO_RETRY_DELAY_MS)

    autoRetryTimers.set(stateKey, timer)
  }

  waitForBackend = async (waitOptions?: { force?: boolean }) => {
    if (typeof window === 'undefined') {
      return false
    }

    clearAutoRetryTimer(stateKey)

    const activeWakeUpPromise = wakeUpPromises.get(stateKey)

    if (activeWakeUpPromise) {
      return await activeWakeUpPromise
    }

    const wakeUpPromise = (async () => {
      const shouldKeepSplashDuringInitialCheck = status.value === 'unknown' && !waitOptions?.force
      const retryDelayMs = options.retryDelaysMs?.[0] ?? DEFAULT_RETRY_DELAY_MS
      const deadline = Date.now() + WAKE_UP_DEADLINE_MS

      if (!shouldKeepSplashDuringInitialCheck) {
        setStatus('checking')
      }

      for (;;) {
        try {
          await pingBackend()
          markReady()
          return true
        }
        catch {
          setStatus('waking')

          const remainingMs = deadline - Date.now()

          if (remainingMs <= 0) {
            setStatus('error')
            return false
          }

          await sleep(Math.min(retryDelayMs, remainingMs))

          if (Date.now() >= deadline) {
            setStatus('error')
            return false
          }
        }
      }
    })()

    wakeUpPromises.set(stateKey, wakeUpPromise)

    try {
      return await wakeUpPromise
    }
    finally {
      wakeUpPromises.delete(stateKey)
    }
  }

  if (typeof window !== 'undefined' && status.value === 'error') {
    scheduleAutoRetry()
  }

  return {
    status: readonly(status),
    isUnknown: readonly(isUnknown),
    isPending: readonly(isPending),
    isError: readonly(isError),
    isReady: readonly(isReady),
    markReady,
    markWaking,
    setStatus,
    waitForBackend,
  }
}
