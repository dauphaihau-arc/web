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

describe('admin middleware backend wake-up on the server', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.doMock('@arc/lib', async () => ({
      ...await vi.importActual('@arc/lib'),
      isBackendWakeUpError: (error: unknown) => error === wakeUpError,
    }));
    vi.doMock('~/shared/navigation/routes', () => ({
      routes: { login: () => '/login' },
    }));
    vi.doMock('~/domains/auth/utils/admin-access', () => ({
      hasAdminRole: () => false,
    }));
  });

  afterEach(() => {
    vi.doUnmock('~/domains/me/queries/current-user.query');
    vi.doUnmock('~/shared/navigation/routes');
    vi.doUnmock('~/domains/auth/utils/admin-access');
    vi.doUnmock('@arc/lib');
  });

  it('does not start another session request after a wake-up error for a resolved session', async () => {
    const refetch = vi.fn().mockRejectedValue(wakeUpError);
    mockCurrentUser({ user: { id: 'seller-1', roles: ['seller'] } }, refetch);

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
});
