import type { Mock } from 'vitest';
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

const navigateToMock = vi.fn();
const wakeUpError = new Error('backend wake-up');

vi.stubGlobal('defineNuxtRouteMiddleware', (middleware: unknown) => middleware);
vi.stubGlobal('navigateTo', navigateToMock);
vi.stubGlobal('useQueryClient', () => ({ setQueryData: vi.fn() }));

function mockCurrentUser(initialValue: unknown, refetch: Mock) {
  vi.doMock('~/domains/me/queries/current-user.query', () => ({
    useGetCurrentUser: () => ({
      data: { value: initialValue },
      refetch,
    }),
  }));
}

function mockWakeUpError() {
  vi.doMock('@arc/lib', async () => ({
    ...await vi.importActual('@arc/lib'),
    isBackendWakeUpError: (error: unknown) => error === wakeUpError,
  }));
}

describe('seller middleware backend wake-up on the server', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockWakeUpError();
    vi.doMock('~/shared/navigation/routes', () => ({
      routes: { login: () => '/login' },
    }));
    vi.doMock('~/domains/auth/utils/seller-access', () => ({
      hasSellerAccess: () => false,
    }));
  });

  afterEach(() => {
    vi.doUnmock('~/domains/me/queries/current-user.query');
    vi.doUnmock('~/shared/navigation/routes');
    vi.doUnmock('~/domains/auth/utils/seller-access');
    vi.doUnmock('@arc/lib');
  });

  it('does not start another session request after a wake-up error in auth middleware', async () => {
    const refetch = vi.fn().mockRejectedValue(wakeUpError);
    mockCurrentUser({ user: { id: 'user-1', roles: [] } }, refetch);

    const middleware = (await import('~/app/middleware/auth')).default;
    const result = await middleware({ fullPath: '/orders' } as never, {} as never);

    expect(result).toBeUndefined();
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledWith({ throwOnError: true });
    expect(navigateToMock).not.toHaveBeenCalled();
  });

  it('does not start another session request after a wake-up error when the session is unknown', async () => {
    const refetch = vi.fn().mockRejectedValue(wakeUpError);
    mockCurrentUser(undefined, refetch);

    const middleware = (await import('~/app/middleware/auth')).default;
    const result = await middleware({ fullPath: '/orders' } as never, {} as never);

    expect(result).toBeUndefined();
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(navigateToMock).not.toHaveBeenCalled();
  });

  it('does not start another session request after a wake-up error in onboarding middleware', async () => {
    const refetch = vi.fn().mockRejectedValue(wakeUpError);
    mockCurrentUser(undefined, refetch);

    const middleware = (await import('~/app/middleware/onboarding')).default;
    const result = await middleware({ path: '/sell', fullPath: '/sell' } as never, {} as never);

    expect(result).toBeUndefined();
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(navigateToMock).not.toHaveBeenCalled();
  });
});
