<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { getInitials, ROLE_META } from '$lib/utils/format';
	import Logo from './Logo.svelte';
	import {
		LayoutDashboard,
		Receipt,
		Target,
		BarChart3,
		Users,
		ShieldCheck,
		Settings,
		Plus,
		LogOut,
		Sun,
		Moon,
		Eye,
		ExternalLink,
		SlidersHorizontal,
		FileSpreadsheet,
		Lock
	} from 'lucide-svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	const navItems = $derived.by(() => {
		const items: Array<{
			href: string;
			label: string;
			icon: typeof LayoutDashboard;
			badge?: number;
			badgeWarn?: boolean;
		}> = [
			{ href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
			{ href: '/expenses', label: 'Expenses', icon: Receipt, badge: workspace.activeExpenses.length },
			{ href: '/budgets', label: 'Budgets', icon: Target },
			{ href: '/analytics', label: 'Analytics', icon: BarChart3 }
		];

		if (workspace.canViewFamily) {
			items.push({
				href: '/family',
				label: 'Family',
				icon: Users,
				badge: workspace.familyMembers.length
			});
		}

		if (workspace.canViewRecovery) {
			items.push({
				href: '/recovery',
				label: 'Recovery',
				icon: ShieldCheck,
				badge: workspace.deletedExpenses.length > 0 ? workspace.deletedExpenses.length : undefined,
				badgeWarn: workspace.deletedExpenses.length > 0
			});
		}

		if (workspace.canViewSettings) {
			items.push({ href: '/settings', label: 'Settings', icon: Settings });
		}

		return items;
	});

	function toggleTheme() {
		const isDark = document.documentElement.classList.contains('dark');
		workspace.setTheme(isDark ? 'light' : 'dark');
	}

	async function handleSignOut() {
		await workspace.signOut(true);
		await goto('/login');
	}

	function handleGlobalShortcut(event: KeyboardEvent) {
		if (!workspace.canAdd) return;
		const target = event.target as HTMLElement | null;
		const typing =
			target &&
			(target.tagName === 'INPUT' ||
				target.tagName === 'TEXTAREA' ||
				target.tagName === 'SELECT' ||
				target.isContentEditable);
		if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
		if (event.key.toLowerCase() === 'n') {
			event.preventDefault();
			workspace.openAddModal();
		}
	}
</script>

<svelte:window onkeydown={handleGlobalShortcut} />

<div class="flex min-h-screen bg-[var(--bg)]">
	<!-- Desktop Sidebar -->
	<aside class="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] lg:flex">
		<div class="flex h-16 items-center px-5">
			<a href="/dashboard" class="focus:outline-none">
				<Logo size={32} subtitle="Expense Monitor" />
			</a>
		</div>

		{#if !workspace.canAdd}
			<div class="px-3.5 pb-3">
				<div class="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--fg-muted)]">
					<Eye class="h-3.5 w-3.5" />
					Guest Read-Only View
				</div>
			</div>
		{/if}

		<nav class="flex-1 space-y-1 px-3 py-2" aria-label="Primary">
			{#each navItems as item (item.href)}
				{@const active = page.url.pathname === item.href || page.url.pathname.startsWith(`${item.href}/`)}
				{@const Icon = item.icon}
				<a
					href={item.href}
					class="flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition {active
						? 'bg-[var(--accent-soft)] text-[var(--accent)]'
						: 'text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]'}"
				>
					<span class="flex items-center gap-2.5">
						<Icon class="h-4 w-4 shrink-0" />
						{item.label}
					</span>
					{#if item.badge !== undefined}
						<span
							class="rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
							style={item.badgeWarn
								? 'background: var(--warning-soft); color: var(--warning);'
								: 'background: var(--bg-subtle); color: var(--fg-subtle);'}
						>
							{item.badge}
						</span>
					{/if}
				</a>
			{/each}
		</nav>

		{#if workspace.canViewCustomTools}
			<div class="mt-2 border-t border-[var(--border)] px-3 pt-3 pb-2">
				<p class="mb-1.5 px-3 text-[10px] font-semibold tracking-wide text-[var(--fg-subtle)] uppercase">
					Custom Views
				</p>
				<div class="space-y-1">
					<a
						href="/history"
						target="_blank"
						rel="noopener noreferrer"
						class="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium text-[var(--fg-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]"
					>
						<span class="flex items-center gap-2.5">
							<FileSpreadsheet class="h-3.5 w-3.5 shrink-0" />
							Custom History
						</span>
						<ExternalLink class="h-3 w-3 opacity-60" />
					</a>
					<a
						href="/analytics-studio"
						target="_blank"
						rel="noopener noreferrer"
						class="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium text-[var(--fg-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]"
					>
						<span class="flex items-center gap-2.5">
							<SlidersHorizontal class="h-3.5 w-3.5 shrink-0" />
							Custom Analytics
						</span>
						<ExternalLink class="h-3 w-3 opacity-60" />
					</a>
				</div>
			</div>
		{/if}

		<!-- User Footer (Clickable Profile Link) -->
		<div class="flex items-center justify-between gap-2 border-t border-[var(--border)] px-3 py-3">
			<a
				href="/profile"
				class="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1.5 transition {page.url.pathname === '/profile'
					? 'bg-[var(--accent-soft)]'
					: 'hover:bg-[var(--bg-subtle)]'}"
				title="Open my profile"
			>
				<div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-xs font-bold text-[var(--accent-ink)]">
					{getInitials(workspace.profile?.display_name ?? 'User')}
				</div>
				<div class="min-w-0 leading-tight">
					<p class="truncate text-xs font-semibold text-[var(--fg)]">
						{workspace.profile?.display_name ?? 'Member'}
					</p>
					<p class="truncate text-[11px] font-medium text-[var(--accent)]">
						{ROLE_META[workspace.role].label}
					</p>
				</div>
			</a>
			<button
				type="button"
				title="Sign out"
				aria-label="Sign out"
				class="rounded-lg p-1.5 text-[var(--fg-subtle)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
				onclick={handleSignOut}
			>
				<LogOut class="h-4 w-4" />
			</button>
		</div>
	</aside>

	<!-- Main Content Column -->
	<div class="flex min-w-0 flex-1 flex-col">
		<!-- Clean Top Header -->
		<header class="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)]/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
			<div class="flex items-center gap-3 lg:hidden">
				<a href="/dashboard">
					<Logo size={28} />
				</a>
			</div>

			<div class="hidden items-center gap-2.5 lg:flex">
				<span
					class="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium"
					style={workspace.isAdmin
						? 'background: var(--info-soft); color: var(--info); border: 1px solid color-mix(in srgb, var(--info) 25%, transparent);'
						: workspace.isMember
							? 'background: var(--success-soft); color: var(--success); border: 1px solid color-mix(in srgb, var(--success) 25%, transparent);'
							: 'background: var(--warning-soft); color: var(--warning); border: 1px solid color-mix(in srgb, var(--warning) 25%, transparent);'}
				>
					{ROLE_META[workspace.role].label} Access
				</span>
			</div>

			<div class="flex items-center gap-2">
				{#if workspace.canUsePersonal}
					<div
						class="inline-flex items-center rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-0.5 text-xs font-semibold"
						role="group"
						aria-label="Workspace scope"
					>
						<button
							type="button"
							class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition {workspace.effectiveScope === 'family'
								? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
								: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
							onclick={() => workspace.setScope('family')}
						>
							<Users class="h-3.5 w-3.5" />
							<span class="hidden sm:inline">Family</span>
						</button>
						<button
							type="button"
							class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition {workspace.effectiveScope === 'personal'
								? 'bg-[var(--accent-soft)] text-[var(--accent)] shadow-xs'
								: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
							title="Private personal expenses & salary (visible only to you)"
							onclick={() => workspace.setScope('personal')}
						>
							<Lock class="h-3.5 w-3.5" />
							<span class="hidden sm:inline">Personal</span>
						</button>
					</div>
				{/if}

				<button
					type="button"
					class="btn-ghost p-2"
					aria-label="Toggle dark mode"
					title="Toggle color theme"
					onclick={toggleTheme}
				>
					<Sun class="hidden h-4 w-4 dark:block" />
					<Moon class="block h-4 w-4 dark:hidden" />
				</button>

				{#if workspace.canAdd}
					<button
						type="button"
						class="btn-primary"
						onclick={() => workspace.openAddModal()}
					>
						<Plus class="h-4 w-4" />
						<span>Add expense</span>
						<kbd class="hidden rounded bg-black/15 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold sm:inline">N</kbd>
					</button>
				{/if}

				<a
					href="/profile"
					title="My profile ({workspace.profile?.display_name ?? 'Member'})"
					aria-label="Open profile page"
					class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[11px] font-bold text-[var(--accent-ink)] transition hover:opacity-90 {page.url.pathname === '/profile'
						? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--surface)]'
						: ''}"
				>
					{getInitials(workspace.profile?.display_name ?? 'User')}
				</a>
			</div>
		</header>

		<main class="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-24 sm:px-6 lg:px-8 lg:pb-12">
			{@render children()}
		</main>
	</div>

	<!-- Mobile Bottom Navigation -->
	<nav
		class="fixed right-0 bottom-0 left-0 z-30 flex items-center justify-around border-t border-[var(--border)] bg-[var(--surface)]/95 px-2 py-2 backdrop-blur-md lg:hidden"
		aria-label="Mobile navigation"
	>
		{#each navItems.slice(0, 5) as item (item.href)}
			{@const active = page.url.pathname === item.href}
			{@const Icon = item.icon}
			<a
				href={item.href}
				class="flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-medium transition {active
					? 'text-[var(--accent)]'
					: 'text-[var(--fg-subtle)]'}"
			>
				<Icon class="h-4.5 w-4.5" />
				<span>{item.label}</span>
			</a>
		{/each}
	</nav>
</div>
