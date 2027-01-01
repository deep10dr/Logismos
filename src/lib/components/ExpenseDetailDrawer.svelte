<script lang="ts">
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
	import CategoryIcon from './CategoryIcon.svelte';
	import { X, Pencil, Trash2, RotateCcw, Repeat, Lock, Users, CheckCircle2, Clock, TrendingUp, ExternalLink } from 'lucide-svelte';

	const expense = $derived(workspace.detailExpense);
	const categoryMeta = $derived(
		expense
			? workspace.categories.find(
					(c) => c.id === expense.category_id || c.name.toLowerCase() === expense.category_name.toLowerCase()
				)
			: null
	);
	const memberMeta = $derived(
		expense
			? workspace.familyMembers.find((m) => m.display_name.toLowerCase() === expense.contributor_name.toLowerCase())
			: null
	);
	const returnSummary = $derived(expense ? getExpenseReturnSummary(expense) : null);
</script>

{#if expense}
	<div class="fixed inset-0 z-40 flex justify-end bg-slate-950/45 backdrop-blur-[1px]" role="dialog" aria-modal="true" aria-label="Expense details">
		<button type="button" class="h-full flex-1 cursor-default" aria-label="Close detail drawer" onclick={() => (workspace.detailExpense = null)}></button>

		<div class="animate-fade-in flex h-full w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--surface-elevated)] shadow-[var(--shadow-pop)]">
			<div class="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
				<div class="flex items-center gap-3">
					<CategoryIcon icon={categoryMeta?.icon ?? 'tag'} color={categoryMeta?.color ?? '#0f766e'} />
					<div class="min-w-0">
						<h3 class="truncate text-sm font-semibold text-[var(--fg)]">{expense.title}</h3>
						<p class="text-xs text-[var(--fg-subtle)]">
							{expense.category_name}{expense.subcategory_name ? ` › ${expense.subcategory_name}` : ''}
						</p>
					</div>
				</div>
				<div class="flex items-center gap-1">
					<a
						href="/expenses/{expense.id}"
						class="rounded-lg p-1.5 text-[var(--fg-subtle)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)]"
						title="Open full expense page"
						aria-label="Open full expense page"
						onclick={() => (workspace.detailExpense = null)}
					>
						<ExternalLink class="h-4 w-4" />
					</a>
					<button type="button" aria-label="Close" class="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--bg-subtle)]" onclick={() => (workspace.detailExpense = null)}>
						<X class="h-4.5 w-4.5" />
					</button>
				</div>
			</div>

			<div class="flex-1 space-y-5 overflow-y-auto px-5 py-5">
				<div class="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-4">
					<div class="flex items-center justify-between">
						<span class="text-xs font-medium text-[var(--fg-subtle)]">Amount</span>
						{#if expense.is_recurring}
							<span class="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
								<Repeat class="h-3 w-3" />
								{expense.recurring_frequency ? FREQUENCY_LABELS[expense.recurring_frequency] : 'Recurring'}
							</span>
						{/if}
					</div>
					<p class="mt-1.5 text-3xl font-semibold tracking-tight text-[var(--fg)] tabular-nums">
						{formatCurrency(expense.amount, expense.currency)}
					</p>
				</div>

				{#if expense.is_recurring && !expense.deleted_at}
					{@const paid = workspace.isPaidThisPeriod(expense)}
					<div
						class="flex items-center justify-between gap-3 rounded-xl border p-3.5"
						style={paid
							? 'border-color: color-mix(in srgb, var(--success) 35%, transparent); background: var(--success-soft);'
							: 'border-color: color-mix(in srgb, var(--warning) 35%, transparent); background: var(--warning-soft);'}
					>
						<div class="min-w-0 text-xs">
							<p class="flex items-center gap-1.5 font-semibold" style={paid ? 'color: var(--success);' : 'color: var(--warning);'}>
								{#if paid}
									<CheckCircle2 class="h-4 w-4" />
									Paid for {workspace.currentPeriod}
								{:else}
									<Clock class="h-4 w-4" />
									Not marked paid yet ({workspace.currentPeriod})
								{/if}
							</p>
							{#if paid && expense.paid_by_name}
								<p class="mt-0.5 text-[11px] text-[var(--fg-muted)]">Updated by {expense.paid_by_name}</p>
							{/if}
						</div>
						{#if workspace.canEdit}
							<button
								type="button"
								class="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition hover:opacity-85"
								style={paid
									? 'background: var(--warning-soft); color: var(--warning); border: 1px solid color-mix(in srgb, var(--warning) 30%, transparent);'
									: 'background: var(--success-soft); color: var(--success); border: 1px solid color-mix(in srgb, var(--success) 30%, transparent);'}
								onclick={() => {
									void workspace.toggleRecurringPaid(expense.id, !paid);
									const updated = workspace.expenses.find((e) => e.id === expense.id);
									if (updated) workspace.detailExpense = updated;
								}}
							>
								{paid ? 'Mark Unpaid' : 'Mark Paid'}
							</button>
						{/if}
					</div>
				{/if}

				{#if returnSummary}
					<div class="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-4">
						<div class="mb-2 flex items-center justify-between gap-2">
							<span class="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
								<TrendingUp class="h-3.5 w-3.5" />
								{expense.compounding ? COMPOUNDING_LABELS[expense.compounding] : 'Investment Return'}
							</span>
							{#if !returnSummary.configured && workspace.canEdit}
								<button
									type="button"
									class="text-[11px] font-semibold text-[var(--info)] hover:underline"
									onclick={() => {
										const target = expense;
										workspace.detailExpense = null;
										workspace.openEditModal(target);
									}}
								>
									Set rate / terms →
								</button>
							{/if}
						</div>
						{#if returnSummary.configured}
							<div class="grid grid-cols-3 gap-2 text-xs">
								<div>
									<p class="text-[11px] text-[var(--fg-subtle)]">{returnSummary.isChit ? 'Total Pool' : 'Principal'}</p>
									<p class="mt-0.5 font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(returnSummary.totalContributed, expense.currency)}</p>
								</div>
								<div>
									<p class="text-[11px] text-[var(--fg-subtle)]">{returnSummary.isChit ? 'Est. Gain' : 'Est. Interest'}</p>
									<p class="mt-0.5 font-semibold tabular-nums" style="color: {returnSummary.interestOrGain >= 0 ? 'var(--success)' : 'var(--danger)'};">
										{returnSummary.interestOrGain >= 0 ? '+' : ''}{formatCurrency(returnSummary.interestOrGain, expense.currency)}
									</p>
								</div>
								<div>
									<p class="text-[11px] text-[var(--fg-subtle)]">Maturity</p>
									<p class="mt-0.5 font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(returnSummary.maturityTurnover, expense.currency)}</p>
								</div>
							</div>
							<p class="mt-2 text-[11px] text-[var(--fg-subtle)]">
								{#if expense.interest_rate !== null}Rate: {expense.interest_rate}% / yr{/if}
								{#if expense.tenure_months !== null} · Tenure: {expense.tenure_months} mo{/if}
								{#if returnSummary.effectiveYieldPct !== null} · Yield: {returnSummary.effectiveYieldPct}%{/if}
							</p>
						{:else}
							<p class="text-xs text-[var(--fg-subtle)]">Add your interest rate, tenure, or expected payout to calculate turnover.</p>
						{/if}
					</div>
				{/if}

				<!-- Contributor Highlight -->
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

				<dl class="grid grid-cols-2 gap-x-4 gap-y-3.5 text-sm">
					<div>
						<dt class="text-xs text-[var(--fg-subtle)]">Date</dt>
						<dd class="mt-0.5 font-medium text-[var(--fg)] tabular-nums">{formatDate(expense.expense_date)}</dd>
					</div>
					<div>
						<dt class="text-xs text-[var(--fg-subtle)]">Payment Method</dt>
						<dd class="mt-0.5 font-medium text-[var(--fg)]">{PAYMENT_METHOD_LABELS[expense.payment_method]}</dd>
					</div>
					<div>
						<dt class="text-xs text-[var(--fg-subtle)]">Paid To</dt>
						<dd class="mt-0.5 font-medium text-[var(--fg)]">{expense.merchant || '—'}</dd>
					</div>
					<div>
						<dt class="text-xs text-[var(--fg-subtle)]">Status</dt>
						<dd class="mt-0.5 font-medium capitalize text-[var(--fg)]">{expense.deleted_at ? 'In Trash' : expense.status}</dd>
					</div>
					<div class="col-span-2">
						<dt class="text-xs text-[var(--fg-subtle)]">Visibility Access</dt>
						<dd class="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--fg-muted)]">
							{#if expense.visibility === 'admin_only' || expense.visibility === 'personal'}
								<Lock class="h-3.5 w-3.5" />
							{:else}
								<Users class="h-3.5 w-3.5" />
							{/if}
							{VISIBILITY_LABELS[expense.visibility]}
						</dd>
					</div>
					{#if expense.is_recurring && expense.due_day}
						<div class="col-span-2">
							<dt class="text-xs text-[var(--fg-subtle)]">Scheduled Due Day</dt>
							<dd class="mt-0.5 font-medium text-[var(--fg)]">Every month on day {expense.due_day}</dd>
						</div>
					{/if}
				</dl>

				{#if expense.notes}
					<div>
						<p class="mb-1 text-xs text-[var(--fg-subtle)]">Notes</p>
						<p class="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--fg-muted)]">{expense.notes}</p>
					</div>
				{/if}

				<p class="text-[11px] text-[var(--fg-subtle)]">Last updated {formatDateTime(expense.updated_at)}</p>
			</div>

			{#if workspace.canEdit || workspace.canDelete}
				<div class="flex items-center gap-2 border-t border-[var(--border)] px-5 py-3.5">
					{#if expense.deleted_at && workspace.isAdmin}
						<button
							type="button"
							class="btn-primary flex-1"
							onclick={() => {
								void workspace.restoreExpense(expense.id);
								workspace.detailExpense = null;
							}}
						>
							<RotateCcw class="h-4 w-4" />
							Restore
						</button>
					{:else if !expense.deleted_at}
						<button
							type="button"
							class="btn-secondary flex-1"
							onclick={() => {
								const target = expense;
								workspace.detailExpense = null;
								workspace.openEditModal(target);
							}}
						>
							<Pencil class="h-4 w-4" />
							Edit
						</button>
						<button
							type="button"
							class="btn-danger"
							onclick={() => {
								void workspace.softDeleteExpense(expense.id);
								workspace.detailExpense = null;
							}}
						>
							<Trash2 class="h-4 w-4" />
							Delete
						</button>
					{/if}
				</div>
			{/if}
		</div>
	</div>
{/if}
