<script lang="ts">
	import { goto } from '$app/navigation';
	import { workspace } from '$lib/stores/workspace.svelte';
	import Logo from '$lib/components/Logo.svelte';

	$effect(() => {
		if (!workspace.initialized) return;
		if (workspace.isAuthenticated) {
			void goto('/dashboard', { replace: true });
		} else {
			void goto('/login', { replace: true });
		}
	});
</script>

<div class="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--bg)]">
	<Logo size={40} subtitle="Expense Monitor" />
	<p class="text-xs font-medium text-[var(--fg-subtle)]">Opening secure workspace…</p>
</div>
