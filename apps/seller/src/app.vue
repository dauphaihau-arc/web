<script setup lang="ts">
import AppSplash from '@arc/ui/shells/app-splash.vue'
import BackendWakeUpOverlay from '@arc/ui/shells/backend-wake-up-overlay.vue'

const { status, isUnknown, isPending, isError, isReady, waitForBackend } = useBackendStatus()
const queryClient = useQueryClient()

const shouldShowBackendOverlay = computed(() => !isUnknown.value && (isPending.value || isError.value))

const retryBackend = () => {
  void waitForBackend({ force: true })
}

if (import.meta.client) {
  if (isUnknown.value) {
    void waitForBackend()
  }

  watch(
    () => status.value,
    (nextStatus, previousStatus) => {
      if (nextStatus !== 'ready' || previousStatus === 'ready') {
        return
      }

      // SSR-hydrated queries can settle in `error` while the backend is cold;
      // `refreshNuxtData` only covers Nuxt's own `useAsyncData` keys, so refetch
      // active errored TanStack queries once the backend answers. Healthy queries
      // are left alone to avoid doubling every load.
      void queryClient.refetchQueries({
        type: 'active',
        predicate: query => query.state.status === 'error',
      })
      void refreshNuxtData()
    },
  )
}
</script>

<template>
  <div class="min-h-screen">
    <DesktopGuard>
      <AppSplash v-if="isUnknown" />

      <NuxtLayout
        v-else-if="isReady"
        class="min-h-screen"
      >
        <NuxtPage />
      </NuxtLayout>

      <BackendWakeUpOverlay
        v-else-if="shouldShowBackendOverlay"
        :is-backend-pending="isPending"
        :is-backend-error="isError"
        @retry="retryBackend"
      />
    </DesktopGuard>

    <UNotifications />
    <UModals />
  </div>
</template>

<style>
</style>
