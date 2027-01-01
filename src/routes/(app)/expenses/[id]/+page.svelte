<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { workspace } from '$lib/stores/workspace.svelte';
	import {
		FREQUENCY_LABELS,
		PAYMENT_METHOD_LABELS,
		VISIBILITY_LABELS,
		formatCurrency,
		formatDate,
		formatDateTime,
		getInitials
	} from '$lib/utils/format';
	import { COMPOUNDING_LABELS, getExpenseReturnSummary } from '$lib/utils/returns';
	import CategoryIcon from '$lib/components/CategoryIcon.svelte';
	import {
		ArrowLeft,
		Pencil,
		Trash2,
		RotateCcw,
		Repeat,
		Lock,
		Users,
		CheckCircle2,
		Clock,
		TrendingUp,
		ExternalLink
	} from 'lucide-svelte';

	const expenseId = $derived(page.params.id);
	const expense = $derived(
		workspace.expenses.find((e) => e.id === expenseId) ?? null
	);
	const canViewExpense = $derived.by(() => {
		if (!expense) return false;
		if (expense.user_id === workspace.profile?.id) return true;
		if (expense.visibility === 'personal') return false;
		if (workspace.isAdmin) return true;
		if (workspace.isMember) return expense.visibility === 'family' || expense.visibility === 'guest_summary';
		return expense.visibility === 'guest_summary';
	});
	const categoryMeta = $derived(
		expense
			? workspace.categories.find(
					(c) => c.id === expense.category_id || c.name.toLowerCase() === expense.category_name.toLowerCase()
				)
			: null
	);
	const memberMeta = $derived(
		expense
			? workspace.familyMembers.find(
					(m) => m.display_name.toLowerCase() === expense.contributor_name.toLowerCase()
				)
			: null
	);
	const returnSummary = $derived(expense ? getExpenseReturnSummary(expense) : null);

	async function handleDelete() {
		if (!expense) return;
		await workspace.softDeleteExpense(expense.id);
		await goto('/expenses');
	}
</script>

<svelte:head>
	<title>{expense ? `${expense.title} — Logismos` : 'Expense — Logismos'}</title>
</svelte:head>

<div class="animate-fade-in mx-auto max-w-3xl space-y-5">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<a href="/expenses" class="btn-ghost text-xs">
			<ArrowLeft class="h-4 w-4" />
			Back to Expenses
		</a>
		{#if expense && canViewExpense}
			<a
				href="/expenses/{expense.id}"
				target="_blank"
				rel="noopener noreferrer"
				class="btn-ghost text-xs"
			>
				Open in new tab
				<ExternalLink class="h-3.5 w-3.5" />
			</a>
		{/if}
	</div>

	{#if !expense || !canViewExpense}
		<div class="card p-10 text-center">
			<p class="text-base font-semibold text-[var(--fg)]">Expense not found or restricted</p>
			<p class="mt-1 text-xs text-[var(--fg-subtle)]">
				This record may have been removed or belongs to a private scope.
			</p>
			<a href="/expenses" class="btn-primary mt-5">Return to Expenses</a>
		</div>
	{:else}
		<div class="card overflow-hidden">
			<!-- Header -->
			<div class="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] p-6">
				<div class="flex items-center gap-3.5">
					<CategoryIcon icon={categoryMeta?.icon ?? 'tag'} color={categoryMeta?.color ?? '#00b386'} />
					<div>
						<div class="flex flex-wrap items-center gap-2">
							<h1 class="text-xl font-semibold tracking-tight text-[var(--fg)]">{expense.title}</h1>
							{#if expense.is_recurring}
								<span class="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
									<Repeat class="h-3 w-3" />
									{expense.recurring_frequency ? FREQUENCY_LABELS[expense.recurring_frequency] : 'Recurring'}
								</span>
							{/if}
						</div>
						<p class="mt-0.5 text-sm text-[var(--fg-subtle)]">
							{expense.category_name}{expense.subcategory_name ? ` › ${expense.subcategory_name}` : ''}
						</p>
					</div>
				</div>

				<div class="text-left sm:text-right">
					<p class="text-xs text-[var(--fg-subtle)]">Amount</p>
					<p class="text-3xl font-semibold tracking-tight text-[var(--fg)] tabular-nums">
						{formatCurrency(expense.amount, expense.currency)}
					</p>
				</div>
			</div>

			<div class="space-y-5 p-6">
				{#if expense.is_recurring && !expense.deleted_at}
					{@const paid = workspace.isPaidThisPeriod(expense)}
					<div
						class="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
						style={paid
							? 'border-color: color-mix(in srgb, var(--success) 35%, transparent); background: var(--success-soft);'
							: 'border-color: color-mix(in srgb, var(--warning) 35%, transparent); background: var(--warning-soft);'}
					>
						<div class="text-xs">
							<p class="flex items-center gap-1.5 font-semibold" style={paid ? 'color: var(--success);' : 'color: var(--warning);'}>
								{#if paid}
									<CheckCircle2 class="h-4 w-4" />
									Paid for {workspace.currentPeriod}
								{:else}
									<Clock class="h-4 w-4" />
									Waiting for payment update ({workspace.currentPeriod})
								{/if}
							</p>
							{#if paid && expense.paid_by_name}
								<p class="mt-0.5 text-[11px] text-[var(--fg-muted)]">Confirmed by {expense.paid_by_name}</p>
							{/if}
						</div>
						{#if workspace.canEdit}
							<button
								type="button"
								class="rounded-lg px-3 py-1.5 text-xs font-semibold transition hover:opacity-85"
								style={paid
									? 'background: var(--warning-soft); color: var(--warning); border: 1px solid color-mix(in srgb, var(--warning) 30%, transparent);'
									: 'background: var(--success-soft); color: var(--success); border: 1px solid color-mix(in srgb, var(--success) 30%, transparent);'}
								onclick={() => void workspace.toggleRecurringPaid(expense.id, !paid)}
							>
								{paid ? 'Mark Unpaid' : 'Mark Paid'}
							</button>
						{/if}
					</div>
				{/if}

				{#if returnSummary}
					<div class="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-4">
						<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
							<span class="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
								<TrendingUp class="h-4 w-4" />
								{expense.compounding ? COMPOUNDING_LABELS[expense.compounding] : 'Investment Return'}
							</span>
							{#if workspace.canEdit}
								<button
									type="button"
									class="text-xs font-semibold text-[var(--info)] hover:underline"
									onclick={() => workspace.openEditModal(expense)}
								>
									{returnSummary.configured ? 'Edit return terms →' : 'Set rate / terms →'}
								</button>
							{/if}
						</div>
						{#if returnSummary.configured}
							<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
								<div class="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
									<p class="text-[11px] text-[var(--fg-subtle)]">{returnSummary.isChit ? 'Total Pool' : 'Principal'}</p>
									<p class="mt-0.5 text-base font-semibold text-[var(--fg)] tabular-nums">
										{formatCurrency(returnSummary.totalContributed, expense.currency)}
									</p>
								</div>
								<div class="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
									<p class="text-[11px] text-[var(--fg-subtle)]">{returnSummary.isChit ? 'Est. Dividend / Gain' : 'Est. Interest'}</p>
									<p class="mt-0.5 text-base font-semibold tabular-nums" style="color: {returnSummary.interestOrGain >= 0 ? 'var(--success)' : 'var(--danger)'};">
										{returnSummary.interestOrGain >= 0 ? '+' : ''}{formatCurrency(returnSummary.interestOrGain, expense.currency)}
									</p>
								</div>
								<div class="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
									<p class="text-[11px] text-[var(--fg-subtle)]">Maturity Turnover</p>
									<p class="mt-0.5 text-base font-semibold text-[var(--fg)] tabular-nums">
										{formatCurrency(returnSummary.maturityTurnover, expense.currency)}
									</p>
								</div>
							</div>
							<p class="mt-2.5 text-xs text-[var(--fg-subtle)]">
								{#if expense.interest_rate !== null}Rate: {expense.interest_rate}% / yr{/if}
								{#if expense.tenure_months !== null} · Tenure: {expense.tenure_months} months{/if}
								{#if returnSummary.effectiveYieldPct !== null} · Yield: {returnSummary.effectiveYieldPct}%{/if}
							</p>
						{:else}
							<p class="text-xs text-[var(--fg-subtle)]">
								Add your interest rate, tenure, or expected maturity payout to calculate returns.
							</p>
						{/if}
					</div>
				{/if}

				<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<div class="flex items-center gap-3 rounded-xl border border-[var(--border)] p-3.5">
						<span
							class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
							style="background-color: {memberMeta?.avatar_color ?? '#3f3f46'};"
						>
							{getInitials(expense.contributor_name)}
						</span>
						<div>
							<p class="text-[11px] text-[var(--fg-subtle)]">Contributor (Who Paid)</p>
							<p class="text-sm font-semibold text-[var(--fg)]">{expense.contributor_name}</p>
						</div>
					</div>

					<div class="flex items-center gap-3 rounded-xl border border-[var(--border)] p-3.5">
						<span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--fg-muted)]">
							{#if expense.visibility === 'admin_only' || expense.visibility === 'personal'}
								<Lock class="h-4 w-4" />
							{:else}
								<Users class="h-4 w-4" />
							{/if}
						</span>
						<div>
							<p class="text-[11px] text-[var(--fg-subtle)]">Visibility Scope</p>
							<p class="text-sm font-semibold text-[var(--fg)]">{VISIBILITY_LABELS[expense.visibility]}</p>
						</div>
					</div>
				</div>

				<dl class="grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)]/40 p-4 text-sm sm:grid-cols-4">
					<div>
						<dt class="text-xs text-[var(--fg-subtle)]">Date</dt>
						<dd class="mt-0.5 font-medium text-[var(--fg)] tabular-nums">{formatDate(expense.expense_date)}</dd>
					</div>
					<div>
						<dt class="text-xs text-[var(--fg-subtle)]">Payment Method</dt>
						<dd class="mt-0.5 font-medium text-[var(--fg)]">{PAYMENT_METHOD_LABELS[expense.payment_method]}</dd>
					</div>
					<div>
						<dt class="text-xs text-[var(--fg-subtle)]">Paid To / Merchant</dt>
						<dd class="mt-0.5 font-medium text-[var(--fg)]">{expense.merchant || '—'}</dd>
					</div>
					<div>
						<dt class="text-xs text-[var(--fg-subtle)]">Status</dt>
						<dd class="mt-0.5 font-medium capitalize text-[var(--fg)]">{expense.deleted_at ? 'In Trash' : expense.status}</dd>
					</div>
				</dl>

				{#if expense.notes}
					<div>
						<p class="mb-1.5 text-xs font-medium text-[var(--fg-subtle)]">Notes</p>
						<p class="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 text-sm text-[var(--fg-muted)]">{expense.notes}</p>
					</div>
				{/if}

				{#if expense.tags.length > 0}
					<div class="flex flex-wrap gap-1.5">
						{#each expense.tags as tag}
							<span class="rounded-full border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] text-[var(--fg-muted)]">#{tag}</span>
						{/each}
					</div>
				{/if}

				<p class="text-[11px] text-[var(--fg-subtle)]">
					Version {expense.version} · Last updated {formatDateTime(expense.updated_at)}
				</p>
			</div>

			{#if workspace.canEdit || workspace.canDelete}
				<div class="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--bg-subtle)]/40 px-6 py-4">
					{#if expense.deleted_at && workspace.isAdmin}
						<button type="button" class="btn-primary" onclick={() => void workspace.restoreExpense(expense.id)}>
							<RotateCcw class="h-4 w-4" />
							Restore
						</button>
					{:else if !expense.deleted_at}
						{#if workspace.canEdit}
							<button type="button" class="btn-secondary" onclick={() => workspace.openEditModal(expense)}>
								<Pencil class="h-4 w-4" />
								Edit
							</button>
						{/if}
						{#if workspace.canDelete}
							<button type="button" class="btn-danger" onclick={() => void handleDelete()}>
								<Trash2 class="h-4 w-4" />
								Delete
							</button>
						{/if}
					{/if}
				</div>
			{/if}
		</div>
	{/if}
</div>
