import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Ref } from 'vue'

const { stateStore } = vi.hoisted(() => ({
  stateStore: new Map<string, Ref<unknown>>(),
}))

vi.mock('#app', async () => {
  const { ref } = await import('vue')

  return {
    useState: (key: string, init: () => unknown) => {
      if (!stateStore.has(key)) {
        stateStore.set(key, ref(init()))
      }

      return stateStore.get(key)
    },
    useRuntimeConfig: () => ({ public: { apiBaseURL: 'http://api.test' } }),
  }
})

import { useBackendStatus } from './use-backend-status'

const fetchMock = vi.fn()

function createClientStateKey(name: string) {
  return `backend-status-test-${name}-${Math.random().toString(36).slice(2)}`
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('$fetch', fetchMock)
})

afterEach(() => {
  fetchMock.mockReset()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useBackendStatus', () => {
  it('stays pending through failed probes and becomes ready once the backend answers', async () => {
    vi.stubGlobal('window', {})
    fetchMock
      .mockRejectedValueOnce(new Error('cold start'))
      .mockRejectedValueOnce(new Error('still waking'))
      .mockResolvedValueOnce(undefined)

    const backend = useBackendStatus({
      stateKey: createClientStateKey('retry'),
      readyEndpoint: '/health/live',
    })

    const result = backend.waitForBackend()

    await vi.advanceTimersByTimeAsync(0)
    expect(backend.status.value).toBe('waking')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/health/live', { retry: 0, timeout: 2500 })

    await vi.advanceTimersByTimeAsync(2000)
    expect(backend.status.value).toBe('waking')
    expect(fetchMock).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(2000)
    await expect(result).resolves.toBe(true)
    expect(backend.status.value).toBe('ready')
    expect(backend.isReady.value).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('enters error only after the 90s deadline and recovers via auto-retry', async () => {
    vi.stubGlobal('window', {})
    fetchMock.mockRejectedValue(new Error('backend asleep'))

    const backend = useBackendStatus({
      stateKey: createClientStateKey('deadline'),
      readyEndpoint: '/health/live',
    })

    const result = backend.waitForBackend()

    await vi.advanceTimersByTimeAsync(89_000)
    expect(backend.status.value).toBe('waking')
    expect(backend.isError.value).toBe(false)

    await vi.advanceTimersByTimeAsync(1000)
    await expect(result).resolves.toBe(false)
    expect(backend.status.value).toBe('error')

    fetchMock.mockReset()
    fetchMock.mockResolvedValue(undefined)

    await vi.advanceTimersByTimeAsync(5000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(backend.status.value).toBe('ready')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('starts a fresh wait after error when called without force', async () => {
    vi.stubGlobal('window', {})
    fetchMock.mockRejectedValue(new Error('backend asleep'))

    const backend = useBackendStatus({
      stateKey: createClientStateKey('non-sticky'),
      readyEndpoint: '/health/live',
    })

    const first = backend.waitForBackend()
    await vi.advanceTimersByTimeAsync(90_000)
    await expect(first).resolves.toBe(false)
    expect(backend.status.value).toBe('error')

    fetchMock.mockReset()
    fetchMock.mockResolvedValue(undefined)

    await expect(backend.waitForBackend()).resolves.toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(backend.status.value).toBe('ready')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('allows markWaking from error but not from ready', async () => {
    vi.stubGlobal('window', {})
    const backend = useBackendStatus({
      stateKey: createClientStateKey('mark-waking'),
      readyEndpoint: '/health/live',
    })

    backend.setStatus('error')
    expect(backend.status.value).toBe('error')

    backend.markWaking()
    expect(backend.status.value).toBe('waking')

    backend.markReady()
    backend.markWaking()
    expect(backend.status.value).toBe('ready')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('leaves failed server waits unknown but lets markReady settle the SSR render', async () => {
    expect(typeof window).toBe('undefined')

    const backend = useBackendStatus({
      stateKey: createClientStateKey('server'),
      readyEndpoint: '/health/live',
    })

    await expect(backend.waitForBackend()).resolves.toBe(false)
    backend.markWaking()

    expect(backend.status.value).toBe('unknown')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)

    backend.markReady()

    expect(backend.status.value).toBe('ready')
    expect(vi.getTimerCount()).toBe(0)
  })
})
