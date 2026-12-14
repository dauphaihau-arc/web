<script setup lang="ts">
import Empty from '../patterns/empty.vue'
import { ICON_NAME_BY_ALIAS } from '../foundation/app-icon.constants'

const props = withDefaults(defineProps<{
  isBackendPending: boolean
  isBackendError: boolean
  pendingTitle?: string
  pendingDescription?: string
  errorTitle?: string
  errorDescription?: string
  retryLabel?: string
}>(), {
  pendingTitle: 'Getting things ready',
  pendingDescription: 'This can take a few seconds.',
  errorTitle: 'We couldn’t connect',
  errorDescription: 'Check your connection, then try again.',
  retryLabel: 'Retry',
})

const emit = defineEmits<{
  retry: []
}>()

const shouldShowRetryAction = computed(() => props.isBackendError && !props.isBackendPending)

const title = computed(() =>
  shouldShowRetryAction.value ? props.errorTitle : props.pendingTitle,
)

const description = computed(() =>
  shouldShowRetryAction.value ? props.errorDescription : props.pendingDescription,
)
</script>

<template>
  <div
    class="fixed inset-0 z-[100] grid place-content-center bg-surface px-4"
  >
    <Empty
      variant="naked"
      size="xl"
      :icon="ICON_NAME_BY_ALIAS.offline"
      :loading="isBackendPending"
      :title="title"
      :description="description"
    >
      <template
        v-if="shouldShowRetryAction"
        #actions
      >
        <UButton
          color="gray"
          size="sm"
          @click="emit('retry')"
        >
          {{ retryLabel }}
        </UButton>
      </template>
    </Empty>
  </div>
</template>
