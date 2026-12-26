<script lang="ts">
	import { toastStore } from '$lib/stores/toast.svelte';
	import { CheckCircle2, AlertTriangle, Info, X, ShieldAlert } from 'lucide-svelte';
</script>

{#if toastStore.items.length > 0}
	<div
		class="pointer-events-none fixed right-4 bottom-20 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5 md:bottom-5"
		aria-live="polite"
		aria-atomic="true"
	>
		{#each toastStore.items as item (item.id)}
			<div
				class="pointer-events-auto animate-scale-in flex items-start gap-3 rounded-xl border p-3.5 shadow-[var(--shadow-pop)] backdrop-blur-md"
				style="background-color: var(--surface-elevated); border-color: var(--border-strong);"
			>
				<div class="mt-0.5 shrink-0">
					{#if item.variant === 'success'}
						<CheckCircle2 class="h-4 w-4" style="color: var(--success);" />
					{:else if item.variant === 'error'}
						<ShieldAlert class="h-4 w-4" style="color: var(--danger);" />
					{:else if item.variant === 'warning'}
						<AlertTriangle class="h-4 w-4" style="color: var(--warning);" />
					{:else}
						<Info class="h-4 w-4" style="color: var(--info);" />
					{/if}
				</div>

				<div class="min-w-0 flex-1">
					<p class="text-[13px] font-semibold text-[var(--fg)]">{item.title}</p>
					{#if item.message}
						<p class="mt-0.5 text-[12px] leading-relaxed text-[var(--fg-muted)]">{item.message}</p>
					{/if}
					{#if item.actionLabel && item.onAction}
						<button
							type="button"
							class="mt-2 inline-flex items-center rounded-md bg-[var(--accent-soft)] px-2.5 py-1 text-[12px] font-semibold text-[var(--accent)] transition hover:opacity-80"
							onclick={() => {
								item.onAction?.();
								toastStore.dismiss(item.id);
							}}
						>
							{item.actionLabel}
						</button>
					{/if}
				</div>

				<button
					type="button"
					aria-label="Dismiss notification"
					class="rounded-md p-1 text-[var(--fg-subtle)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]"
					onclick={() => toastStore.dismiss(item.id)}
				>
					<X class="h-3.5 w-3.5" />
				</button>
			</div>
		{/each}
	</div>
{/if}
