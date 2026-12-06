<script setup lang="ts">
import TemporalOperations from '@nuxt-layers/temporal-gateway/presentation'
import type { TemporalOperations as Observation } from '@nuxt-layers/temporal-gateway/operations'
const enabled = useRuntimeConfig().public.temporalGatewayPresentation
const { data, status } = useFetch<{ permitted: boolean }>('/api/session', { server: false, cache: 'no-store' })
const access = computed(() => status.value === 'pending' || status.value === 'idle' ? 'checking' : data.value?.permitted ? 'permitted' : 'denied')
const load = () => $fetch<Observation>('/api/temporal-operations', { cache: 'no-store', retry: 0 })
</script>
<template><TemporalOperations v-if="enabled" :access="access" :load="load"/><p v-else>Presentation disabled.</p></template>
