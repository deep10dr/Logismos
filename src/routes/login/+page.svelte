<script lang="ts">
	import { dev } from '$app/env';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { loginSchema } from '$lib/validation';
	import { getSafeRedirectPath } from '$lib/utils/security';
	import Logo from '$lib/components/Logo.svelte';
	import { Eye, EyeOff, ArrowRight, AlertCircle, Lock } from 'lucide-svelte';

	let email = $state('');
	let password = $state('');
	let showPassword = $state(false);
	let submitting = $state(false);
	let justLoggedIn = $state(false);
	let formError = $state<string | null>(null);
	let fieldErrors = $state<Record<string, string>>({});

	const nextPath = $derived(getSafeRedirectPath(page.url.searchParams.get('next'), '/dashboard'));

	$effect(() => {
		if (workspace.initialized && workspace.isAuthenticated && !justLoggedIn) {
			void goto(nextPath || '/dashboard', { replace: true });
		}
	});

	async function handleLogin(event: SubmitEvent) {
		event.preventDefault();
		formError = null;
		fieldErrors = {};

		const parsed = loginSchema.safeParse({ email, password });
		if (!parsed.success) {
			for (const issue of parsed.error.issues) {
				fieldErrors[String(issue.path[0] ?? 'form')] = issue.message;
			}
			return;
		}

		submitting = true;
		justLoggedIn = true;
		try {
			if (workspace.mode === 'supabase') {
				const res = await workspace.signInWithSupabase(parsed.data.email, parsed.data.password);
				if (res.error) {
					justLoggedIn = false;
					formError = res.error;
					return;
				}
				const target = nextPath && nextPath !== '/dashboard' ? `/welcome?next=${encodeURIComponent(nextPath)}` : '/welcome';
				await goto(target, { replace: true });
			} else if (dev) {
				const res = await workspace.authenticateLocalByEmail(parsed.data.email);
				if (res.error) {
					justLoggedIn = false;
					formError = res.error;
					return;
				}
				const target = nextPath && nextPath !== '/dashboard' ? `/welcome?next=${encodeURIComponent(nextPath)}` : '/welcome';
				await goto(target, { replace: true });
			} else {
				justLoggedIn = false;
				formError = 'Authentication service is not configured. Please contact your administrator.';
			}
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>Login — Logismos</title>
</svelte:head>

<div class="flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] px-4 py-10">
	<div class="w-full max-w-[390px] space-y-6">
		<!-- Minimal Brand Header -->
		<div class="flex flex-col items-center text-center">
			<Logo size={42} showText={false} />
			<h1 class="mt-3.5 text-xl font-semibold tracking-tight text-[var(--fg)]">Logismos</h1>
			<p class="mt-1 text-sm text-[var(--fg-subtle)]">Family & Personal Expense Monitor</p>
		</div>

		<!-- Clean Email/Password Login Card (Role auto-detected from account) -->
		<div class="card p-6 sm:p-7">
			<div class="mb-5 text-center">
				<h2 class="text-base font-semibold text-[var(--fg)]">Sign in</h2>
				<p class="mt-1 text-xs text-[var(--fg-subtle)]">
					Access permissions are detected automatically from your account.
				</p>
			</div>

			{#if formError}
				<div class="mb-4 flex items-start gap-2 rounded-xl border border-red-500/25 bg-[var(--danger-soft)] px-3 py-2.5 text-xs text-[var(--danger)]">
					<AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
					<span>{formError}</span>
				</div>
			{/if}

			<form onsubmit={handleLogin} class="space-y-4" novalidate>
				<div>
					<label for="login-email" class="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">Email</label>
					<input
						id="login-email"
						type="email"
						autocomplete="email"
						class="input-field"
						placeholder="name@example.com"
						bind:value={email}
						required
					/>
					{#if fieldErrors.email}
						<p class="mt-1 text-xs text-[var(--danger)]">{fieldErrors.email}</p>
					{/if}
				</div>

				<div>
					<label for="login-password" class="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">Password</label>
					<div class="relative">
						<input
							id="login-password"
							type={showPassword ? 'text' : 'password'}
							autocomplete="current-password"
							class="input-field pr-10"
							placeholder="••••••••"
							bind:value={password}
							required
						/>
						<button
							type="button"
							class="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[var(--fg-subtle)] hover:text-[var(--fg)]"
							aria-label={showPassword ? 'Hide password' : 'Show password'}
							onclick={() => (showPassword = !showPassword)}
						>
							{#if showPassword}
								<EyeOff class="h-4 w-4" />
							{:else}
								<Eye class="h-4 w-4" />
							{/if}
						</button>
					</div>
					{#if fieldErrors.password}
						<p class="mt-1 text-xs text-[var(--danger)]">{fieldErrors.password}</p>
					{/if}
				</div>

				<button type="submit" class="btn-primary w-full py-2.5" disabled={submitting}>
					{submitting ? 'Verifying…' : 'Login'}
					<ArrowRight class="h-4 w-4" />
				</button>
			</form>

			{#if dev && workspace.mode === 'local_vault'}
				{#await import('$lib/components/DevVaultHint.svelte') then { default: DevVaultHint }}
					<DevVaultHint />
				{/await}
			{/if}

			<p class="mt-5 flex items-center justify-center gap-1.5 text-center text-[11px] text-[var(--fg-subtle)]">
				<Lock class="h-3 w-3 shrink-0" />
				Invite-only — only your Admin can add new users.
			</p>
		</div>
	</div>
</div>
