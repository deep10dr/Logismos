<script lang="ts">
	import { page } from '$app/state';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { filterExpenses } from '$lib/utils/analytics';
	import {
		PAYMENT_METHOD_LABELS,
		formatCurrency,
		formatDate,
		formatFullMonthLabel,
		getInitials,
		monthKeyFromDate,
		shiftMonthKey,
		todayIsoDate
	} from '$lib/utils/format';
	import { getExpenseReturnSummary } from '$lib/utils/returns';
	import type { ExpenseFilters, PaymentMethod } from '$lib/types';
	import CategoryIcon from '$lib/components/CategoryIcon.svelte';
	import MoneyManagerViews from '$lib/components/MoneyManagerViews.svelte';
	import {
		Search,
		Download,
		Pencil,
		Trash2,
		RotateCcw,
		SlidersHorizontal,
		Eye,
		Repeat,
		Lock,
		CheckCircle2,
		Clock,
		ExternalLink,
		ChevronLeft,
		ChevronRight,
		CalendarDays,
		List,
		CalendarRange,
		BarChart2,
		Table2,
		Target
	} from 'lucide-svelte';

	type LedgerView = 'daily' | 'calendar' | 'weekly' | 'monthly' | 'table';

	const FILTER_METHODS: PaymentMethod[] = ['credit_card', 'debit_card', 'cash', 'upi', 'bank_transfer', 'wallet', 'other'];

	let activeView = $state<LedgerView>('daily');
	let selectedMonth = $state<string>(monthKeyFromDate(todayIsoDate()));
	let selectedYear = $state<number>(new Date().getFullYear());

	let filters = $state<ExpenseFilters>({
		search: '',
		category: 'all',
		subcategory: 'all',
		contributor: 'all',
		paymentMethod: 'all',
		status: 'all',
		recurring: 'all',
		dateFrom: '',
		dateTo: '',
		sortBy: 'date_desc'
	});

	let showAdvanced = $state(false);
	let entryTypeFilter = $state<'all' | 'expense' | 'investment'>('all');
	let appliedSearchKey = $state('');

	function monthRange(ym: string): { from: string; to: string } | null {
		if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return null;
		const [y, m] = ym.split('-').map(Number);
		const lastDay = new Date(y, m, 0).getDate();
		return { from: `${y}-${String(m).padStart(2, '0')}-01`, to: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}` };
	}

	function quarterRange(yq: string): { from: string; to: string } | null {
		const m = yq.match(/^(\d{4})-Q([1-4])$/);
		if (!m) return null;
		const y = Number(m[1]);
		const q = Number(m[2]);
		const startMonth = (q - 1) * 3 + 1;
		const endMonth = startMonth + 2;
		const lastDay = new Date(y, endMonth, 0).getDate();
		return {
			from: `${y}-${String(startMonth).padStart(2, '0')}-01`,
			to: `${y}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
		};
	}

	$effect(() => {
		const key = page.url.search;
		if (key === appliedSearchKey) return;
		appliedSearchKey = key;
		const sp = page.url.searchParams;
		if (!key) return;
		// Start clean when drilling down from a chart link
		filters.dateFrom = '';
		filters.dateTo = '';
		filters.category = 'all';
		filters.subcategory = 'all';
		filters.contributor = 'all';
		filters.recurring = 'all';
		entryTypeFilter = 'all';

		const monthParam = sp.get('month');
		const quarterParam = sp.get('quarter');
		const catParam = sp.get('category');
		const subParam = sp.get('subcategory');
		const contribParam = sp.get('contributor');
		const recParam = sp.get('recurring');
		const etParam = sp.get('entryType');
		const viewParam = sp.get('view') as LedgerView | null;

		if (monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)) {
			selectedMonth = monthParam;
			selectedYear = Number(monthParam.slice(0, 4));
			const r = monthRange(monthParam);
			if (r) {
				filters.dateFrom = r.from;
				filters.dateTo = r.to;
				showAdvanced = true;
			}
		} else if (quarterParam) {
			const r = quarterRange(quarterParam);
			if (r) {
				filters.dateFrom = r.from;
				filters.dateTo = r.to;
				showAdvanced = true;
			}
		}
		if (catParam) {
			filters.category = catParam;
			showAdvanced = true;
		}
		if (subParam) {
			filters.subcategory = subParam;
			showAdvanced = true;
		}
		if (contribParam) filters.contributor = contribParam;
		if (recParam === 'recurring' || recParam === 'one_time') filters.recurring = recParam;
		if (etParam === 'investment' || etParam === 'expense') entryTypeFilter = etParam;

		if (viewParam && ['daily', 'calendar', 'weekly', 'monthly', 'table'].includes(viewParam)) {
			activeView = viewParam;
		} else if (quarterParam || catParam || subParam || contribParam || recParam || etParam) {
			activeView = 'table';
		} else if (monthParam) {
			activeView = 'daily';
		}
	});

	const monthStrip = $derived.by(() => {
		const monthItems = workspace.activeExpenses.filter(
			(e) => !e.deleted_at && monthKeyFromDate(e.expense_date) === selectedMonth
		);
		let expTotal = 0;
		let invTotal = 0;
		for (const item of monthItems) {
			if (item.entry_type === 'investment') invTotal += item.amount;
			else expTotal += item.amount;
		}
		const outflow = Math.round((expTotal + invTotal) * 100) / 100;

		if (workspace.effectiveScope === 'personal') {
			const incRow = workspace.monthlyIncomes.find((row) => row.period === selectedMonth);
			const income = incRow ? Math.round((incRow.salary_amount + incRow.other_income) * 100) / 100 : null;
			return {
				mode: 'personal' as const,
				primaryLabel: 'Income',
				primaryValue: income,
				outflow,
				expTotal: Math.round(expTotal * 100) / 100,
				invTotal: Math.round(invTotal * 100) / 100,
				netLabel: 'Net Balance',
				netValue: income !== null ? Math.round((income - outflow) * 100) / 100 : null
			};
		}

		const overallTarget = workspace.scopedBudgetTargets.find(
			(t) => t.period === selectedMonth && t.category_id === null
		);
		const catLimitSum = workspace.categories.reduce((sum, c) => sum + (c.monthly_limit ?? 0), 0);
		const budget = overallTarget
			? overallTarget.amount
			: workspace.profile?.monthly_budget && workspace.profile.monthly_budget > 0
				? workspace.profile.monthly_budget
				: catLimitSum > 0
					? catLimitSum
					: null;
		return {
			mode: 'family' as const,
			primaryLabel: 'Budget',
			primaryValue: budget,
			outflow,
			expTotal: Math.round(expTotal * 100) / 100,
			invTotal: Math.round(invTotal * 100) / 100,
			netLabel: 'Remaining',
			netValue: budget !== null ? Math.round((budget - outflow) * 100) / 100 : null
		};
	});

	function stepPeriod(delta: number) {
		if (activeView === 'monthly') {
			selectedYear += delta;
			selectedMonth = `${selectedYear}-${selectedMonth.slice(5, 7)}`;
		} else {
			selectedMonth = shiftMonthKey(selectedMonth, delta);
			selectedYear = Number(selectedMonth.slice(0, 4));
		}
	}

	function jumpToToday() {
		const todayMonth = monthKeyFromDate(todayIsoDate());
		selectedMonth = todayMonth;
		selectedYear = Number(todayMonth.slice(0, 4));
	}

	const filtered = $derived(
		filterExpenses(workspace.activeExpenses, filters).filter(
			(e) => entryTypeFilter === 'all' || e.entry_type === entryTypeFilter
		)
	);
	const filteredTotal = $derived(filtered.reduce((sum, e) => sum + e.amount, 0));
	const contributorOptions = $derived(
		Array.from(new Set(workspace.activeExpenses.map((e) => e.contributor_name))).sort()
	);
	const subcategoryOptions = $derived(
		Array.from(
			new Set(
				workspace.activeExpenses
					.filter((e) => (filters.category === 'all' || e.category_name === filters.category) && e.subcategory_name)
					.map((e) => e.subcategory_name!)
			)
		).sort()
	);
	const hasActiveFilters = $derived(
		Boolean(
			filters.search ||
				filters.category !== 'all' ||
				(filters.subcategory && filters.subcategory !== 'all') ||
				filters.contributor !== 'all' ||
				filters.paymentMethod !== 'all' ||
				filters.status !== 'all' ||
				filters.recurring !== 'all' ||
				entryTypeFilter !== 'all' ||
				filters.dateFrom ||
				filters.dateTo
		)
	);

	function resetFilters() {
		entryTypeFilter = 'all';
		filters = {
			search: '',
			category: 'all',
			subcategory: 'all',
			contributor: 'all',
			paymentMethod: 'all',
			status: 'all',
			recurring: 'all',
			dateFrom: '',
			dateTo: '',
			sortBy: 'date_desc'
		};
	}

	function getCategoryMeta(name: string) {
		return workspace.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
	}

	function getMemberColor(name: string) {
		return workspace.familyMembers.find((m) => m.display_name.toLowerCase() === name.toLowerCase())?.avatar_color ?? '#3f3f46';
	}
</script>

<svelte:head>
	<title>Expenses — Logismos</title>
</svelte:head>

<div class="animate-fade-in space-y-5">
	<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight text-[var(--fg)]">Expenses</h1>
			<p class="mt-0.5 text-sm text-[var(--fg-muted)]">
				{#if workspace.effectiveScope === 'personal'}
					Private personal expenses — visible only to you.
				{:else}
					Filter by contributor, regular bills, payment method, or category.
				{/if}
			</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<a href="/budgets" class="btn-secondary">
				<Target class="h-4 w-4" />
				Budgets
			</a>
			{#if workspace.canViewCustomTools}
				<a
					href="/history"
					target="_blank"
					rel="noopener noreferrer"
					class="btn-secondary"
					title="Open customizable expense history in a new tab"
				>
					<ExternalLink class="h-4 w-4" />
					Custom History
				</a>
			{/if}
			<button type="button" class="btn-secondary" onclick={() => workspace.exportCsv(false)}>
				<Download class="h-4 w-4" />
				Export CSV
			</button>
		</div>
	</div>

	<!-- Money Manager Header: Period Stepper + Sub-View Tabs + Net Summary Strip -->
	<div class="card overflow-hidden">
		<div class="flex flex-col gap-3 border-b border-[var(--border)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
			<div class="flex items-center gap-2">
				<button
					type="button"
					class="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5 text-[var(--fg-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]"
					aria-label="Previous {activeView === 'monthly' ? 'year' : 'month'}"
					onclick={() => stepPeriod(-1)}
				>
					<ChevronLeft class="h-4 w-4" />
				</button>
				<span class="min-w-[140px] text-center text-sm font-semibold text-[var(--fg)]">
					{activeView === 'monthly' ? selectedYear : formatFullMonthLabel(selectedMonth)}
				</span>
				<button
					type="button"
					class="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5 text-[var(--fg-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]"
					aria-label="Next {activeView === 'monthly' ? 'year' : 'month'}"
					onclick={() => stepPeriod(1)}
				>
					<ChevronRight class="h-4 w-4" />
				</button>
				<button
					type="button"
					class="rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--accent-soft)]"
					onclick={jumpToToday}
				>
					Today
				</button>
			</div>

			<div
				class="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-1 text-xs font-semibold"
				role="tablist"
				aria-label="Money Manager views"
			>
				{#each [
					{ id: 'daily', label: 'Daily', icon: List },
					{ id: 'calendar', label: 'Calendar', icon: CalendarDays },
					{ id: 'weekly', label: 'Weekly', icon: CalendarRange },
					{ id: 'monthly', label: 'Monthly', icon: BarChart2 },
					{ id: 'table', label: 'Table', icon: Table2 }
				] as tab (tab.id)}
					{@const Icon = tab.icon}
					<button
						type="button"
						role="tab"
						aria-selected={activeView === tab.id}
						class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition {activeView === tab.id
							? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
							: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
						onclick={() => (activeView = tab.id as LedgerView)}
					>
						<Icon class="h-3.5 w-3.5" />
						<span>{tab.label}</span>
					</button>
				{/each}
			</div>
		</div>

		<!-- Net Summary Strip -->
		<div class="grid grid-cols-3 divide-x divide-[var(--border)] bg-[var(--surface)] text-center">
			<div class="px-3 py-3 sm:px-5">
				<p class="text-[11px] font-medium text-[var(--fg-subtle)] uppercase">{monthStrip.primaryLabel}</p>
				<p class="mt-0.5 text-sm font-bold text-[var(--info)] tabular-nums sm:text-base">
					{#if monthStrip.primaryValue !== null}
						{formatCurrency(monthStrip.primaryValue, workspace.currency)}
					{:else}
						<a href={monthStrip.mode === 'personal' ? '/profile' : '/budgets'} class="text-xs font-semibold text-[var(--accent)] hover:underline">
							Set {monthStrip.mode === 'personal' ? 'salary' : 'budget'}
						</a>
					{/if}
				</p>
			</div>
			<div class="px-3 py-3 sm:px-5">
				<p class="text-[11px] font-medium text-[var(--fg-subtle)] uppercase">Outflow</p>
				<p class="mt-0.5 text-sm font-bold tabular-nums sm:text-base" style="color: var(--danger);">
					{formatCurrency(monthStrip.outflow, workspace.currency)}
				</p>
				{#if monthStrip.invTotal > 0}
					<p class="text-[10px] text-[var(--fg-subtle)] tabular-nums">
						incl. {formatCurrency(monthStrip.invTotal, workspace.currency)} inv
					</p>
				{/if}
			</div>
			<div class="px-3 py-3 sm:px-5">
				<p class="text-[11px] font-medium text-[var(--fg-subtle)] uppercase">{monthStrip.netLabel}</p>
				<p
					class="mt-0.5 text-sm font-bold tabular-nums sm:text-base"
					style={monthStrip.netValue === null
						? 'color: var(--fg-subtle);'
						: monthStrip.netValue >= 0
							? 'color: var(--success);'
							: 'color: var(--danger);'}
				>
					{#if monthStrip.netValue !== null}
						{monthStrip.netValue >= 0 ? '+' : ''}{formatCurrency(monthStrip.netValue, workspace.currency)}
					{:else}
						—
					{/if}
				</p>
			</div>
		</div>
	</div>

	{#if activeView !== 'table'}
		<MoneyManagerViews
			view={activeView}
			monthKey={selectedMonth}
			{selectedYear}
			expenses={workspace.activeExpenses}
			onSelectMonth={(ym) => {
				selectedMonth = ym;
				selectedYear = Number(ym.slice(0, 4));
			}}
			onOpenDailyForMonth={(ym) => {
				selectedMonth = ym;
				selectedYear = Number(ym.slice(0, 4));
				activeView = 'daily';
			}}
		/>
	{:else}
	<!-- Filters -->
	<div class="card space-y-3 p-4">
		<div class="flex flex-col gap-2.5 md:flex-row md:items-center">
			<div class="relative flex-1">
				<Search class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--fg-subtle)]" />
				<input
					type="search"
					class="input-field pl-10"
					placeholder="Search title, vendor, or contributor…"
					bind:value={filters.search}
					aria-label="Search expenses"
				/>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				<select class="input-field w-auto min-w-[130px]" bind:value={filters.contributor} aria-label="Filter by contributor">
					<option value="all">All contributors</option>
					{#each contributorOptions as person}
						<option value={person}>{person}</option>
					{/each}
				</select>

				<select class="input-field w-auto min-w-[125px]" bind:value={filters.recurring} aria-label="Filter by expense type">
					<option value="all">All types</option>
					<option value="recurring">Regular / Bills</option>
					<option value="one_time">One-time</option>
				</select>

				<select class="input-field w-auto min-w-[125px]" bind:value={entryTypeFilter} aria-label="Filter by entry kind">
					<option value="all">All entries</option>
					<option value="expense">Expenses only</option>
					<option value="investment">Investments (FD / Chit)</option>
				</select>

				<button type="button" class="btn-secondary" onclick={() => (showAdvanced = !showAdvanced)}>
					<SlidersHorizontal class="h-4 w-4" />
					More
				</button>

				{#if hasActiveFilters}
					<button type="button" class="btn-ghost text-xs" onclick={resetFilters}>
						<RotateCcw class="h-3.5 w-3.5" />
						Reset
					</button>
				{/if}
			</div>
		</div>

		{#if showAdvanced}
			<div class="grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-3 sm:grid-cols-2 lg:grid-cols-5">
				<div>
					<label for="f-cat" class="mb-1 block text-xs text-[var(--fg-subtle)]">Category</label>
					<select id="f-cat" class="input-field" bind:value={filters.category} onchange={() => (filters.subcategory = 'all')}>
						<option value="all">All categories</option>
						{#each workspace.categories as cat (cat.id)}
							<option value={cat.name}>{cat.name}</option>
						{/each}
					</select>
				</div>
				<div>
					<label for="f-subcat" class="mb-1 block text-xs text-[var(--fg-subtle)]">Subcategory</label>
					<select id="f-subcat" class="input-field" bind:value={filters.subcategory}>
						<option value="all">All subcategories</option>
						{#each subcategoryOptions as sub}
							<option value={sub}>{sub}</option>
						{/each}
					</select>
				</div>
				<div>
					<label for="f-method" class="mb-1 block text-xs text-[var(--fg-subtle)]">Payment method</label>
					<select id="f-method" class="input-field" bind:value={filters.paymentMethod}>
						<option value="all">All methods</option>
						{#each FILTER_METHODS as m}
							<option value={m}>{PAYMENT_METHOD_LABELS[m]}</option>
						{/each}
					</select>
				</div>
				<div>
					<label for="f-sort" class="mb-1 block text-xs text-[var(--fg-subtle)]">Sort by</label>
					<select id="f-sort" class="input-field" bind:value={filters.sortBy}>
						<option value="date_desc">Newest first</option>
						<option value="date_asc">Oldest first</option>
						<option value="amount_desc">Highest amount</option>
						<option value="amount_asc">Lowest amount</option>
						<option value="title_asc">Title A–Z</option>
					</select>
				</div>
				<div>
					<label for="f-from" class="mb-1 block text-xs text-[var(--fg-subtle)]">From date</label>
					<input id="f-from" type="date" class="input-field tabular-nums" bind:value={filters.dateFrom} />
				</div>
				<div>
					<label for="f-to" class="mb-1 block text-xs text-[var(--fg-subtle)]">To date</label>
					<input id="f-to" type="date" class="input-field tabular-nums" bind:value={filters.dateTo} />
				</div>
			</div>
		{/if}
	</div>

	<div class="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--fg-muted)]">
		<span>Showing <strong class="font-semibold text-[var(--fg)]">{filtered.length}</strong> record{filtered.length === 1 ? '' : 's'}</span>
		<span class="tabular-nums">Total: <strong class="font-semibold text-[var(--fg)]">{formatCurrency(filteredTotal, workspace.currency)}</strong></span>
	</div>

	<!-- Table -->
	<div class="card overflow-hidden">
		{#if filtered.length === 0}
			<div class="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
				<p class="text-sm font-semibold text-[var(--fg)]">No expenses match your filters</p>
				{#if hasActiveFilters}
					<button type="button" class="btn-secondary" onclick={resetFilters}>Clear filters</button>
				{/if}
			</div>
		{:else}
			<div class="overflow-x-auto">
				<table class="w-full text-left text-sm">
					<thead class="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-semibold tracking-wide text-[var(--fg-subtle)] uppercase">
						<tr>
							<th class="px-5 py-3">Expense</th>
							<th class="hidden px-4 py-3 sm:table-cell">Category</th>
							<th class="px-4 py-3">Contributor</th>
							<th class="hidden px-4 py-3 lg:table-cell">Paid Via</th>
							<th class="px-4 py-3">Updates</th>
							<th class="hidden px-4 py-3 md:table-cell">Return / Turnover</th>
							<th class="hidden px-4 py-3 lg:table-cell">Date</th>
							<th class="px-4 py-3 text-right">Amount</th>
							<th class="px-5 py-3 text-right">Actions</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-[var(--border)]">
						{#each filtered as exp (exp.id)}
							{@const cat = getCategoryMeta(exp.category_name)}
							<tr class="transition hover:bg-[var(--surface-hover)]">
								<td class="px-5 py-3.5">
									<div class="flex items-center gap-3">
										<CategoryIcon icon={cat?.icon ?? 'tag'} color={cat?.color ?? '#0f766e'} size="sm" />
										<div class="min-w-0">
											<a
												href="/expenses/{exp.id}"
												class="flex max-w-[200px] items-center gap-1.5 truncate text-left font-medium text-[var(--fg)] hover:text-[var(--accent)]"
											>
												<span class="truncate">{exp.title}</span>
												{#if exp.is_recurring}
													<span class="inline-flex shrink-0 items-center rounded bg-[var(--accent-soft)] px-1 py-0.5 text-[10px] font-semibold text-[var(--accent)]" title="Regular recurring bill">
														<Repeat class="h-2.5 w-2.5" />
													</span>
												{/if}
												{#if exp.visibility === 'admin_only' || exp.visibility === 'personal'}
													<Lock class="h-3 w-3 shrink-0 text-[var(--fg-subtle)]" />
												{/if}
											</a>
											<p class="truncate text-xs text-[var(--fg-subtle)]">{exp.merchant || '—'}</p>
										</div>
									</div>
								</td>
								<td class="hidden px-4 py-3.5 text-xs text-[var(--fg-muted)] sm:table-cell">
									<p>{exp.category_name}</p>
									{#if exp.subcategory_name}
										<p class="mt-0.5 text-[11px] text-[var(--fg-subtle)]">› {exp.subcategory_name}</p>
									{/if}
								</td>
								<td class="px-4 py-3.5">
									<span class="inline-flex items-center gap-2 text-xs font-medium text-[var(--fg)]">
										<span
											class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
											style="background-color: {getMemberColor(exp.contributor_name)};"
										>
											{getInitials(exp.contributor_name)}
										</span>
										<span class="max-w-[110px] truncate">{exp.contributor_name}</span>
									</span>
								</td>
								<td class="hidden px-4 py-3.5 text-xs text-[var(--fg-muted)] lg:table-cell">
									{PAYMENT_METHOD_LABELS[exp.payment_method]}
								</td>
								<td class="px-4 py-3.5">
									{#if exp.is_recurring}
										{@const paid = workspace.isPaidThisPeriod(exp)}
										{#if workspace.canEdit}
											<button
												type="button"
												title={paid
													? `Confirmed paid by ${exp.paid_by_name ?? 'Member'} — click to undo`
													: 'Are you paid? Click to mark as Paid'}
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
								<td class="hidden px-4 py-3.5 text-xs md:table-cell">
									{#if exp.entry_type === 'investment'}
										{@const ret = getExpenseReturnSummary(exp)}
										{#if ret && ret.configured}
											<div class="leading-tight tabular-nums">
												<p class="font-semibold" style="color: {ret.interestOrGain >= 0 ? 'var(--success)' : 'var(--danger)'};">
													{ret.interestOrGain >= 0 ? '+' : ''}{formatCurrency(ret.interestOrGain, exp.currency)}
												</p>
												<p class="text-[11px] text-[var(--fg-subtle)]">
													Mat. {formatCurrency(ret.maturityTurnover, exp.currency)}
												</p>
											</div>
										{:else if workspace.canEdit}
											<button
												type="button"
												class="rounded-full px-2 py-0.5 text-[11px] font-semibold transition hover:opacity-85"
												style="background: var(--info-soft); color: var(--info);"
												onclick={() => workspace.openEditModal(exp)}
											>
												Calc return →
											</button>
										{:else}
											<span class="text-[var(--fg-subtle)]">Not set</span>
										{/if}
									{:else}
										<span class="text-[var(--fg-subtle)]">—</span>
									{/if}
								</td>
								<td class="hidden px-4 py-3.5 text-xs text-[var(--fg-muted)] tabular-nums lg:table-cell">
									{formatDate(exp.expense_date)}
								</td>
								<td class="px-4 py-3.5 text-right font-semibold text-[var(--fg)] tabular-nums">
									{formatCurrency(exp.amount, exp.currency)}
								</td>
								<td class="px-5 py-3.5 text-right">
									<div class="inline-flex items-center justify-end gap-1">
										<button type="button" aria-label="View {exp.title}" class="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]" onclick={() => (workspace.detailExpense = exp)}>
											<Eye class="h-3.5 w-3.5" />
										</button>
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
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
	{/if}
</div>
