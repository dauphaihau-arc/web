import type { SearchParameters } from 'ofetch'
import type { NitroFetchOptions, NitroFetchRequest } from 'nitropack'
import { getApiErrorResponse } from './api-error'

export type RequestBehavior = {
  retryOnWakeUp?: boolean
  retryOnUnauthorized?: boolean
}

type RequestLifecycle = {
  markWaking?: () => void
  waitForBackend?: (options?: { force?: boolean }) => Promise<boolean>
}

type RefreshSessionConfig = {
  url: string
  options?: NitroFetchOptions<NitroFetchRequest>
}

export type CreateApiClientConfig = {
  getBaseURL: () => string
  getDefaultHeaders?: () => Record<string, string | undefined> | undefined
  isWakeUpError?: (error: unknown) => boolean
  lifecycle?: RequestLifecycle
  refreshSession?: RefreshSessionConfig

  /**
   * Awaited before each request is sent. Used to block category-bearing
   * requests from a client whose category identity contract is outdated.
   */
  guardRequest?: (url: string, options?: NitroFetchOptions<NitroFetchRequest>) => Promise<void>

  /**
   * Decides whether ofetch's own transport retry may run for a request URL.
   *
   * Returning `false` sends the request with `retry: 0`, so the first failure
   * surfaces immediately instead of being retried inside the transport (ofetch
   * retries a GET once by default, including on 409). The caller's higher-level
   * retry policies (query retry, guard probe) are unaffected and still govern
   * any retry above the transport. Returning `true` (or omitting the predicate)
   * preserves the caller's `retry` option and the transport default.
   */
  shouldRetryTransport?: (url: string) => boolean

  /**
   * Called for every failed request before the error is rethrown. Lets a client
   * react to a backend rejection such as an outdated category identity
   * generation (e.g. force a reload).
   */
  onRequestError?: (error: unknown) => void
}

export function getStatusCode(error: unknown) {
  const fetchError = error as {
    response?: { status?: number }
    statusCode?: number
    status?: number
  }

  return fetchError.response?.status ?? fetchError.statusCode ?? fetchError.status
}

export function isUnauthorizedError(error: unknown) {
  return getStatusCode(error) === 401
}

// The API only issues these codes when the session can be rotated: an expired
// access token, or a missing one while the refresh token is still present.
// Every other 401 (bad credentials, invalid signature, revoked session) and any
// 403 means a refresh cannot help, so the client must not attempt one.
const RECOVERABLE_AUTH_ERROR_CODES: Record<string, true> = {
  ACCESS_TOKEN_EXPIRED: true,
  ACCESS_TOKEN_MISSING: true,
}

const SERVER_TRANSPORT_TIMEOUT_MS = 5000

export function createApiClient(config: CreateApiClientConfig) {
  // One shared client; only transport policy diverges between SSR and browser.
  const isServer = typeof window === 'undefined'

  const resolveHeaders = (
    options?: NitroFetchOptions<NitroFetchRequest>,
  ) => {
    if (options?.baseURL !== undefined) {
      return options.headers
    }

    const defaultHeaders = config.getDefaultHeaders?.()

    if (!defaultHeaders) {
      return options?.headers
    }

    const headers = new Headers(options?.headers)

    for (const [key, value] of Object.entries(defaultHeaders)) {
      if (value !== undefined) {
        headers.set(key, value)
      }
    }

    return headers
  }

  const baseCustomFetch = async <
    DefaultT = unknown,
    DefaultR extends NitroFetchRequest = NitroFetchRequest,
    T = DefaultT,
    R extends NitroFetchRequest = DefaultR,
    O extends NitroFetchOptions<R> = NitroFetchOptions<R>,
  >(
    url: R,
    options?: O,
  ) => {
    const requestUrl = String(url)

    // Nuxt's SSR request context must be read before the guard yields.
    const baseURL = config.getBaseURL()
    const headers = resolveHeaders(options)

    await config.guardRequest?.(requestUrl, options)

    const fetchOptions = {
      baseURL,
      credentials: 'include',
      ...options,
      headers,
    } as NitroFetchOptions<R>

    // Server transports cannot rely on a browser wake-up retry loop, so keep
    // each request bounded and single-attempt unless the caller opts otherwise.
    if (isServer) {
      fetchOptions.timeout ??= SERVER_TRANSPORT_TIMEOUT_MS
      fetchOptions.retry ??= 0
    }

    if (config.shouldRetryTransport && !config.shouldRetryTransport(requestUrl)) {
      fetchOptions.retry = 0
    }

    return $fetch<T>(url, fetchOptions)
  }

  const requestWithWakeUpRecovery = async <T>(
    request: () => Promise<T>,
    behavior?: RequestBehavior,
  ) => {
    try {
      const response = await request()
      return response
    }
    catch (error) {
      config.onRequestError?.(error)

      // The server has no splash to wait behind and must not block a request
      // on a wake-up probe; surface the failure immediately.
      if (isServer) {
        throw error
      }

      if (
        !behavior?.retryOnWakeUp
        || !config.isWakeUpError?.(error)
        || !config.lifecycle?.waitForBackend
      ) {
        throw error
      }

      config.lifecycle.markWaking?.()

      const isBackendReady = await config.lifecycle.waitForBackend()

      if (!isBackendReady) {
        throw error
      }

      const response = await request()
      return response
    }
  }

  const refreshSession = async () => {
    if (!config.refreshSession) {
      throw new Error('Refresh session is not configured')
    }

    await requestWithWakeUpRecovery(
      () => baseCustomFetch(config.refreshSession!.url, {
        method: 'post',
        ...config.refreshSession!.options,
      }),
      {
        retryOnWakeUp: true,
        retryOnUnauthorized: false,
      },
    )
  }

  let browserRefreshPromise: Promise<void> | undefined

  const refreshSessionSingleFlight = () => {
    // Server clients can span users; only browser requests share refresh work.
    if (typeof window === 'undefined') {
      return refreshSession()
    }

    if (!browserRefreshPromise) {
      browserRefreshPromise = refreshSession().finally(() => {
        browserRefreshPromise = undefined
      })
    }

    return browserRefreshPromise
  }

  const requestWithAuthRecovery = async <T>(
    request: () => Promise<T>,
    behavior?: RequestBehavior,
  ) => {
    try {
      return await requestWithWakeUpRecovery(request, behavior)
    }
    catch (error) {
      if (
        !isRecoverableAuthError(error)
        || behavior?.retryOnUnauthorized === false
      ) {
        throw error
      }

      try {
        await refreshSessionSingleFlight()
        return await requestWithWakeUpRecovery(request, behavior)
      }
      catch {
        throw error
      }
    }
  }

  type TBody = NitroFetchOptions<NitroFetchRequest>['body']
  type TOptions = NitroFetchOptions<NitroFetchRequest>

  return {
    get: async <T>(
      url: string,
      params?: SearchParameters,
      option?: TOptions,
      behavior?: RequestBehavior,
    ) => {
      return await requestWithAuthRecovery(
        () => baseCustomFetch<T>(url, { method: 'get', params, ...option }),
        { retryOnWakeUp: true, retryOnUnauthorized: true, ...behavior },
      )
    },

    post: async <T>(
      url: string,
      body?: TBody,
      option?: TOptions,
      behavior?: RequestBehavior,
    ) => {
      return await requestWithAuthRecovery(
        () => baseCustomFetch<T>(url, { method: 'post', body, ...option }),
        { retryOnUnauthorized: true, ...behavior },
      )
    },

    put: async <T>(
      url: string,
      body?: TBody,
      option?: TOptions,
      behavior?: RequestBehavior,
    ) => {
      return await requestWithAuthRecovery(
        () => baseCustomFetch<T>(url, { method: 'put', body, ...option }),
        { retryOnUnauthorized: true, ...behavior },
      )
    },

    patch: async <T>(
      url: string,
      body?: TBody,
      option?: TOptions,
      behavior?: RequestBehavior,
    ) => {
      return await requestWithAuthRecovery(
        () => baseCustomFetch<T>(url, { method: 'patch', body, ...option }),
        { retryOnUnauthorized: true, ...behavior },
      )
    },

    delete: async <T>(
      url: string,
      params?: SearchParameters,
      body?: TBody,
      option?: TOptions,
      behavior?: RequestBehavior,
    ) => {
      return await requestWithAuthRecovery(
        () => baseCustomFetch<T>(url, {
          method: 'delete', params, body, ...option,
        }),
        { retryOnUnauthorized: true, ...behavior },
      )
    },
  }
}

export function isRecoverableAuthError(error: unknown) {
  if (!isUnauthorizedError(error)) {
    return false
  }

  const code = getApiErrorResponse(error)?.code

  return code !== undefined && RECOVERABLE_AUTH_ERROR_CODES[code] === true
}
