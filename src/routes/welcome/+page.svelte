<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { ROLE_META, getInitials, getTimeGreeting } from '$lib/utils/format';
	import { getSafeRedirectPath } from '$lib/utils/security';
	import Logo from '$lib/components/Logo.svelte';
	import { ArrowRight } from 'lucide-svelte';

	const nextPath = $derived(getSafeRedirectPath(page.url.searchParams.get('next'), '/dashboard'));
	const firstName = $derived((workspace.profile?.display_name ?? 'there').split(' ')[0]);
	const greeting = $derived(getTimeGreeting());
	const todayLabel = $derived(
		new Intl.DateTimeFormat('en-US', {
			weekday: 'long',
			month: 'long',
			day: 'numeric'
		}).format(new Date())
	);

	$effect(() => {
		if (workspace.initialized && !workspace.isAuthenticated) {
			void goto('/login', { replace: true });
		}
	});

	function goToDashboard() {
		void goto(nextPath || '/dashboard', { replace: true });
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			goToDashboard();
		}
	}
</script>

<svelte:head>
	<title>{greeting}, {firstName} — Logismos</title>
</svelte:head>

<svelte:window onkeydown={handleKeydown} />

<div class="flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] px-5 py-10">
	<div class="animate-scale-in card w-full max-w-md space-y-6 p-8 text-center sm:p-10">
		<div class="flex justify-center">
			<Logo size={36} showText={false} />
		</div>

		<div class="flex flex-col items-center">
			<div
				class="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)] text-lg font-bold text-[var(--accent-ink)]"
			>
				{getInitials(workspace.profile?.display_name ?? 'User')}
			</div>

			<p class="text-xs font-medium text-[var(--fg-subtle)]">{todayLabel}</p>
			<h1 class="mt-2 text-2xl font-semibold tracking-tight text-[var(--fg)] sm:text-[28px]">
				{greeting}, {firstName}
			</h1>

			{#if workspace.profile}
				<span
					class="mt-3 inline-flex rounded-full px-3 py-1 text-xs font-semibold"
					style={workspace.isAdmin
						? 'background: var(--info-soft); color: var(--info);'
						: workspace.isMember
							? 'background: var(--success-soft); color: var(--success);'
							: 'background: var(--warning-soft); color: var(--warning);'}
				>
					{ROLE_META[workspace.role].label} Access
				</span>
			{/if}

			<p class="mt-4 max-w-xs text-sm leading-relaxed text-[var(--fg-muted)]">
				Your expense workspace is ready.
			</p>
		</div>

		<button type="button" class="btn-primary w-full py-3 text-sm" onclick={goToDashboard}>
			<span>Go</span>
			<ArrowRight class="h-4 w-4" />
		</button>
	</div>
</div>
