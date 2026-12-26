<script lang="ts">
	import type { Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { workspace } from '$lib/stores/workspace.svelte';
	import AppShell from '$lib/components/AppShell.svelte';
	import Logo from '$lib/components/Logo.svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	$effect(() => {
		if (workspace.initialized && !workspace.isAuthenticated) {
			const next = encodeURIComponent(`${page.url.pathname}${page.url.search}`);
			void goto(`/login?next=${next}`, { replace: true });
		}
	});
</script>

{#if !workspace.initialized || !workspace.isAuthenticated}
	<div class="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--bg)]">
		<Logo size={38} subtitle="Expense Monitor" />
		<p class="text-xs text-[var(--fg-subtle)]">Verifying session…</p>
	</div>
{:else}
	<AppShell>
		{@render children()}
	</AppShell>
{/if}
