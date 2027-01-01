<script lang="ts">
	import { workspace } from '$lib/stores/workspace.svelte';
	import {
		computeCategoryBreakdown,
		computeMonthlyTrend,
		computePeriodComparisons,
		computeQuarterlyComparison
	} from '$lib/utils/analytics';
	import {
		PAYMENT_METHOD_LABELS,
		formatCurrency,
		formatDate,
		getInitials,
		getTimeGreeting,
		monthKeyFromDate,
		todayIsoDate
	} from '$lib/utils/format';
	import { getExpenseReturnSummary } from '$lib/utils/returns';
	import { monthlyIncomeSchema } from '$lib/validation';
	import CategoryIcon from '$lib/components/CategoryIcon.svelte';
	import FlexibleExpenseChart from '$lib/components/FlexibleExpenseChart.svelte';
	import QuarterComparisonChart from '$lib/components/QuarterComparisonChart.svelte';
	import {
		ArrowRight,
		TrendingUp,
		TrendingDown,
		Repeat,
		Pencil,
		Trash2,
		Lock,
		Calendar,
		BarChart3,
		Wallet,
		CheckCircle2,
		Clock,
		Save
	} from 'lucide-svelte';

	const currentYear = new Date().getFullYear();
	const currentMonthKey = $derived(monthKeyFromDate(todayIsoDate()));
	const comparisons = $derived(computePeriodComparisons(workspace.activeExpenses));
	const quarterlyData = $derived(computeQuarterlyComparison(workspace.activeExpenses, currentYear));
	const trendPoints = $derived(computeMonthlyTrend(workspace.activeExpenses, 6));
	const categorySlices = $derived.by(() => {
		const monthly = computeCategoryBreakdown(workspace.activeExpenses, workspace.categories, currentMonthKey);
		return monthly.length > 0 ? monthly : computeCategoryBreakdown(workspace.activeExpenses, workspace.categories);
	});

	const recurringMonthlyTotal = $derived(
		workspace.recurringExpenses
			.filter((e) => e.recurring_frequency === 'monthly')
			.reduce((sum, e) => sum + e.amount, 0)
	);

	// Private monthly salary editor (only shown in Personal mode to Admin & Home Members)
	let salaryPeriod = $state(monthKeyFromDate(todayIsoDate()));
	let salaryInput = $state('');
	let otherIncomeInput = $state('');
	let salaryNotesInput = $state('');
	let savingSalary = $state(false);
	let salaryError = $state('');

	const activeIncome = $derived(workspace.getIncomeForPeriod(salaryPeriod));
	const personalMonthSpend = $derived(
		workspace.activeExpenses
			.filter((e) => monthKeyFromDate(e.expense_date) === salaryPeriod)
			.reduce((sum, e) => sum + e.amount, 0)
	);
	const totalIncome = $derived((activeIncome?.salary_amount ?? 0) + (activeIncome?.other_income ?? 0));
	const personalRemaining = $derived(totalIncome - personalMonthSpend);
	const savingsRate = $derived(totalIncome > 0 ? Math.round((personalRemaining / totalIncome) * 1000) / 10 : null);

	$effect(() => {
		const row = workspace.getIncomeForPeriod(salaryPeriod);
		salaryInput = row ? String(row.salary_amount) : '';
		otherIncomeInput = row && row.other_income > 0 ? String(row.other_income) : '';
		salaryNotesInput = row?.notes ?? '';
	});

	async function handleSaveSalary(event: SubmitEvent) {
		event.preventDefault();
		salaryError = '';
		const parsed = monthlyIncomeSchema.safeParse({
			period: salaryPeriod,
			salary_amount: salaryInput === '' ? 0 : salaryInput,
			other_income: otherIncomeInput === '' ? 0 : otherIncomeInput,
			currency: workspace.currency,
			notes: salaryNotesInput
		});
		if (!parsed.success) {
			salaryError = parsed.error.issues[0]?.message ?? 'Invalid salary values';
			return;
		}
		savingSalary = true;
		try {
			await workspace.saveMonthlyIncome(parsed.data);
		} finally {
			savingSalary = false;
		}
	}

	const investmentExpenses = $derived.by(() => {
		const map = new Map<string, (typeof workspace.activeExpenses)[number]>();
		const sorted = workspace.activeExpenses
			.filter((e) => e.entry_type === 'investment')
			.sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at));
		for (const exp of sorted) {
			const key = exp.is_recurring ? workspace.recurringSeriesKey(exp) : exp.id;
			if (!map.has(key)) map.set(key, exp);
		}
		return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
	});

	// Investments / Returns rollup (FD, Chit Fund, etc.) — deduplicated by series so chit pools aren't double-counted
	const investmentStats = $derived.by(() => {
		let count = 0;
		let configuredCount = 0;
		let principal = 0;
		let interest = 0;
		let maturity = 0;
		for (const exp of investmentExpenses) {
			const s = getExpenseReturnSummary(exp);
			if (!s) continue;
			count += 1;
			principal += s.totalContributed;
			if (s.configured) {
				configuredCount += 1;
				interest += s.interestOrGain;
				maturity += s.maturityTurnover;
			} else {
				maturity += s.totalContributed;
			}
		}
		return { count, configuredCount, principal, interest, maturity };
	});

	let listTab = $state<'recent' | 'recurring' | 'investments'>('recent');

	const recentExpenses = $derived.by(() => {
		if (listTab === 'recurring') {
			return [...workspace.recurringExpenses].sort(
				(a, b) => (a.due_day ?? 32) - (b.due_day ?? 32) || b.amount - a.amount
			);
		}
		if (listTab === 'investments') {
			return investmentExpenses;
		}
		return [...workspace.activeExpenses]
			.sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at))
			.slice(0, 10);
	});

	const viewAllHref = $derived(
		listTab === 'recurring'
			? '/expenses?recurring=recurring'
			: listTab === 'investments'
				? '/expenses?entryType=investment'
				: '/expenses'
	);

	function getCategoryMeta(name: string) {
		return workspace.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
	}

	function getMemberColor(name: string) {
		return workspace.familyMembers.find((m) => m.display_name.toLowerCase() === name.toLowerCase())?.avatar_color ?? '#3f3f46';
	}
</script>

<svelte:head>
	<title>Dashboard — Logismos</title>
</svelte:head>

<div class="animate-fade-in space-y-6">
	<!-- Clean Focused Header with Time-Based Greeting -->
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight text-[var(--fg)]">
				{getTimeGreeting()}, {(workspace.profile?.display_name ?? 'Member').split(' ')[0]}
			</h1>
			<p class="mt-0.5 text-sm text-[var(--fg-muted)]">
				{#if workspace.effectiveScope === 'personal'}
					Private personal salary & expenses — visible only to you
				{:else if workspace.isAdmin}
					Full family spending overview
				{:else if workspace.isMember}
					Shared household expenses & monthly spending
				{:else}
					Read-only shared summary
				{/if}
			</p>
		</div>

		<a href="/expenses" class="btn-secondary text-xs">
			<span>Go</span>
			<ArrowRight class="h-3.5 w-3.5" />
		</a>
	</div>

	<!-- Strictly Private Salary & Personal Balance Card (Personal Mode only — hidden for Guests) -->
	{#if workspace.canUsePersonal && workspace.effectiveScope === 'personal'}
		<div class="card p-5" style="border-color: color-mix(in srgb, var(--accent) 30%, transparent);">
			<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
				<div>
					<h2 class="flex items-center gap-1.5 text-sm font-semibold text-[var(--fg)]">
						<Lock class="h-4 w-4 text-[var(--accent)]" />
						My Monthly Salary & Personal Balance
					</h2>
					<p class="mt-0.5 text-xs text-[var(--fg-subtle)]">
						Private — only you can view or update this salary (even Admin cannot access it).
					</p>
				</div>
				<input
					type="month"
					class="input-field w-auto py-1.5 text-xs tabular-nums"
					aria-label="Salary month"
					bind:value={salaryPeriod}
				/>
			</div>

			<div class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
				<div class="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3.5">
					<p class="text-[11px] text-[var(--fg-subtle)]">Total Income ({salaryPeriod})</p>
					<p class="mt-1 text-xl font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(totalIncome, workspace.currency)}</p>
				</div>
				<div class="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3.5">
					<p class="text-[11px] text-[var(--fg-subtle)]">Personal Spend ({salaryPeriod})</p>
					<p class="mt-1 text-xl font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(personalMonthSpend, workspace.currency)}</p>
				</div>
				<div class="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3.5">
					<p class="text-[11px] text-[var(--fg-subtle)]">Remaining Balance</p>
					<p class="mt-1 text-xl font-semibold tabular-nums" style="color: {personalRemaining >= 0 ? 'var(--success)' : 'var(--danger)'};">
						{formatCurrency(personalRemaining, workspace.currency)}
					</p>
					{#if savingsRate !== null}
						<p class="mt-0.5 text-[11px] text-[var(--fg-subtle)]">{savingsRate}% saved</p>
					{/if}
				</div>
			</div>

			<form onsubmit={handleSaveSalary} class="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
				<div class="sm:col-span-3">
					<label for="sal-amt" class="mb-1 block text-[11px] font-medium text-[var(--fg-subtle)]">Monthly Salary</label>
					<input id="sal-amt" type="number" step="0.01" min="0" class="input-field py-2 text-xs tabular-nums" placeholder="e.g. 75000" bind:value={salaryInput} />
				</div>
				<div class="sm:col-span-3">
					<label for="sal-other" class="mb-1 block text-[11px] font-medium text-[var(--fg-subtle)]">Other Income / Bonus</label>
					<input id="sal-other" type="number" step="0.01" min="0" class="input-field py-2 text-xs tabular-nums" placeholder="0" bind:value={otherIncomeInput} />
				</div>
				<div class="sm:col-span-4">
					<label for="sal-notes" class="mb-1 block text-[11px] font-medium text-[var(--fg-subtle)]">Notes</label>
					<input id="sal-notes" type="text" class="input-field py-2 text-xs" placeholder="Optional note" bind:value={salaryNotesInput} maxlength="500" />
				</div>
				<div class="sm:col-span-2">
					<button type="submit" class="btn-primary w-full justify-center py-2 text-xs" disabled={savingSalary}>
						<Save class="h-3.5 w-3.5" />
						{savingSalary ? 'Saving…' : 'Save'}
					</button>
				</div>
			</form>
			{#if salaryError}
				<p class="mt-2 text-xs text-[var(--danger)]">{salaryError}</p>
			{/if}
		</div>
	{/if}

	<!-- Investment & Return Summary (FD, Chit Fund, etc.) -->
	{#if investmentStats.count > 0}
		<div class="card flex flex-wrap items-center justify-between gap-4 p-4 sm:px-5">
			<div class="flex items-center gap-2.5">
				<span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
					<TrendingUp class="h-4 w-4" />
				</span>
				<div>
					<p class="text-xs font-semibold text-[var(--fg)]">
						Investments & Returns ({investmentStats.count} item{investmentStats.count === 1 ? '' : 's'})
					</p>
					<p class="text-[11px] text-[var(--fg-subtle)]">
						{#if investmentStats.configuredCount < investmentStats.count}
							{investmentStats.count - investmentStats.configuredCount} item(s) waiting for rate / tenure in Expenses
						{:else}
							FD interest, chit fund dividends & maturity turnover
						{/if}
					</p>
				</div>
			</div>
			<div class="flex flex-wrap items-center gap-5 text-xs tabular-nums">
				<div>
					<span class="text-[var(--fg-subtle)]">Pool / Principal</span>
					<p class="font-semibold text-[var(--fg)]">{formatCurrency(investmentStats.principal, workspace.currency)}</p>
				</div>
				<div>
					<span class="text-[var(--fg-subtle)]">Est. Interest / Gain</span>
					<p class="font-semibold" style="color: var(--success);">+{formatCurrency(investmentStats.interest, workspace.currency)}</p>
				</div>
				<div>
					<span class="text-[var(--fg-subtle)]">Maturity Turnover</span>
					<p class="font-semibold text-[var(--fg)]">{formatCurrency(investmentStats.maturity, workspace.currency)}</p>
				</div>
				<a href="/expenses?entryType=investment" class="text-xs font-semibold text-[var(--accent)] hover:underline">View / Calc →</a>
			</div>
		</div>
	{/if}

	<!-- Regular Bills Confirmation Prompt (Admin & Home Members) -->
	{#if workspace.canEdit && workspace.unpaidRecurringExpenses.length > 0}
		<div class="card p-4 sm:px-5" style="border-color: color-mix(in srgb, var(--warning) 30%, transparent); background-color: var(--warning-soft);">
			<div class="flex flex-wrap items-center justify-between gap-2 pb-2.5">
				<div class="flex items-center gap-2 text-xs font-semibold" style="color: var(--warning);">
					<Clock class="h-4 w-4" />
					<span>Regular bills waiting for update ({workspace.unpaidRecurringExpenses.length})</span>
				</div>
				<span class="text-[11px] text-[var(--fg-muted)]">Are these paid for {workspace.currentPeriod}?</span>
			</div>
			<div class="flex flex-wrap gap-2">
				{#each workspace.unpaidRecurringExpenses as bill (bill.id)}
					<div class="flex items-center gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs">
						<div class="min-w-0">
							<p class="font-semibold text-[var(--fg)]">{bill.title}</p>
							<p class="text-[11px] text-[var(--fg-subtle)] tabular-nums">
								{formatCurrency(bill.amount, bill.currency)}
								{#if bill.due_day} · Due day {bill.due_day}{/if}
							</p>
						</div>
						<button
							type="button"
							class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition hover:opacity-85"
							style="background-color: var(--success-soft); color: var(--success); border: 1px solid color-mix(in srgb, var(--success) 30%, transparent);"
							onclick={() => void workspace.toggleRecurringPaid(bill.id, true)}
						>
							<CheckCircle2 class="h-3 w-3" />
							Mark Paid
						</button>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<!-- 4 Clean KPI Cards -->
	<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
		<!-- This Month -->
		<div class="card p-5">
			<div class="flex items-center justify-between text-xs font-medium text-[var(--fg-subtle)]">
				<span>This Month ({comparisons.month.currentLabel})</span>
				<Wallet class="h-4 w-4 text-[var(--fg-subtle)]" />
			</div>
			<p class="mt-2.5 text-2xl font-semibold tracking-tight text-[var(--fg)] tabular-nums">
				{formatCurrency(comparisons.month.currentTotal, workspace.currency)}
			</p>
			<div class="mt-2 flex items-center gap-1.5 text-xs">
				{#if comparisons.month.deltaPct !== null}
					<span
						class="inline-flex items-center gap-0.5 font-semibold"
						style={comparisons.month.deltaAmount > 0 ? 'color: var(--danger);' : 'color: var(--success);'}
					>
						{#if comparisons.month.deltaAmount > 0}
							<TrendingUp class="h-3.5 w-3.5" />+{comparisons.month.deltaPct}%
						{:else}
							<TrendingDown class="h-3.5 w-3.5" />{comparisons.month.deltaPct}%
						{/if}
					</span>
					<span class="text-[var(--fg-subtle)]">vs {comparisons.month.previousLabel}</span>
				{:else}
					<span class="text-[var(--fg-subtle)]">No prior month baseline</span>
				{/if}
			</div>
		</div>

		<!-- This Quarter -->
		<div class="card p-5">
			<div class="flex items-center justify-between text-xs font-medium text-[var(--fg-subtle)]">
				<span>This Quarter ({comparisons.quarter.currentLabel})</span>
				<BarChart3 class="h-4 w-4 text-[var(--fg-subtle)]" />
			</div>
			<p class="mt-2.5 text-2xl font-semibold tracking-tight text-[var(--fg)] tabular-nums">
				{formatCurrency(comparisons.quarter.currentTotal, workspace.currency)}
			</p>
			<div class="mt-2 flex items-center gap-1.5 text-xs">
				{#if comparisons.quarter.deltaPct !== null}
					<span
						class="inline-flex items-center gap-0.5 font-semibold"
						style={comparisons.quarter.deltaAmount > 0 ? 'color: var(--danger);' : 'color: var(--success);'}
					>
						{#if comparisons.quarter.deltaAmount > 0}
							<TrendingUp class="h-3.5 w-3.5" />+{comparisons.quarter.deltaPct}%
						{:else}
							<TrendingDown class="h-3.5 w-3.5" />{comparisons.quarter.deltaPct}%
						{/if}
					</span>
					<span class="text-[var(--fg-subtle)]">vs {comparisons.quarter.previousLabel}</span>
				{:else}
					<span class="text-[var(--fg-subtle)]">Quarterly total</span>
				{/if}
			</div>
		</div>

		<!-- This Year -->
		<div class="card p-5">
			<div class="flex items-center justify-between text-xs font-medium text-[var(--fg-subtle)]">
				<span>This Year ({comparisons.year.currentLabel})</span>
				<Calendar class="h-4 w-4 text-[var(--fg-subtle)]" />
			</div>
			<p class="mt-2.5 text-2xl font-semibold tracking-tight text-[var(--fg)] tabular-nums">
				{formatCurrency(comparisons.year.currentTotal, workspace.currency)}
			</p>
			<div class="mt-2 flex items-center gap-1.5 text-xs">
				{#if comparisons.year.deltaPct !== null}
					<span
						class="inline-flex items-center gap-0.5 font-semibold"
						style={comparisons.year.deltaAmount > 0 ? 'color: var(--danger);' : 'color: var(--success);'}
					>
						{#if comparisons.year.deltaAmount > 0}
							<TrendingUp class="h-3.5 w-3.5" />+{comparisons.year.deltaPct}%
						{:else}
							<TrendingDown class="h-3.5 w-3.5" />{comparisons.year.deltaPct}%
						{/if}
					</span>
					<span class="text-[var(--fg-subtle)]">vs {comparisons.year.previousLabel}</span>
				{:else}
					<span class="text-[var(--fg-subtle)]">Annual total</span>
				{/if}
			</div>
		</div>

		<!-- Regular Monthly Bills -->
		<div class="card p-5">
			<div class="flex items-center justify-between text-xs font-medium text-[var(--fg-subtle)]">
				<span>Regular Bills / mo</span>
				<Repeat class="h-4 w-4 text-[var(--fg-subtle)]" />
			</div>
			<p class="mt-2.5 text-2xl font-semibold tracking-tight text-[var(--fg)] tabular-nums">
				{formatCurrency(recurringMonthlyTotal, workspace.currency)}
			</p>
			<p class="mt-2 text-xs text-[var(--fg-subtle)]">
				{workspace.recurringExpenses.length} recurring (Rent, EMI, School…)
			</p>
		</div>
	</div>

	<!-- Flexible Chart + Quarter Comparison -->
	<div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
		<div class="card p-5 sm:p-6 lg:col-span-7">
			<div class="mb-3 flex items-center justify-between">
				<h2 class="text-sm font-semibold text-[var(--fg)]">Spending Overview</h2>
				<a href="/analytics" class="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline">
					Full analytics
					<ArrowRight class="h-3.5 w-3.5" />
				</a>
			</div>
			<FlexibleExpenseChart
				monthlyPoints={trendPoints}
				categorySlices={categorySlices}
				currency={workspace.currency}
				budget={workspace.profile?.monthly_budget ?? 0}
				defaultType="bar"
			/>
		</div>

		<div class="card p-5 sm:p-6 lg:col-span-5">
			<h2 class="mb-1 text-sm font-semibold text-[var(--fg)]">Quarter Spend ({currentYear} vs {currentYear - 1})</h2>
			<p class="mb-4 text-xs text-[var(--fg-subtle)]">Quickly spot which quarter increased</p>
			<QuarterComparisonChart data={quarterlyData} currency={workspace.currency} {currentYear} />
		</div>
	</div>

	<!-- Recent Expenses with Recurring (FD, Chit Fund, Rent…) & Investments tabs -->
	<div class="card overflow-hidden">
		<div class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-4 sm:px-6">
			<div class="flex flex-wrap items-center gap-3">
				<h2 class="text-sm font-semibold text-[var(--fg)]">Expenses</h2>
				<div class="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-0.5 text-[11px] font-medium">
					<button
						type="button"
						class="rounded-lg px-2.5 py-1 transition {listTab === 'recent'
							? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
							: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
						onclick={() => (listTab = 'recent')}
					>
						Recent
					</button>
					<button
						type="button"
						class="rounded-lg px-2.5 py-1 transition {listTab === 'recurring'
							? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
							: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
						onclick={() => (listTab = 'recurring')}
					>
						Recurring ({workspace.recurringExpenses.length})
					</button>
					<button
						type="button"
						class="rounded-lg px-2.5 py-1 transition {listTab === 'investments'
							? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
							: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
						onclick={() => (listTab = 'investments')}
					>
						Investments ({investmentExpenses.length})
					</button>
				</div>
			</div>
			<a href={viewAllHref} class="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline">
				View all ({listTab === 'recurring' ? workspace.recurringExpenses.length : listTab === 'investments' ? investmentExpenses.length : workspace.activeExpenses.length})
				<ArrowRight class="h-3.5 w-3.5" />
			</a>
		</div>

		{#if recentExpenses.length === 0}
			<div class="px-6 py-12 text-center text-sm text-[var(--fg-subtle)]">
				No expenses visible for your current role yet.
			</div>
		{:else}
			<div class="overflow-x-auto">
				<table class="w-full text-left text-sm">
					<thead class="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-semibold tracking-wide text-[var(--fg-subtle)] uppercase">
						<tr>
							<th class="px-5 py-3">Expense</th>
							<th class="hidden px-4 py-3 md:table-cell">Contributor</th>
							<th class="hidden px-4 py-3 sm:table-cell">Paid Via</th>
							<th class="px-4 py-3">Updates</th>
							<th class="px-4 py-3 text-right">Amount</th>
							{#if workspace.canEdit || workspace.canDelete}
								<th class="px-5 py-3 text-right">Actions</th>
							{/if}
						</tr>
					</thead>
					<tbody class="divide-y divide-[var(--border)]">
						{#each recentExpenses as exp (exp.id)}
							{@const cat = getCategoryMeta(exp.category_name)}
							<tr class="transition hover:bg-[var(--surface-hover)]">
								<td class="px-5 py-3">
									<a href="/expenses/{exp.id}" class="flex items-center gap-3 text-left transition hover:text-[var(--accent)]">
										<CategoryIcon icon={cat?.icon ?? 'tag'} color={cat?.color ?? '#0f766e'} size="sm" />
										<div class="min-w-0">
											<div class="flex items-center gap-1.5">
												<span class="max-w-[180px] truncate font-medium text-[var(--fg)]">{exp.title}</span>
												{#if exp.is_recurring}
													<span class="inline-flex items-center gap-0.5 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]" title="Recurring expense">
														<Repeat class="h-2.5 w-2.5" />
													</span>
												{/if}
												{#if exp.visibility === 'admin_only' || exp.visibility === 'personal'}
													<Lock class="h-3 w-3 text-[var(--fg-subtle)]" />
												{/if}
											</div>
											<p class="truncate text-xs text-[var(--fg-subtle)]">
												{exp.category_name}{exp.subcategory_name ? ` › ${exp.subcategory_name}` : ''}
											</p>
										</div>
									</a>
								</td>
								<td class="hidden px-4 py-3 md:table-cell">
									<span class="inline-flex items-center gap-2 text-xs font-medium text-[var(--fg)]">
										<span
											class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
											style="background-color: {getMemberColor(exp.contributor_name)};"
										>
											{getInitials(exp.contributor_name)}
										</span>
										{exp.contributor_name}
									</span>
								</td>
								<td class="hidden px-4 py-3 text-xs text-[var(--fg-muted)] sm:table-cell">
									{PAYMENT_METHOD_LABELS[exp.payment_method]}
								</td>
								<td class="px-4 py-3">
									{#if exp.is_recurring}
										{@const paid = workspace.isPaidThisPeriod(exp)}
										{#if workspace.canEdit}
											<button
												type="button"
												title={paid
													? `Paid by ${exp.paid_by_name ?? 'Member'} — click to mark unpaid`
													: 'Click to confirm this regular bill is paid'}
												class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition"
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
										{:else}
											<span
												class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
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
								<td class="px-4 py-3 text-right font-semibold text-[var(--fg)] tabular-nums">
									{formatCurrency(exp.amount, exp.currency)}
								</td>
								{#if workspace.canEdit || workspace.canDelete}
									<td class="px-5 py-3 text-right">
										<div class="inline-flex items-center gap-1">
											{#if workspace.canEdit}
												<button type="button" aria-label="Edit {exp.title}" class="rounded-lg p-1.5 text-[var(--fg-subtle)] transition hover:bg-[var(--info-soft)] hover:text-[var(--info)]" onclick={() => workspace.openEditModal(exp)}>
													<Pencil class="h-3.5 w-3.5" />
												</button>
											{/if}
											{#if workspace.canDelete}
												<button type="button" aria-label="Delete {exp.title}" class="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]" onclick={() => void workspace.softDeleteExpense(exp.id)}>
													<Trash2 class="h-3.5 w-3.5" />
												</button>
											{/if}
										</div>
									</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</div>
