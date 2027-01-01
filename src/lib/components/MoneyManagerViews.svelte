<script lang="ts">
	import { workspace } from '$lib/stores/workspace.svelte';
	import type { Expense } from '$lib/types';
	import {
		PAYMENT_METHOD_LABELS,
		formatCurrency,
		formatDate,
		formatFullMonthLabel,
		formatShortCurrency,
		formatShortDayParts,
		getInitials,
		monthKeyFromDate,
		todayIsoDate
	} from '$lib/utils/format';
	import {
		buildCalendarMonthGrid,
		buildMonthlyRollup,
		groupExpensesByDay,
		groupExpensesByWeek
	} from '$lib/utils/ledger';
	import { getExpenseReturnSummary } from '$lib/utils/returns';
	import CategoryIcon from './CategoryIcon.svelte';
	import {
		CheckCircle2,
		ChevronDown,
		ChevronRight,
		Clock,
		Eye,
		Lock,
		Pencil,
		Repeat,
		StickyNote,
		Trash2,
		TrendingUp,
		X
	} from 'lucide-svelte';

	interface Props {
		view: 'daily' | 'calendar' | 'weekly' | 'monthly';
		monthKey: string;
		selectedYear: number;
		expenses: Expense[];
		onSelectMonth: (ym: string) => void;
		onOpenDailyForMonth: (ym: string) => void;
	}

	let { view, monthKey, selectedYear, expenses, onSelectMonth, onOpenDailyForMonth }: Props = $props();

	let selectedDate = $state<string>(todayIsoDate());
	let expandedWeeks = $state<Record<number, boolean>>({});
	let memoDraft = $state('');
	let memoSaving = $state(false);
	let lastLoadedMemoKey = $state('');

	// Keep selectedDate inside the active month when stepping months
	$effect(() => {
		if (monthKeyFromDate(selectedDate) !== monthKey) {
			const today = todayIsoDate();
			selectedDate = monthKeyFromDate(today) === monthKey ? today : `${monthKey}-01`;
		}
	});

	const monthExpenses = $derived(
		expenses.filter((e) => !e.deleted_at && monthKeyFromDate(e.expense_date) === monthKey)
	);
	const monthMemos = $derived(
		workspace.scopedDayMemos.filter((m) => monthKeyFromDate(m.memo_date) === monthKey)
	);

	const dayGroups = $derived(groupExpensesByDay(monthExpenses, monthMemos));
	const calendarCells = $derived(buildCalendarMonthGrid(monthKey, monthExpenses, monthMemos));
	const weekGroups = $derived(groupExpensesByWeek(monthKey, expenses));
	const maxWeekTotal = $derived(Math.max(...weekGroups.map((w) => w.total), 1));

	const fallbackFamilyBudget = $derived.by(() => {
		const catSum = workspace.categories.reduce((s, c) => s + (c.monthly_limit ?? 0), 0);
		return workspace.profile?.monthly_budget && workspace.profile.monthly_budget > 0
			? workspace.profile.monthly_budget
			: catSum;
	});

	const monthlyRollup = $derived(
		buildMonthlyRollup(
			selectedYear,
			expenses,
			workspace.monthlyIncomes,
			workspace.scopedBudgetTargets,
			fallbackFamilyBudget,
			workspace.effectiveScope
		)
	);
	const maxMonthOutflow = $derived(Math.max(...monthlyRollup.map((r) => r.totalOutflow), 1));

	const selectedDayExpenses = $derived(
		monthExpenses
			.filter((e) => e.expense_date === selectedDate)
			.sort((a, b) => b.created_at.localeCompare(a.created_at))
	);
	const selectedDayMemos = $derived(
		workspace.scopedDayMemos.filter((m) => m.memo_date === selectedDate)
	);
	const mySelectedDayMemo = $derived(
		selectedDayMemos.find((m) => m.user_id === workspace.profile?.id) ?? null
	);
	const selectedDayTotals = $derived.by(() => {
		let expTotal = 0;
		let invTotal = 0;
		for (const item of selectedDayExpenses) {
			if (item.entry_type === 'investment') invTotal += item.amount;
			else expTotal += item.amount;
		}
		return { expTotal, invTotal, total: expTotal + invTotal };
	});

	$effect(() => {
		const key = `${selectedDate}|${workspace.effectiveScope}|${mySelectedDayMemo?.id ?? 'none'}|${mySelectedDayMemo?.updated_at ?? ''}`;
		if (key !== lastLoadedMemoKey) {
			lastLoadedMemoKey = key;
			memoDraft = mySelectedDayMemo?.note ?? '';
		}
	});

	function getCategoryMeta(name: string) {
		return workspace.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
	}

	function getMemberColor(name: string) {
		return (
			workspace.familyMembers.find((m) => m.display_name.toLowerCase() === name.toLowerCase())
				?.avatar_color ?? '#5367ff'
		);
	}

	function getMemberName(userId: string): string {
		if (userId === workspace.profile?.id) return 'You';
		return workspace.familyMembers.find((m) => m.owner_user_id === userId)?.display_name ?? 'Member';
	}

	async function handleSaveMemo(event: SubmitEvent) {
		event.preventDefault();
		const trimmed = memoDraft.trim();
		if (!trimmed) {
			if (mySelectedDayMemo) await workspace.deleteDayMemo(mySelectedDayMemo.id);
			return;
		}
		memoSaving = true;
		try {
			await workspace.saveDayMemo({
				memo_date: selectedDate,
				visibility: workspace.effectiveScope,
				note: trimmed
			});
		} finally {
			memoSaving = false;
		}
	}

	function toggleWeek(weekNumber: number) {
		expandedWeeks = { ...expandedWeeks, [weekNumber]: !expandedWeeks[weekNumber] };
	}

	const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
</script>

{#snippet expenseRow(exp: Expense)}
	{@const cat = getCategoryMeta(exp.category_name)}
	{@const ret = exp.entry_type === 'investment' ? getExpenseReturnSummary(exp) : null}
	<div class="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[var(--surface-hover)] sm:px-5">
		<div class="flex min-w-0 flex-1 items-center gap-3">
			<CategoryIcon icon={cat?.icon ?? 'tag'} color={cat?.color ?? '#00b386'} size="sm" />
			<div class="min-w-0 flex-1">
				<div class="flex items-center gap-1.5">
					<a
						href="/expenses/{exp.id}"
						class="truncate text-sm font-medium text-[var(--fg)] hover:text-[var(--accent)]"
					>
						{exp.title}
					</a>
					{#if exp.is_recurring}
						<span
							class="inline-flex shrink-0 items-center rounded bg-[var(--accent-soft)] px-1 py-0.5 text-[10px] font-semibold text-[var(--accent)]"
							title="Regular recurring bill"
						>
							<Repeat class="h-2.5 w-2.5" />
						</span>
					{/if}
					{#if exp.entry_type === 'investment'}
						<span
							class="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold"
							style="background: var(--info-soft); color: var(--info);"
						>
							<TrendingUp class="h-2.5 w-2.5" />
							Inv
						</span>
					{/if}
					{#if exp.visibility === 'admin_only' || exp.visibility === 'personal'}
						<Lock class="h-3 w-3 shrink-0 text-[var(--fg-subtle)]" />
					{/if}
				</div>
				<p class="mt-0.5 truncate text-xs text-[var(--fg-subtle)]">
					{exp.category_name}{#if exp.subcategory_name} › {exp.subcategory_name}{/if}
					· {PAYMENT_METHOD_LABELS[exp.payment_method]}
					· <span class="font-medium text-[var(--fg-muted)]">{exp.contributor_name}</span>
					{#if ret?.configured}
						· <span style="color: var(--success);">+{formatCurrency(ret.interestOrGain, exp.currency)}</span>
					{/if}
				</p>
			</div>
		</div>

		<div class="flex shrink-0 items-center gap-2 sm:gap-3">
			{#if exp.is_recurring}
				{@const paid = workspace.isPaidThisPeriod(exp)}
				{#if workspace.canEdit}
					<button
						type="button"
						class="hidden items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition sm:inline-flex"
						style={paid
							? 'background: var(--success-soft); color: var(--success);'
							: 'background: var(--warning-soft); color: var(--warning);'}
						onclick={() => void workspace.toggleRecurringPaid(exp.id, !paid)}
					>
						{#if paid}
							<CheckCircle2 class="h-3 w-3" />
							Paid
						{:else}
							<Clock class="h-3 w-3" />
							Paid?
						{/if}
					</button>
				{/if}
			{/if}

			<span
				class="text-right text-sm font-semibold tabular-nums"
				style={exp.entry_type === 'investment' ? 'color: var(--info);' : 'color: var(--fg);'}
			>
				{formatCurrency(exp.amount, exp.currency)}
			</span>

			<div class="hidden items-center gap-0.5 md:flex">
				<button
					type="button"
					aria-label="View {exp.title}"
					class="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]"
					onclick={() => (workspace.detailExpense = exp)}
				>
					<Eye class="h-3.5 w-3.5" />
				</button>
				{#if workspace.canEdit}
					<button
						type="button"
						aria-label="Edit {exp.title}"
						class="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--info-soft)] hover:text-[var(--info)]"
						onclick={() => workspace.openEditModal(exp)}
					>
						<Pencil class="h-3.5 w-3.5" />
					</button>
				{/if}
				{#if workspace.canDelete}
					<button
						type="button"
						aria-label="Delete {exp.title}"
						class="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
						onclick={() => void workspace.softDeleteExpense(exp.id)}
					>
						<Trash2 class="h-3.5 w-3.5" />
					</button>
				{/if}
			</div>
		</div>
	</div>
{/snippet}

{#if view === 'daily'}
	<!-- Money Manager Daily Grouped View -->
	{#if dayGroups.length === 0}
		<div class="card flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
			<p class="text-sm font-semibold text-[var(--fg)]">No transactions in {formatFullMonthLabel(monthKey)}</p>
			<p class="text-xs text-[var(--fg-muted)]">
				Use the month arrows above to browse other months, or switch to Calendar to add a daily memo.
			</p>
		</div>
	{:else}
		<div class="space-y-3">
			{#each dayGroups as group (group.date)}
				{@const parts = formatShortDayParts(group.date)}
				<div class="card overflow-hidden">
					<div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-2.5 sm:px-5">
						<div class="flex items-center gap-2.5">
							<span class="text-lg font-bold tracking-tight text-[var(--fg)] tabular-nums">{parts.dayNum}</span>
							<span class="rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--fg-muted)] uppercase">
								{parts.weekday}
							</span>
							<span class="text-xs text-[var(--fg-subtle)]">{parts.monthYear}</span>
							{#if group.memos.length > 0}
								<span
									class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
									style="background: var(--warning-soft); color: var(--warning);"
									title={group.memos.map((m) => m.note).join(' · ')}
								>
									<StickyNote class="h-2.5 w-2.5" />
									{group.memos.length} memo{group.memos.length === 1 ? '' : 's'}
								</span>
							{/if}
						</div>
						<div class="flex items-center gap-3 text-xs font-semibold tabular-nums">
							{#if group.investmentTotal > 0}
								<span style="color: var(--info);">Inv {formatCurrency(group.investmentTotal, workspace.currency)}</span>
							{/if}
							{#if group.expenseTotal > 0}
								<span style="color: var(--danger);">{formatCurrency(group.expenseTotal, workspace.currency)}</span>
							{/if}
							{#if group.count === 0}
								<span class="text-[var(--fg-subtle)]">Memo only</span>
							{/if}
						</div>
					</div>

					{#if group.memos.length > 0}
						<div class="space-y-1 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2 sm:px-5">
							{#each group.memos as memo (memo.id)}
								<p class="flex items-start gap-2 text-xs text-[var(--fg-muted)]">
									<StickyNote class="mt-0.5 h-3 w-3 shrink-0 text-[var(--warning)]" />
									<span>{memo.note}</span>
								</p>
							{/each}
						</div>
					{/if}

					{#if group.items.length > 0}
						<div class="divide-y divide-[var(--border)]">
							{#each group.items as exp (exp.id)}
								{@render expenseRow(exp)}
							{/each}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
{:else if view === 'calendar'}
	<!-- Money Manager Calendar Month Grid + Selected Day & Memo Panel -->
	<div class="grid grid-cols-1 gap-4 xl:grid-cols-12">
		<div class="card overflow-hidden xl:col-span-8">
			<div class="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--bg-subtle)] text-center text-[11px] font-semibold uppercase">
				{#each WEEKDAYS as day, idx}
					<div
						class="py-2 {idx === 0 ? 'text-[var(--danger)]' : idx === 6 ? 'text-[var(--info)]' : 'text-[var(--fg-subtle)]'}"
					>
						{day}
					</div>
				{/each}
			</div>

			<div class="grid grid-cols-7 divide-x divide-y divide-[var(--border)] border-t border-[var(--border)]">
				{#each calendarCells as cell (cell.date)}
					{@const isSelected = cell.date === selectedDate}
					<button
						type="button"
						class="flex min-h-[76px] flex-col items-stretch justify-between p-1.5 text-left transition sm:min-h-[90px] sm:p-2 {isSelected
							? 'bg-[var(--accent-soft)] ring-2 ring-[var(--accent)] ring-inset'
							: cell.inCurrentMonth
								? 'bg-[var(--surface)] hover:bg-[var(--surface-hover)]'
								: 'bg-[var(--bg-subtle)]/50 opacity-50 hover:opacity-80'}"
						onclick={() => {
							selectedDate = cell.date;
							if (!cell.inCurrentMonth) onSelectMonth(monthKeyFromDate(cell.date));
						}}
					>
						<div class="flex items-center justify-between gap-1">
							<span
								class="inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold tabular-nums {cell.isToday
									? 'bg-[var(--accent)] text-[var(--accent-ink)]'
									: 'text-[var(--fg-muted)]'}"
							>
								{cell.dayNum}
							</span>
							<div class="flex items-center gap-0.5">
								{#if cell.hasRecurring}
									<span class="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" title="Contains recurring bill"></span>
								{/if}
								{#if cell.memos.length > 0}
									<span class="h-1.5 w-1.5 rounded-full bg-[var(--warning)]" title="Has daily memo"></span>
								{/if}
							</div>
						</div>

						<div class="mt-1 space-y-0.5 text-[10px] leading-tight font-semibold tabular-nums sm:text-[11px]">
							{#if cell.investmentTotal > 0}
								<p class="truncate" style="color: var(--info);">
									{formatShortCurrency(cell.investmentTotal, workspace.currency)}
								</p>
							{/if}
							{#if cell.expenseTotal > 0}
								<p class="truncate" style="color: var(--danger);">
									{formatShortCurrency(cell.expenseTotal, workspace.currency)}
								</p>
							{/if}
						</div>
					</button>
				{/each}
			</div>

			<div class="flex flex-wrap items-center gap-4 border-t border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-2 text-[11px] text-[var(--fg-subtle)]">
				<span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-[var(--danger)]"></span> Expenses</span>
				<span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-[var(--info)]"></span> Investments</span>
				<span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-[var(--accent)]"></span> Recurring</span>
				<span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-[var(--warning)]"></span> Daily Memo</span>
			</div>
		</div>

		<!-- Selected Day Panel (Transactions + Memo) -->
		<div class="space-y-4 xl:col-span-4">
			<div class="card overflow-hidden">
				<div class="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-3">
					<div>
						<p class="text-sm font-semibold text-[var(--fg)]">{formatDate(selectedDate)}</p>
						<p class="text-xs text-[var(--fg-subtle)]">
							{selectedDayExpenses.length} transaction{selectedDayExpenses.length === 1 ? '' : 's'}
						</p>
					</div>
					<div class="text-right tabular-nums">
						{#if selectedDayTotals.expTotal > 0}
							<p class="text-xs font-semibold" style="color: var(--danger);">
								{formatCurrency(selectedDayTotals.expTotal, workspace.currency)}
							</p>
						{/if}
						{#if selectedDayTotals.invTotal > 0}
							<p class="text-xs font-semibold" style="color: var(--info);">
								Inv {formatCurrency(selectedDayTotals.invTotal, workspace.currency)}
							</p>
						{/if}
					</div>
				</div>

				{#if selectedDayExpenses.length === 0}
					<p class="px-4 py-6 text-center text-xs text-[var(--fg-subtle)]">No expenses logged on this date.</p>
				{:else}
					<div class="divide-y divide-[var(--border)]">
						{#each selectedDayExpenses as exp (exp.id)}
							{@const cat = getCategoryMeta(exp.category_name)}
							<div class="flex items-center justify-between gap-2.5 px-4 py-2.5 hover:bg-[var(--surface-hover)]">
								<div class="flex min-w-0 items-center gap-2.5">
									<CategoryIcon icon={cat?.icon ?? 'tag'} color={cat?.color ?? '#00b386'} size="sm" />
									<div class="min-w-0">
										<a href="/expenses/{exp.id}" class="block truncate text-xs font-semibold text-[var(--fg)] hover:text-[var(--accent)]">
											{exp.title}
										</a>
										<p class="truncate text-[11px] text-[var(--fg-subtle)]">
											{exp.category_name} · {exp.contributor_name}
										</p>
									</div>
								</div>
								<span class="shrink-0 text-xs font-semibold tabular-nums" style={exp.entry_type === 'investment' ? 'color: var(--info);' : 'color: var(--fg);'}>
									{formatCurrency(exp.amount, exp.currency)}
								</span>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			<!-- Daily Memo Box (Persisted to public.day_memos) -->
			<div class="card p-4">
				<div class="mb-2 flex items-center justify-between gap-2">
					<h3 class="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[var(--fg)] uppercase">
						<StickyNote class="h-3.5 w-3.5 text-[var(--warning)]" />
						Day Memo
					</h3>
					<span class="text-[10px] font-medium text-[var(--fg-subtle)]">
						{workspace.effectiveScope === 'personal' ? 'Private (only you)' : 'Shared with family'}
					</span>
				</div>

				{#if selectedDayMemos.filter((m) => m.user_id !== workspace.profile?.id).length > 0}
					<div class="mb-3 space-y-1.5">
						{#each selectedDayMemos.filter((m) => m.user_id !== workspace.profile?.id) as otherMemo (otherMemo.id)}
							<div class="rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--fg-muted)]">
								<p class="font-semibold text-[var(--fg)]">{getMemberName(otherMemo.user_id)}</p>
								<p class="mt-0.5">{otherMemo.note}</p>
							</div>
						{/each}
					</div>
				{/if}

				{#if workspace.canAdd}
					<form class="space-y-2" onsubmit={handleSaveMemo}>
						<textarea
							rows="2"
							maxlength="500"
							class="input-field resize-none text-xs"
							placeholder="Add a note for {formatDate(selectedDate)} (e.g., paid vegetable cash, guest dinner)…"
							bind:value={memoDraft}
						></textarea>
						<div class="flex items-center justify-between gap-2">
							{#if mySelectedDayMemo}
								<button
									type="button"
									class="inline-flex items-center gap-1 text-xs font-medium text-[var(--danger)] hover:underline"
									onclick={() => void workspace.deleteDayMemo(mySelectedDayMemo.id)}
								>
									<X class="h-3 w-3" />
									Clear
								</button>
							{:else}
								<span class="text-[10px] text-[var(--fg-subtle)]">{memoDraft.length}/500</span>
							{/if}
							<button type="submit" class="btn-secondary px-3 py-1.5 text-xs" disabled={memoSaving}>
								{memoSaving ? 'Saving…' : mySelectedDayMemo ? 'Update memo' : 'Save memo'}
							</button>
						</div>
					</form>
				{:else if selectedDayMemos.length === 0}
					<p class="text-xs text-[var(--fg-subtle)]">No memo recorded for this day.</p>
				{/if}
			</div>
		</div>
	</div>
{:else if view === 'weekly'}
	<!-- Money Manager Weekly Breakdown -->
	<div class="space-y-3">
		{#each weekGroups as week (week.weekNumber)}
			{@const isExpanded = Boolean(expandedWeeks[week.weekNumber])}
			{@const barPct = week.total > 0 ? Math.max(4, Math.round((week.total / maxWeekTotal) * 100)) : 0}
			<div class="card overflow-hidden">
				<button
					type="button"
					class="flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left transition hover:bg-[var(--surface-hover)] sm:px-5"
					onclick={() => toggleWeek(week.weekNumber)}
				>
					<div class="flex min-w-0 flex-1 items-center gap-3">
						{#if isExpanded}
							<ChevronDown class="h-4 w-4 shrink-0 text-[var(--fg-subtle)]" />
						{:else}
							<ChevronRight class="h-4 w-4 shrink-0 text-[var(--fg-subtle)]" />
						{/if}
						<div class="min-w-0 flex-1">
							<div class="flex flex-wrap items-center gap-2">
								<span class="text-sm font-semibold text-[var(--fg)]">{week.label}</span>
								<span class="text-xs text-[var(--fg-subtle)] tabular-nums">
									{formatDate(week.dateFrom).replace(/, \d{4}$/, '')} – {formatDate(week.dateTo).replace(/, \d{4}$/, '')}
								</span>
								<span class="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--fg-muted)]">
									{week.count} item{week.count === 1 ? '' : 's'}
								</span>
							</div>
							<div class="mt-2 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-[var(--bg-subtle)]">
								<div
									class="h-full rounded-full transition-all"
									style="width: {barPct}%; background: {week.investmentTotal > week.expenseTotal ? 'var(--info)' : 'var(--accent)'};"
								></div>
							</div>
						</div>
					</div>

					<div class="shrink-0 text-right tabular-nums">
						<p class="text-sm font-semibold text-[var(--fg)]">{formatCurrency(week.total, workspace.currency)}</p>
						<p class="text-[11px] text-[var(--fg-subtle)]">
							{#if week.expenseTotal > 0}Exp {formatShortCurrency(week.expenseTotal, workspace.currency)}{/if}
							{#if week.expenseTotal > 0 && week.investmentTotal > 0} · {/if}
							{#if week.investmentTotal > 0}<span style="color: var(--info);">Inv {formatShortCurrency(week.investmentTotal, workspace.currency)}</span>{/if}
						</p>
					</div>
				</button>

				{#if isExpanded}
					<div class="border-t border-[var(--border)]">
						{#if week.items.length === 0}
							<p class="px-5 py-4 text-xs text-[var(--fg-subtle)]">No transactions during this week.</p>
						{:else}
							<div class="divide-y divide-[var(--border)]">
								{#each week.items as exp (exp.id)}
									{@render expenseRow(exp)}
								{/each}
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{/each}
	</div>
{:else if view === 'monthly'}
	<!-- Money Manager Monthly Rollup Table -->
	<div class="card overflow-hidden">
		<div class="overflow-x-auto">
			<table class="w-full text-left text-sm">
				<thead class="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-semibold tracking-wide text-[var(--fg-subtle)] uppercase">
					<tr>
						<th class="px-5 py-3">Month</th>
						<th class="hidden px-4 py-3 md:table-cell">Activity</th>
						<th class="px-4 py-3 text-right">{workspace.effectiveScope === 'personal' ? 'Income' : 'Budget'}</th>
						<th class="px-4 py-3 text-right">Expenses</th>
						<th class="hidden px-4 py-3 text-right sm:table-cell">Investments</th>
						<th class="px-4 py-3 text-right">{workspace.effectiveScope === 'personal' ? 'Net' : 'Remaining'}</th>
						<th class="px-5 py-3 text-right">Records</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-[var(--border)]">
					{#each monthlyRollup as row (row.monthKey)}
						{@const isSelected = row.monthKey === monthKey}
						{@const barPct = row.totalOutflow > 0 ? Math.max(3, Math.round((row.totalOutflow / maxMonthOutflow) * 100)) : 0}
						<tr
							class="cursor-pointer transition hover:bg-[var(--surface-hover)] {isSelected ? 'bg-[var(--accent-soft)]/50' : ''}"
							onclick={() => onOpenDailyForMonth(row.monthKey)}
						>
							<td class="px-5 py-3 font-semibold text-[var(--fg)]">
								{row.label} {selectedYear}
							</td>
							<td class="hidden w-48 px-4 py-3 md:table-cell">
								<div class="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
									<div
										class="h-full rounded-full"
										style="width: {barPct}%; background: {row.net !== null && row.net < 0 ? 'var(--danger)' : 'var(--accent)'};"
									></div>
								</div>
							</td>
							<td class="px-4 py-3 text-right text-xs text-[var(--fg-muted)] tabular-nums">
								{row.incomeOrBudget !== null ? formatCurrency(row.incomeOrBudget, workspace.currency) : '—'}
							</td>
							<td class="px-4 py-3 text-right text-xs font-semibold tabular-nums" style={row.expenseTotal > 0 ? 'color: var(--danger);' : 'color: var(--fg-subtle);'}>
								{row.expenseTotal > 0 ? formatCurrency(row.expenseTotal, workspace.currency) : '—'}
							</td>
							<td class="hidden px-4 py-3 text-right text-xs font-semibold tabular-nums sm:table-cell" style={row.investmentTotal > 0 ? 'color: var(--info);' : 'color: var(--fg-subtle);'}>
								{row.investmentTotal > 0 ? formatCurrency(row.investmentTotal, workspace.currency) : '—'}
							</td>
							<td
								class="px-4 py-3 text-right text-xs font-semibold tabular-nums"
								style={row.net === null
									? 'color: var(--fg-subtle);'
									: row.net >= 0
										? 'color: var(--success);'
										: 'color: var(--danger);'}
							>
								{#if row.net !== null}
									{row.net >= 0 ? '+' : ''}{formatCurrency(row.net, workspace.currency)}
								{:else}
									—
								{/if}
							</td>
							<td class="px-5 py-3 text-right text-xs text-[var(--fg-subtle)] tabular-nums">
								{row.count}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</div>
{/if}
