import type { Mock } from 'vitest';
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

const navigateToMock = vi.fn();
const wakeUpError = new Error('backend wake-up');

vi.stubGlobal('defineNuxtRouteMiddleware', (middleware: unknown) => middleware);
vi.stubGlobal('navigateTo', navigateToMock);

function mockCurrentUser(initialValue: unknown, refetch: Mock) {
  vi.doMock('~/domains/me/queries/current-user.query', () => ({
    useGetCurrentUser: () => ({
      data: { value: initialValue },
      refetch,
    }),
  }));
}

describe('storefront middleware backend wake-up on the server', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.doMock('@arc/lib', async () => ({
      ...await vi.importActual('@arc/lib'),
      isBackendWakeUpError: (error: unknown) => error === wakeUpError,
    }));
    vi.doMock('~/shared/navigation/routes', () => ({
      routes: { home: () => '/' },
    }));
    vi.doMock('~/shared/composables/use-localized-route', () => ({
      useLocalizedRoute: () => ({ localizePath: (path: string) => path }),
    }));
    vi.doMock('~/domains/auth/utils/seller-access', () => ({
      hasCustomerAccess: () => false,
      hasAdminRole: () => false,
    }));
  });

  afterEach(() => {
    vi.doUnmock('~/domains/me/queries/current-user.query');
    vi.doUnmock('~/shared/navigation/routes');
    vi.doUnmock('~/shared/composables/use-localized-route');
    vi.doUnmock('~/domains/auth/utils/seller-access');
    vi.doUnmock('@arc/lib');
  });

  it('does not start another session request after a wake-up error in auth middleware', async () => {
    const refetch = vi.fn().mockRejectedValue(wakeUpError);
    mockCurrentUser({ user: null }, refetch);

    const middleware = (await import('~/app/middleware/auth')).default;
    const result = await middleware({} as never, {} as never);

    expect(result).toBeUndefined();
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledWith({ throwOnError: true });
    expect(navigateToMock).not.toHaveBeenCalled();
  });

  it('does not start another session request after a wake-up error in shop middleware', async () => {
    const refetch = vi.fn().mockRejectedValue(wakeUpError);
    mockCurrentUser({ user: { id: 'user-1', roles: ['customer'], shop: null } }, refetch);

    const middleware = (await import('~/app/middleware/shop')).default;
    const result = await middleware({} as never, {} as never);

    expect(result).toBeUndefined();
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledWith({ throwOnError: true });
    expect(navigateToMock).not.toHaveBeenCalled();
  });
});
