<script lang="ts">
	import { goto } from '$app/navigation';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { THEME_PREFERENCES } from '$lib/validation';
	import {
		PAYMENT_METHOD_LABELS,
		ROLE_META,
		formatCurrency,
		formatDate,
		getInitials
	} from '$lib/utils/format';
	import type { ThemePreference } from '$lib/types';
	import {
		Save,
		LogOut,
		CheckCircle2,
		XCircle,
		Shield,
		Users,
		User,
		Repeat,
		Clock,
		Wallet,
		Receipt
	} from 'lucide-svelte';

	let displayName = $state('');
	let theme = $state<ThemePreference>('dark');
	let saving = $state(false);

	$effect(() => {
		if (workspace.profile) {
			displayName = workspace.profile.display_name;
			theme = workspace.theme;
		}
	});

	const myNameLower = $derived((workspace.profile?.display_name ?? '').trim().toLowerCase());
	const myMemberRecord = $derived(
		workspace.familyMembers.find(
			(m) =>
				m.display_name.toLowerCase() === myNameLower ||
				(m.email && m.email.toLowerCase() === (workspace.profile?.email ?? '').toLowerCase())
		)
	);

	const myExpenses = $derived(
		workspace.activeExpenses
			.filter((e) => e.contributor_name.toLowerCase() === myNameLower)
			.sort((a, b) => b.expense_date.localeCompare(a.expense_date))
	);

	const myTotalContributed = $derived(myExpenses.reduce((sum, e) => sum + e.amount, 0));
	const myRecurring = $derived(myExpenses.filter((e) => e.is_recurring));
	const myUnpaidRecurring = $derived(myRecurring.filter((e) => !workspace.isPaidThisPeriod(e)));

	const permissions = $derived([
		{ label: 'View shared expenses & graphs', allowed: true },
		{ label: 'Open Custom History & Custom Analytics', allowed: workspace.canViewCustomTools },
		{ label: 'Add & edit household expenses', allowed: workspace.canAdd },
		{ label: 'Mark regular bills Paid / Unpaid', allowed: workspace.canEdit },
		{ label: 'View family roster & contributions', allowed: workspace.canViewFamily },
		{ label: 'Add, edit & remove family members', allowed: workspace.canManageFamily },
		{ label: 'Manage private (Admin-only) expenses', allowed: workspace.isAdmin },
		{ label: 'Edit categories, budgets & currency', allowed: workspace.canManageCategories },
		{ label: 'Access Trash recovery, audit log & backups', allowed: workspace.canViewRecovery }
	]);

	async function handleSave(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		try {
			await workspace.updateOwnProfile(displayName, theme);
		} finally {
			saving = false;
		}
	}

	async function handleSignOut() {
		await workspace.signOut(true);
		await goto('/login');
	}
</script>

<svelte:head>
	<title>My Profile — Logismos</title>
</svelte:head>

<div class="animate-fade-in space-y-6">
	<!-- Profile Hero Card -->
	<div class="card flex flex-col justify-between gap-5 p-6 sm:flex-row sm:items-center">
		<div class="flex items-center gap-4">
			<div
				class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-xl font-bold text-white"
				style="background-color: {myMemberRecord?.avatar_color ?? '#00b386'};"
			>
				{getInitials(workspace.profile?.display_name ?? 'User')}
			</div>
			<div class="min-w-0">
				<div class="flex flex-wrap items-center gap-2.5">
					<h1 class="truncate text-xl font-semibold tracking-tight text-[var(--fg)]">
						{workspace.profile?.display_name ?? 'Member'}
					</h1>
					<span
						class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
						style={workspace.isAdmin
							? 'background: var(--info-soft); color: var(--info);'
							: workspace.isMember
								? 'background: var(--success-soft); color: var(--success);'
								: 'background: var(--warning-soft); color: var(--warning);'}
					>
						{#if workspace.isAdmin}
							<Shield class="h-3 w-3" />
						{:else if workspace.isMember}
							<Users class="h-3 w-3" />
						{:else}
							<User class="h-3 w-3" />
						{/if}
						{ROLE_META[workspace.role].label}
					</span>
				</div>
				<p class="mt-0.5 truncate text-sm text-[var(--fg-muted)]">
					{workspace.profile?.email ?? ''}
					{#if myMemberRecord?.relation}
						<span class="text-[var(--fg-subtle)]"> · {myMemberRecord.relation}</span>
					{/if}
				</p>
				<p class="mt-1 text-xs text-[var(--fg-subtle)]">
					{ROLE_META[workspace.role].description}
					{#if workspace.profile?.created_at}
						· Member since {formatDate(workspace.profile.created_at.slice(0, 10))}
					{/if}
				</p>
			</div>
		</div>

		<button type="button" class="btn-danger shrink-0 self-start sm:self-center" onclick={handleSignOut}>
			<LogOut class="h-4 w-4" />
			Sign out
		</button>
	</div>

	<!-- Personal Stats Row -->
	<div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
		<div class="card p-5">
			<div class="flex items-center justify-between text-xs font-medium text-[var(--fg-subtle)]">
				<span>My Total Contributions</span>
				<Wallet class="h-4 w-4 text-[var(--accent)]" />
			</div>
			<p class="mt-2.5 text-2xl font-semibold tracking-tight text-[var(--fg)] tabular-nums">
				{formatCurrency(myTotalContributed, workspace.currency)}
			</p>
			<p class="mt-1 text-xs text-[var(--fg-subtle)]">Across visible expenses</p>
		</div>

		<div class="card p-5">
			<div class="flex items-center justify-between text-xs font-medium text-[var(--fg-subtle)]">
				<span>Expenses Paid by Me</span>
				<Receipt class="h-4 w-4 text-[var(--info)]" />
			</div>
			<p class="mt-2.5 text-2xl font-semibold tracking-tight text-[var(--fg)] tabular-nums">
				{myExpenses.length}
			</p>
			<p class="mt-1 text-xs text-[var(--fg-subtle)]">
				{myRecurring.length} regular recurring bill{myRecurring.length === 1 ? '' : 's'}
			</p>
		</div>

		<div class="card p-5">
			<div class="flex items-center justify-between text-xs font-medium text-[var(--fg-subtle)]">
				<span>Pending Regular Bills</span>
				<Clock class="h-4 w-4 text-[var(--warning)]" />
			</div>
			<p class="mt-2.5 text-2xl font-semibold tracking-tight text-[var(--fg)] tabular-nums">
				{myUnpaidRecurring.length}
			</p>
			<p class="mt-1 text-xs text-[var(--fg-subtle)]">
				{myUnpaidRecurring.length === 0 ? 'All caught up for ' + workspace.currentPeriod : 'Awaiting Paid confirmation'}
			</p>
		</div>
	</div>

	<div class="grid grid-cols-1 gap-5 lg:grid-cols-12">
		<!-- Edit Personal Profile -->
		<form onsubmit={handleSave} class="card space-y-4 p-6 lg:col-span-6">
			<div class="border-b border-[var(--border)] pb-3">
				<h2 class="text-sm font-semibold text-[var(--fg)]">Personal Preferences</h2>
				<p class="text-xs text-[var(--fg-subtle)]">Update your display name and appearance.</p>
			</div>

			<div>
				<label for="p-name" class="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">Display name</label>
				<input
					id="p-name"
					type="text"
					class="input-field"
					bind:value={displayName}
					minlength="2"
					maxlength="80"
					required
				/>
			</div>

			<div>
				<label for="p-email" class="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">Email address</label>
				<input
					id="p-email"
					type="email"
					class="input-field opacity-70"
					value={workspace.profile?.email ?? ''}
					disabled
				/>
			</div>

			<div>
				<p class="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">Theme</p>
				<div class="grid grid-cols-3 gap-2">
					{#each THEME_PREFERENCES as pref}
						<button
							type="button"
							class="rounded-lg border px-3 py-2 text-xs font-medium capitalize transition {theme === pref
								? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
								: 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)]'}"
							onclick={() => {
								theme = pref;
								workspace.setTheme(pref);
							}}
						>
							{pref}
						</button>
					{/each}
				</div>
			</div>

			<div class="flex items-center justify-end border-t border-[var(--border)] pt-4">
				<button type="submit" class="btn-primary" disabled={saving}>
					<Save class="h-4 w-4" />
					{saving ? 'Saving…' : 'Save profile'}
				</button>
			</div>
		</form>

		<!-- Role Permissions Checklist -->
		<div class="card space-y-4 p-6 lg:col-span-6">
			<div class="border-b border-[var(--border)] pb-3">
				<h2 class="text-sm font-semibold text-[var(--fg)]">My Access Permissions</h2>
				<p class="text-xs text-[var(--fg-subtle)]">
					Authorized actions for <strong>{ROLE_META[workspace.role].label}</strong>
				</p>
			</div>

			<ul class="space-y-2.5 text-xs">
				{#each permissions as perm (perm.label)}
					<li class="flex items-center gap-2.5">
						{#if perm.allowed}
							<CheckCircle2 class="h-4 w-4 shrink-0" style="color: var(--success);" />
							<span class="font-medium text-[var(--fg)]">{perm.label}</span>
						{:else}
							<XCircle class="h-4 w-4 shrink-0 text-[var(--fg-subtle)]/60" />
							<span class="text-[var(--fg-subtle)]">{perm.label}</span>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	</div>

	<!-- My Recent Contributions -->
	<div class="card overflow-hidden">
		<div class="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
			<h2 class="text-sm font-semibold text-[var(--fg)]">Expenses Paid by Me</h2>
			<div class="flex items-center gap-3 text-xs font-medium">
				{#if workspace.canViewCustomTools}
					<a href="/history" target="_blank" rel="noopener noreferrer" class="text-[var(--fg-muted)] hover:text-[var(--accent)] hover:underline">Custom history ↗</a>
					<a href="/analytics-studio" target="_blank" rel="noopener noreferrer" class="text-[var(--fg-muted)] hover:text-[var(--accent)] hover:underline">Custom analytics ↗</a>
				{/if}
				<a href="/expenses" class="text-[var(--info)] hover:underline">View all →</a>
			</div>
		</div>

		{#if myExpenses.length === 0}
			<p class="px-6 py-10 text-center text-sm text-[var(--fg-subtle)]">
				No expenses recorded under "{workspace.profile?.display_name}" yet.
			</p>
		{:else}
			<div class="overflow-x-auto">
				<table class="w-full text-left text-sm">
					<thead class="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-semibold tracking-wide text-[var(--fg-subtle)] uppercase">
						<tr>
							<th class="px-5 py-3">Expense</th>
							<th class="hidden px-4 py-3 sm:table-cell">Category</th>
							<th class="hidden px-4 py-3 md:table-cell">Paid Via</th>
							<th class="px-4 py-3">Updates</th>
							<th class="hidden px-4 py-3 sm:table-cell">Date</th>
							<th class="px-5 py-3 text-right">Amount</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-[var(--border)]">
						{#each myExpenses.slice(0, 8) as exp (exp.id)}
							<tr class="transition hover:bg-[var(--surface-hover)]">
								<td class="px-5 py-3">
									<button
										type="button"
										class="inline-flex items-center gap-1.5 text-left font-medium text-[var(--fg)] hover:text-[var(--accent)]"
										onclick={() => (workspace.detailExpense = exp)}
									>
										<span>{exp.title}</span>
										{#if exp.is_recurring}
											<Repeat class="h-3 w-3 text-[var(--accent)]" />
										{/if}
									</button>
								</td>
								<td class="hidden px-4 py-3 text-xs text-[var(--fg-muted)] sm:table-cell">{exp.category_name}</td>
								<td class="hidden px-4 py-3 text-xs text-[var(--fg-muted)] md:table-cell">{PAYMENT_METHOD_LABELS[exp.payment_method]}</td>
								<td class="px-4 py-3">
									{#if exp.is_recurring}
										{@const paid = workspace.isPaidThisPeriod(exp)}
										{#if workspace.canEdit}
											<button
												type="button"
												class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition"
												style={paid
													? 'background: var(--success-soft); color: var(--success);'
													: 'background: var(--warning-soft); color: var(--warning);'}
												onclick={() => void workspace.toggleRecurringPaid(exp.id, !paid)}
											>
												{paid ? 'Paid' : 'Paid?'}
											</button>
										{:else}
											<span
												class="inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold"
												style={paid
													? 'background: var(--success-soft); color: var(--success);'
													: 'background: var(--warning-soft); color: var(--warning);'}
											>
												{paid ? 'Paid' : 'Pending'}
											</span>
										{/if}
									{:else}
										<span class="text-xs text-[var(--fg-subtle)]">—</span>
									{/if}
								</td>
								<td class="hidden px-4 py-3 text-xs text-[var(--fg-muted)] tabular-nums sm:table-cell">{formatDate(exp.expense_date)}</td>
								<td class="px-5 py-3 text-right font-semibold text-[var(--fg)] tabular-nums">
									{formatCurrency(exp.amount, exp.currency)}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</div>
