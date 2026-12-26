<script lang="ts">
	import { browser } from '$app/env';
	import { goto } from '$app/navigation';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toastStore } from '$lib/stores/toast.svelte';
	import {
		computeCategoryBreakdown,
		computeContributorTotals,
		computeMonthlyTrend,
		computePeriodComparisons,
		computeQuarterlyComparison,
		computeTopMerchants,
		computeWeekdayTotals
	} from '$lib/utils/analytics';
	import {
		PAYMENT_METHOD_LABELS,
		ROLE_META,
		formatCurrency,
		formatDate,
		formatShortCurrency,
		getInitials,
		quarterFromDate
	} from '$lib/utils/format';
	import { downloadTextFile } from '$lib/utils/resilience';
	import { expensesToSafeCsv, sanitizeCsvCell } from '$lib/utils/security';
	import type { ChartViewType, PaymentMethod } from '$lib/types';
	import Logo from '$lib/components/Logo.svelte';
	import FlexibleExpenseChart from '$lib/components/FlexibleExpenseChart.svelte';
	import QuarterComparisonChart from '$lib/components/QuarterComparisonChart.svelte';
	import {
		Search,
		SlidersHorizontal,
		Download,
		Printer,
		RotateCcw,
		Save,
		Sun,
		Moon,
		LayoutGrid,
		TrendingUp,
		TrendingDown,
		BarChart3,
		Table2,
		Layers,
		FileJson,
		Lock
	} from 'lucide-svelte';

	type PanelKey =
		| 'kpis'
		| 'comparisons'
		| 'main_chart'
		| 'quarters'
		| 'categories'
		| 'contributors'
		| 'methods'
		| 'merchants'
		| 'weekdays'
		| 'raw_data';

	type DisplayMode = 'both' | 'chart' | 'data';

	const prefsKey = $derived(
		`logismos_analytics_studio_prefs_v2_${(workspace.profile?.email ?? 'default').toLowerCase()}`
	);
	const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
	const FILTER_METHODS: PaymentMethod[] = ['credit_card', 'debit_card', 'cash', 'upi', 'bank_transfer', 'wallet', 'other'];

	const ALL_PANELS: Array<{ key: PanelKey; label: string }> = [
		{ key: 'kpis', label: 'KPI Summary' },
		{ key: 'comparisons', label: 'Period Comparisons' },
		{ key: 'main_chart', label: 'Flexible Graph' },
		{ key: 'quarters', label: 'Quarter YoY' },
		{ key: 'categories', label: 'Categories' },
		{ key: 'contributors', label: 'Contributors' },
		{ key: 'methods', label: 'Payment Methods' },
		{ key: 'merchants', label: 'Top Vendors' },
		{ key: 'weekdays', label: 'Weekday Pattern' },
		{ key: 'raw_data', label: 'Source Data Table' }
	];

	const DEFAULT_PANELS: Record<PanelKey, boolean> = {
		kpis: true,
		comparisons: true,
		main_chart: true,
		quarters: true,
		categories: true,
		contributors: true,
		methods: true,
		merchants: false,
		weekdays: true,
		raw_data: false
	};

	let reportTitle = $state('Custom Analytics Studio');
	let search = $state('');
	let category = $state('all');
	let contributor = $state('all');
	let paymentMethod = $state('all');
	let recurring = $state<'all' | 'recurring' | 'one_time'>('all');
	let selectedYear = $state<string>('all');
	let selectedMonth = $state<string>('all');
	let selectedQuarter = $state<string>('all');
	let dateFrom = $state('');
	let dateTo = $state('');
	let chartType = $state<ChartViewType>('bar');
	let displayMode = $state<DisplayMode>('both');
	let showControls = $state(true);
	let panels = $state<Record<PanelKey, boolean>>({ ...DEFAULT_PANELS });
	let prefsLoaded = $state(false);

	$effect(() => {
		if (workspace.initialized && !workspace.isAuthenticated) {
			void goto('/login?next=%2Fanalytics-studio', { replace: true });
		}
	});

	$effect(() => {
		if (!browser || !workspace.initialized || prefsLoaded) return;
		prefsLoaded = true;
		try {
			const raw = localStorage.getItem(prefsKey);
			if (!raw) return;
			const saved = JSON.parse(raw) as Partial<{
				reportTitle: string;
				chartType: ChartViewType;
				displayMode: DisplayMode;
				panels: Partial<Record<PanelKey, boolean>>;
			}>;
			if (saved.reportTitle) reportTitle = saved.reportTitle;
			if (saved.chartType) chartType = saved.chartType;
			if (saved.displayMode) displayMode = saved.displayMode;
			if (saved.panels) panels = { ...DEFAULT_PANELS, ...saved.panels };
		} catch {
			// Ignore malformed cached layout
		}
	});

	function saveLayout() {
		if (!browser) return;
		localStorage.setItem(
			prefsKey,
			JSON.stringify({ reportTitle, chartType, displayMode, panels })
		);
		toastStore.success('Analytics layout saved', 'Your panels, chart type, and view mode will reload automatically.');
	}

	function resetAll() {
		reportTitle = 'Custom Analytics Studio';
		search = '';
		category = 'all';
		contributor = 'all';
		paymentMethod = 'all';
		recurring = 'all';
		selectedYear = 'all';
		selectedMonth = 'all';
		selectedQuarter = 'all';
		dateFrom = '';
		dateTo = '';
		chartType = 'bar';
		displayMode = 'both';
		panels = { ...DEFAULT_PANELS };
		if (browser) localStorage.removeItem(prefsKey);
		toastStore.info('Analytics studio reset to defaults');
	}

	function pad(n: number) {
		return String(n).padStart(2, '0');
	}

	const availableYears = $derived.by(() => {
		const years = new Set<string>([String(new Date().getFullYear()), String(new Date().getFullYear() - 1)]);
		for (const exp of workspace.activeExpenses) {
			if (exp.expense_date.length >= 4) years.add(exp.expense_date.slice(0, 4));
		}
		return Array.from(years).sort((a, b) => b.localeCompare(a));
	});

	const monthCounts = $derived.by(() => {
		const counts = Array.from({ length: 12 }, () => 0);
		for (const exp of workspace.activeExpenses) {
			if (selectedYear !== 'all' && exp.expense_date.slice(0, 4) !== selectedYear) continue;
			const mIdx = Number(exp.expense_date.slice(5, 7)) - 1;
			if (mIdx >= 0 && mIdx < 12) counts[mIdx] += 1;
		}
		return counts;
	});

	const contributorOptions = $derived(
		Array.from(new Set(workspace.activeExpenses.map((e) => e.contributor_name))).sort()
	);

	const filtered = $derived.by(() => {
		const q = search.trim().toLowerCase();
		return workspace.activeExpenses
			.filter((exp) => {
				if (category !== 'all' && exp.category_name !== category) return false;
				if (contributor !== 'all' && exp.contributor_name !== contributor) return false;
				if (paymentMethod !== 'all' && exp.payment_method !== paymentMethod) return false;
				if (recurring === 'recurring' && !exp.is_recurring) return false;
				if (recurring === 'one_time' && exp.is_recurring) return false;
				if (selectedYear !== 'all' && exp.expense_date.slice(0, 4) !== selectedYear) return false;
				if (selectedMonth !== 'all' && exp.expense_date.slice(5, 7) !== selectedMonth) return false;
				if (selectedQuarter !== 'all' && String(quarterFromDate(exp.expense_date)) !== selectedQuarter) return false;
				if (dateFrom && exp.expense_date < dateFrom) return false;
				if (dateTo && exp.expense_date > dateTo) return false;
				if (q) {
					const text = `${exp.title} ${exp.merchant} ${exp.category_name} ${exp.contributor_name}`.toLowerCase();
					if (!text.includes(q)) return false;
				}
				return true;
			})
			.sort((a, b) => b.expense_date.localeCompare(a.expense_date));
	});

	const totalAmount = $derived(filtered.reduce((s, e) => s + e.amount, 0));
	const avgAmount = $derived(filtered.length > 0 ? totalAmount / filtered.length : 0);
	const maxAmount = $derived(filtered.length > 0 ? Math.max(...filtered.map((e) => e.amount)) : 0);
	const recurringTotal = $derived(filtered.filter((e) => e.is_recurring).reduce((s, e) => s + e.amount, 0));

	const comparisons = $derived(computePeriodComparisons(workspace.activeExpenses));
	const comparisonYear = $derived(selectedYear !== 'all' ? Number(selectedYear) : new Date().getFullYear());
	const quarterlyData = $derived(computeQuarterlyComparison(workspace.activeExpenses, comparisonYear));
	const trendPoints = $derived(computeMonthlyTrend(filtered, 6));
	const categorySlices = $derived(computeCategoryBreakdown(filtered, workspace.categories));
	const contributors = $derived(computeContributorTotals(filtered, workspace.familyMembers));
	const maxContrib = $derived(Math.max(...contributors.map((c) => c.total), 1));
	const merchants = $derived(computeTopMerchants(filtered, 8));
	const maxMerchant = $derived(Math.max(...merchants.map((m) => m.total), 1));
	const weekdayTotals = $derived(computeWeekdayTotals(filtered));
	const maxWeekday = $derived(Math.max(...weekdayTotals.map((w) => w.total), 1));

	const methodBreakdown = $derived.by(() => {
		const map = new Map<PaymentMethod, { total: number; count: number }>();
		for (const exp of filtered) {
			const entry = map.get(exp.payment_method) ?? { total: 0, count: 0 };
			entry.total = Math.round((entry.total + exp.amount) * 100) / 100;
			entry.count += 1;
			map.set(exp.payment_method, entry);
		}
		return Array.from(map.entries())
			.map(([method, stats]) => ({
				method,
				label: PAYMENT_METHOD_LABELS[method],
				...stats,
				pct: totalAmount > 0 ? Math.round((stats.total / totalAmount) * 1000) / 10 : 0
			}))
			.sort((a, b) => b.total - a.total);
	});
	const maxMethod = $derived(Math.max(...methodBreakdown.map((m) => m.total), 1));

	function exportAnalyticsCsv() {
		const lines: string[] = [
			['Section', 'Label', 'Total', 'Count', 'Share %'].map(sanitizeCsvCell).join(',')
		];
		for (const c of categorySlices) {
			lines.push(['Category', c.name, c.total.toFixed(2), c.count, `${c.percentage}%`].map(sanitizeCsvCell).join(','));
		}
		for (const m of contributors) {
			lines.push(['Contributor', m.name, m.total.toFixed(2), m.count, `${m.percentage}%`].map(sanitizeCsvCell).join(','));
		}
		for (const pm of methodBreakdown) {
			lines.push(['Payment Method', pm.label, pm.total.toFixed(2), pm.count, `${pm.pct}%`].map(sanitizeCsvCell).join(','));
		}
		for (const q of quarterlyData) {
			lines.push([`Quarter ${comparisonYear}`, q.quarter, q.currentYear.toFixed(2), '', q.deltaPct !== null ? `${q.deltaPct}%` : ''].map(sanitizeCsvCell).join(','));
		}
		downloadTextFile(`logismos-analytics-summary-${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
		toastStore.success('Analytics summary CSV exported');
	}

	function exportRawCsv() {
		downloadTextFile(`logismos-analytics-rows-${new Date().toISOString().slice(0, 10)}.csv`, expensesToSafeCsv(filtered), 'text/csv;charset=utf-8');
		toastStore.success('Filtered rows CSV exported', `${filtered.length} record(s)`);
	}

	function exportAnalyticsJson() {
		const payload = {
			title: reportTitle,
			exported_at: new Date().toISOString(),
			role: workspace.role,
			filters: { selectedYear, selectedQuarter, selectedMonth, category, contributor, paymentMethod, recurring, dateFrom, dateTo },
			totals: { totalAmount, count: filtered.length, avgAmount, maxAmount, recurringTotal },
			comparisons,
			quarterly: quarterlyData,
			categories: categorySlices,
			contributors,
			payment_methods: methodBreakdown,
			top_vendors: merchants,
			weekdays: weekdayTotals
		};
		downloadTextFile(`logismos-analytics-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(payload, null, 2), 'application/json');
		toastStore.success('Analytics JSON exported');
	}

	function toggleTheme() {
		const isDark = document.documentElement.classList.contains('dark');
		workspace.setTheme(isDark ? 'light' : 'dark');
	}

	const showCharts = $derived(displayMode === 'both' || displayMode === 'chart');
	const showTables = $derived(displayMode === 'both' || displayMode === 'data');
</script>

<svelte:head>
	<title>{reportTitle} — Logismos</title>
</svelte:head>

{#if workspace.initialized && workspace.isAuthenticated && !workspace.canViewCustomTools}
	<div class="flex min-h-screen items-center justify-center bg-[var(--bg)] p-6">
		<div class="card max-w-md p-8 text-center">
			<Lock class="mx-auto h-8 w-8 text-[var(--fg-subtle)]" />
			<h1 class="mt-3 text-lg font-semibold text-[var(--fg)]">Restricted View</h1>
			<p class="mt-1.5 text-sm text-[var(--fg-muted)]">
				Custom Analytics Studio is available to Admin and Home Members. Guests have read-only summary access.
			</p>
			<a href="/dashboard" class="btn-primary mt-5">Back to Dashboard</a>
		</div>
	</div>
{:else}
<div class="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
	<!-- Full-Width Top Bar -->
	<header class="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)]/95 px-4 backdrop-blur-md sm:px-6">
		<div class="flex items-center gap-3">
			<Logo size={28} />
			<span class="hidden rounded-full border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--fg-muted)] sm:inline">
				{ROLE_META[workspace.role].label} Studio
			</span>
		</div>

		<div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
			<!-- Display Mode: Chart / Data / Both -->
			<div class="hidden rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] p-0.5 text-[11px] font-medium md:inline-flex">
				<button type="button" class="inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition {displayMode === 'chart' ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs' : 'text-[var(--fg-subtle)]'}" onclick={() => (displayMode = 'chart')}>
					<BarChart3 class="h-3.5 w-3.5" /> Charts
				</button>
				<button type="button" class="inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition {displayMode === 'data' ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs' : 'text-[var(--fg-subtle)]'}" onclick={() => (displayMode = 'data')}>
					<Table2 class="h-3.5 w-3.5" /> Data
				</button>
				<button type="button" class="inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition {displayMode === 'both' ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs' : 'text-[var(--fg-subtle)]'}" onclick={() => (displayMode = 'both')}>
					<Layers class="h-3.5 w-3.5" /> Both
				</button>
			</div>

			<button type="button" class="btn-ghost p-2" aria-label="Toggle theme" onclick={toggleTheme}>
				<Sun class="hidden h-4 w-4 dark:block" />
				<Moon class="block h-4 w-4 dark:hidden" />
			</button>
			<button type="button" class="btn-secondary px-3 py-1.5 text-xs" onclick={() => (showControls = !showControls)}>
				<SlidersHorizontal class="h-3.5 w-3.5" />
				<span class="hidden sm:inline">{showControls ? 'Hide Controls' : 'Customize'}</span>
			</button>
			<button type="button" class="btn-secondary px-3 py-1.5 text-xs" onclick={saveLayout}>
				<Save class="h-3.5 w-3.5" />
				<span class="hidden sm:inline">Save</span>
			</button>
			<button type="button" class="btn-secondary px-3 py-1.5 text-xs" onclick={exportAnalyticsCsv} title="Export summarized analytics tables as CSV">
				<Download class="h-3.5 w-3.5" />
				CSV
			</button>
			<button type="button" class="btn-secondary px-3 py-1.5 text-xs" onclick={exportAnalyticsJson} title="Export full chart datasets as JSON">
				<FileJson class="h-3.5 w-3.5" />
				JSON
			</button>
			<button type="button" class="btn-primary px-3 py-1.5 text-xs" onclick={() => window.print()}>
				<Printer class="h-3.5 w-3.5" />
				PDF
			</button>
		</div>
	</header>

	<main class="mx-auto max-w-[1440px] space-y-5 px-4 py-6 sm:px-6">
		<!-- Editable Title -->
		<div class="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
			<div>
				<input
					type="text"
					bind:value={reportTitle}
					aria-label="Analytics report title"
					class="w-full max-w-lg rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-2xl font-semibold tracking-tight text-[var(--fg)] transition hover:border-[var(--border)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none"
				/>
				<p class="mt-0.5 px-1 text-xs text-[var(--fg-subtle)]">
					{filtered.length} matching records · Authorized {ROLE_META[workspace.role].label} analytics
				</p>
			</div>
			<button type="button" class="no-print btn-ghost self-start text-xs sm:self-auto" onclick={exportRawCsv}>
				<Download class="h-3.5 w-3.5" /> Export raw filtered rows (CSV)
			</button>
		</div>

		<!-- Customization Panel -->
		{#if showControls}
			<div class="no-print card space-y-4 p-5">
				<!-- Year & Quarter -->
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex flex-wrap items-center gap-1.5">
						<span class="mr-1 text-[11px] font-semibold text-[var(--fg-subtle)] uppercase">Year</span>
						<button type="button" class="rounded-full border px-3 py-1 text-xs font-medium transition {selectedYear === 'all' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)]'}" onclick={() => (selectedYear = 'all')}>
							All Years
						</button>
						{#each availableYears as yr (yr)}
							<button type="button" class="rounded-full border px-3 py-1 text-xs font-medium tabular-nums transition {selectedYear === yr ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)]'}" onclick={() => (selectedYear = yr)}>
								{yr}
							</button>
						{/each}
						<span class="mx-1 h-4 w-px bg-[var(--border)]"></span>
						<span class="mr-1 text-[11px] font-semibold text-[var(--fg-subtle)] uppercase">Quarter</span>
						{#each ['1', '2', '3', '4'] as q (q)}
							<button type="button" class="rounded-full border px-2.5 py-1 text-xs font-medium transition {selectedQuarter === q ? 'border-[var(--info)] bg-[var(--info-soft)] text-[var(--info)]' : 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)]'}" onclick={() => { selectedQuarter = selectedQuarter === q ? 'all' : q; selectedMonth = 'all'; }}>
								Q{q}
							</button>
						{/each}
					</div>
					<button type="button" class="btn-ghost text-xs" onclick={resetAll}>
						<RotateCcw class="h-3.5 w-3.5" /> Reset
					</button>
				</div>

				<!-- Individual Month Pills -->
				<div class="grid grid-cols-4 gap-1.5 sm:grid-cols-7 lg:grid-cols-13">
					<button type="button" class="flex flex-col items-center rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition {selectedMonth === 'all' && selectedQuarter === 'all' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)]'}" onclick={() => (selectedMonth = 'all')}>
						<span>All</span>
						<span class="text-[9px] font-normal text-[var(--fg-subtle)]">Months</span>
					</button>
					{#each MONTH_NAMES as mLabel, idx (mLabel)}
						{@const mCode = pad(idx + 1)}
						<button type="button" class="flex flex-col items-center rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition {selectedMonth === mCode ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : monthCounts[idx] > 0 ? 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--fg)]' : 'border-[var(--border)] bg-[var(--bg-subtle)]/60 text-[var(--fg-subtle)]'}" onclick={() => { selectedMonth = selectedMonth === mCode ? 'all' : mCode; selectedQuarter = 'all'; }}>
							<span>{mLabel}</span>
							<span class="text-[9px] font-normal tabular-nums text-[var(--fg-subtle)]">{monthCounts[idx] || '—'}</span>
						</button>
					{/each}
				</div>

				<!-- Filters -->
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
					<div class="relative sm:col-span-2">
						<Search class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--fg-subtle)]" />
						<input type="search" class="input-field pl-10" placeholder="Search expenses, vendor, contributor…" bind:value={search} aria-label="Search analytics data" />
					</div>
					<select class="input-field" bind:value={category} aria-label="Category filter">
						<option value="all">All categories</option>
						{#each workspace.categories as cat (cat.id)}
							<option value={cat.name}>{cat.name}</option>
						{/each}
					</select>
					<select class="input-field" bind:value={contributor} aria-label="Contributor filter">
						<option value="all">All contributors</option>
						{#each contributorOptions as person}
							<option value={person}>{person}</option>
						{/each}
					</select>
					<select class="input-field" bind:value={paymentMethod} aria-label="Payment method filter">
						<option value="all">All methods</option>
						{#each FILTER_METHODS as m}
							<option value={m}>{PAYMENT_METHOD_LABELS[m]}</option>
						{/each}
					</select>
					<select class="input-field" bind:value={recurring} aria-label="Recurring filter">
						<option value="all">All types</option>
						<option value="recurring">Regular bills</option>
						<option value="one_time">One-time</option>
					</select>
					<div class="grid grid-cols-3 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] p-0.5 text-[11px] font-medium md:hidden">
						<button type="button" class="rounded py-1 {displayMode === 'chart' ? 'bg-[var(--surface)] text-[var(--fg)]' : 'text-[var(--fg-subtle)]'}" onclick={() => (displayMode = 'chart')}>Chart</button>
						<button type="button" class="rounded py-1 {displayMode === 'data' ? 'bg-[var(--surface)] text-[var(--fg)]' : 'text-[var(--fg-subtle)]'}" onclick={() => (displayMode = 'data')}>Data</button>
						<button type="button" class="rounded py-1 {displayMode === 'both' ? 'bg-[var(--surface)] text-[var(--fg)]' : 'text-[var(--fg-subtle)]'}" onclick={() => (displayMode = 'both')}>Both</button>
					</div>
				</div>

				<!-- Show / Hide Panels -->
				<div class="border-t border-[var(--border)] pt-3">
					<p class="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-muted)]">
						<LayoutGrid class="h-3.5 w-3.5" />
						Toggle Analytics Panels & Views
					</p>
					<div class="flex flex-wrap gap-2">
						{#each ALL_PANELS as p (p.key)}
							<label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition {panels[p.key] ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--fg)]' : 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-subtle)]'}">
								<input type="checkbox" class="h-3.5 w-3.5 accent-[var(--accent)]" bind:checked={panels[p.key]} />
								{p.label}
							</label>
						{/each}
					</div>
				</div>
			</div>
		{/if}

		<!-- KPI Summary -->
		{#if panels.kpis}
			<div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
				<div class="card p-4">
					<p class="text-xs text-[var(--fg-subtle)]">Filtered Total</p>
					<p class="mt-1.5 text-2xl font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(totalAmount, workspace.currency)}</p>
				</div>
				<div class="card p-4">
					<p class="text-xs text-[var(--fg-subtle)]">Average Entry</p>
					<p class="mt-1.5 text-2xl font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(avgAmount, workspace.currency)}</p>
				</div>
				<div class="card p-4">
					<p class="text-xs text-[var(--fg-subtle)]">Largest Expense</p>
					<p class="mt-1.5 text-2xl font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(maxAmount, workspace.currency)}</p>
				</div>
				<div class="card p-4">
					<p class="text-xs text-[var(--fg-subtle)]">Recurring Bills Total</p>
					<p class="mt-1.5 text-2xl font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(recurringTotal, workspace.currency)}</p>
				</div>
			</div>
		{/if}

		<!-- Period Comparisons -->
		{#if panels.comparisons}
			<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
				{#each [comparisons.month, comparisons.quarter, comparisons.year] as comp (comp.label)}
					<div class="card p-5">
						<p class="text-xs font-medium text-[var(--fg-subtle)]">{comp.label}</p>
						<div class="mt-2 flex items-baseline justify-between gap-2">
							<span class="text-xl font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(comp.currentTotal, workspace.currency)}</span>
							{#if comp.deltaPct !== null}
								<span class="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums" style={comp.deltaAmount > 0 ? 'background: var(--danger-soft); color: var(--danger);' : 'background: var(--success-soft); color: var(--success);'}>
									{#if comp.deltaAmount > 0}<TrendingUp class="h-3 w-3" />+{comp.deltaPct}%{:else}<TrendingDown class="h-3 w-3" />{comp.deltaPct}%{/if}
								</span>
							{/if}
						</div>
						<p class="mt-1 text-xs text-[var(--fg-subtle)] tabular-nums">{comp.previousLabel}: {formatCurrency(comp.previousTotal, workspace.currency)}</p>
					</div>
				{/each}
			</div>
		{/if}

		<!-- Main Flexible Graph & Quarterly YoY -->
		<div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
			{#if panels.main_chart}
				<div class="card p-5 sm:p-6 {panels.quarters ? 'lg:col-span-7' : 'lg:col-span-12'}">
					<h2 class="mb-3 text-sm font-semibold text-[var(--fg)]">Flexible Graph View</h2>
					{#if showCharts}
						<FlexibleExpenseChart
							monthlyPoints={trendPoints}
							{categorySlices}
							currency={workspace.currency}
							budget={workspace.profile?.monthly_budget ?? 0}
							defaultType={chartType}
						/>
					{/if}
					{#if showTables}
						<div class="mt-4 overflow-x-auto border-t border-[var(--border)] pt-3">
							<table class="w-full text-left text-xs">
								<thead class="text-[var(--fg-subtle)] uppercase">
									<tr>
										<th class="py-1.5">Month</th>
										<th class="py-1.5 text-right">Records</th>
										<th class="py-1.5 text-right">Total</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-[var(--border)]">
									{#each trendPoints as pt (pt.monthKey)}
										<tr>
											<td class="py-1.5 font-medium text-[var(--fg)]">{pt.monthKey}</td>
											<td class="py-1.5 text-right text-[var(--fg-muted)] tabular-nums">{pt.count}</td>
											<td class="py-1.5 text-right font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(pt.total, workspace.currency)}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				</div>
			{/if}

			{#if panels.quarters}
				<div class="card p-5 sm:p-6 {panels.main_chart ? 'lg:col-span-5' : 'lg:col-span-12'}">
					<h2 class="mb-1 text-sm font-semibold text-[var(--fg)]">Quarterly Spend ({comparisonYear} vs {comparisonYear - 1})</h2>
					<p class="mb-4 text-xs text-[var(--fg-subtle)]">Track increases quarter by quarter</p>
					{#if showCharts}
						<QuarterComparisonChart data={quarterlyData} currency={workspace.currency} currentYear={comparisonYear} />
					{/if}
					{#if showTables}
						<div class="mt-4 overflow-x-auto border-t border-[var(--border)] pt-3">
							<table class="w-full text-left text-xs">
								<thead class="text-[var(--fg-subtle)] uppercase">
									<tr>
										<th class="py-1.5">Qtr</th>
										<th class="py-1.5 text-right">{comparisonYear - 1}</th>
										<th class="py-1.5 text-right">{comparisonYear}</th>
										<th class="py-1.5 text-right">Change</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-[var(--border)]">
									{#each quarterlyData as q (q.quarter)}
										<tr>
											<td class="py-1.5 font-semibold text-[var(--fg)]">{q.quarter}</td>
											<td class="py-1.5 text-right text-[var(--fg-muted)] tabular-nums">{formatCurrency(q.previousYear, workspace.currency)}</td>
											<td class="py-1.5 text-right font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(q.currentYear, workspace.currency)}</td>
											<td class="py-1.5 text-right font-semibold tabular-nums" style={q.deltaPct !== null && q.deltaPct > 0 ? 'color: var(--danger);' : 'color: var(--success);'}>
												{q.deltaPct !== null ? `${q.deltaPct > 0 ? '+' : ''}${q.deltaPct}%` : '—'}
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

		<!-- Secondary Customizable Breakdown Panels -->
		<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
			{#if panels.categories}
				<div class="card p-5 sm:p-6">
					<h2 class="mb-3 text-sm font-semibold text-[var(--fg)]">Category Breakdown</h2>
					{#if showCharts}
						<div class="space-y-2.5">
							{#each categorySlices as slice (slice.name)}
								<div>
									<div class="mb-1 flex items-center justify-between text-xs">
										<span class="font-medium text-[var(--fg)]">{slice.name}</span>
										<span class="tabular-nums text-[var(--fg-muted)]">
											<strong class="text-[var(--fg)]">{formatCurrency(slice.total, workspace.currency)}</strong> · {slice.percentage}%
										</span>
									</div>
									<div class="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
										<div class="h-full rounded-full" style="width: {Math.max(3, slice.percentage)}%; background-color: {slice.color};"></div>
									</div>
								</div>
							{/each}
						</div>
					{/if}
					{#if showTables}
						<div class="mt-4 overflow-x-auto border-t border-[var(--border)] pt-3">
							<table class="w-full text-left text-xs">
								<tbody class="divide-y divide-[var(--border)]">
									{#each categorySlices as slice (slice.name)}
										<tr>
											<td class="py-1.5 font-medium text-[var(--fg)]">{slice.name}</td>
											<td class="py-1.5 text-right text-[var(--fg-muted)]">{slice.count}x</td>
											<td class="py-1.5 text-right font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(slice.total, workspace.currency)}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				</div>
			{/if}

			{#if panels.contributors}
				<div class="card p-5 sm:p-6">
					<h2 class="mb-3 text-sm font-semibold text-[var(--fg)]">Family Contributor Breakdown</h2>
					{#if showCharts}
						<div class="space-y-3">
							{#each contributors as person (person.name)}
								<div>
									<div class="mb-1 flex items-center justify-between text-xs">
										<span class="inline-flex items-center gap-2 font-medium text-[var(--fg)]">
											<span class="flex h-5.5 w-5.5 items-center justify-center rounded-full text-[9px] font-bold text-white" style="background-color: {person.color};">{getInitials(person.name)}</span>
											{person.name}
										</span>
										<span class="tabular-nums text-[var(--fg-muted)]">
											<strong class="text-[var(--fg)]">{formatCurrency(person.total, workspace.currency)}</strong> · {person.percentage}%
										</span>
									</div>
									<div class="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
										<div class="h-full rounded-full" style="width: {Math.max(4, (person.total / maxContrib) * 100)}%; background-color: {person.color};"></div>
									</div>
								</div>
							{/each}
						</div>
					{/if}
					{#if showTables}
						<div class="mt-4 overflow-x-auto border-t border-[var(--border)] pt-3">
							<table class="w-full text-left text-xs">
								<tbody class="divide-y divide-[var(--border)]">
									{#each contributors as person (person.name)}
										<tr>
											<td class="py-1.5 font-medium text-[var(--fg)]">{person.name}</td>
											<td class="py-1.5 text-right text-[var(--fg-muted)]">{person.count}x</td>
											<td class="py-1.5 text-right font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(person.total, workspace.currency)}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				</div>
			{/if}

			{#if panels.methods}
				<div class="card p-5 sm:p-6">
					<h2 class="mb-3 text-sm font-semibold text-[var(--fg)]">Payment Method Mix</h2>
					{#if showCharts}
						<div class="space-y-2.5">
							{#each methodBreakdown as pm (pm.method)}
								<div>
									<div class="mb-1 flex items-center justify-between text-xs">
										<span class="font-medium text-[var(--fg)]">{pm.label}</span>
										<span class="tabular-nums text-[var(--fg-muted)]">
											<strong class="text-[var(--fg)]">{formatCurrency(pm.total, workspace.currency)}</strong> · {pm.pct}%
										</span>
									</div>
									<div class="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
										<div class="h-full rounded-full bg-[var(--info)]" style="width: {Math.max(4, (pm.total / maxMethod) * 100)}%;"></div>
									</div>
								</div>
							{/each}
						</div>
					{/if}
					{#if showTables}
						<div class="mt-4 overflow-x-auto border-t border-[var(--border)] pt-3">
							<table class="w-full text-left text-xs">
								<tbody class="divide-y divide-[var(--border)]">
									{#each methodBreakdown as pm (pm.method)}
										<tr>
											<td class="py-1.5 font-medium text-[var(--fg)]">{pm.label}</td>
											<td class="py-1.5 text-right text-[var(--fg-muted)]">{pm.count}x</td>
											<td class="py-1.5 text-right font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(pm.total, workspace.currency)}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				</div>
			{/if}

			{#if panels.weekdays}
				<div class="card p-5 sm:p-6">
					<h2 class="mb-3 text-sm font-semibold text-[var(--fg)]">Weekday Spending Pattern</h2>
					{#if showCharts}
						<div class="flex h-40 items-end justify-between gap-2 pt-3">
							{#each weekdayTotals as w (w.day)}
								<div class="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
									<span class="text-[10px] font-medium text-[var(--fg-subtle)] tabular-nums">
										{w.total > 0 ? formatShortCurrency(w.total, workspace.currency) : ''}
									</span>
									<div class="flex w-full flex-1 items-end">
										<div class="w-full rounded-t-md bg-[var(--accent)]/85 transition-all" style="height: {Math.max(w.total > 0 ? 6 : 2, (w.total / maxWeekday) * 100)}%;"></div>
									</div>
									<span class="text-[11px] font-medium text-[var(--fg-muted)]">{w.day}</span>
								</div>
							{/each}
						</div>
					{/if}
					{#if showTables}
						<div class="mt-4 overflow-x-auto border-t border-[var(--border)] pt-3">
							<table class="w-full text-left text-xs">
								<tbody class="divide-y divide-[var(--border)]">
									{#each weekdayTotals as w (w.day)}
										<tr>
											<td class="py-1.5 font-medium text-[var(--fg)]">{w.day}</td>
											<td class="py-1.5 text-right text-[var(--fg-muted)]">{w.count}x</td>
											<td class="py-1.5 text-right font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(w.total, workspace.currency)}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				</div>
			{/if}

			{#if panels.merchants}
				<div class="card p-5 sm:p-6 lg:col-span-2">
					<h2 class="mb-3 text-sm font-semibold text-[var(--fg)]">Top Vendors / Bills</h2>
					<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
						{#each merchants as item (item.merchant)}
							<div>
								<div class="mb-1 flex items-center justify-between text-xs">
									<span class="truncate font-medium text-[var(--fg)]">{item.merchant}</span>
									<span class="tabular-nums text-[var(--fg-muted)]">
										<strong class="text-[var(--fg)]">{formatCurrency(item.total, workspace.currency)}</strong> · {item.count}x
									</span>
								</div>
								<div class="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
									<div class="h-full rounded-full bg-[var(--accent)]" style="width: {Math.max(4, (item.total / maxMerchant) * 100)}%;"></div>
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}
		</div>

		<!-- Source Data Table -->
		{#if panels.raw_data}
			<section class="card overflow-hidden">
				<div class="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
					<h2 class="text-sm font-semibold text-[var(--fg)]">Source Expense Data ({filtered.length})</h2>
					<button type="button" class="btn-secondary px-3 py-1 text-xs" onclick={exportRawCsv}>
						<Download class="h-3.5 w-3.5" /> Export Rows
					</button>
				</div>
				<div class="overflow-x-auto">
					<table class="w-full text-left text-xs">
						<thead class="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-subtle)] uppercase">
							<tr>
								<th class="px-4 py-2.5">Date</th>
								<th class="px-4 py-2.5">Expense</th>
								<th class="px-4 py-2.5">Category</th>
								<th class="px-4 py-2.5">Contributor</th>
								<th class="px-4 py-2.5">Method</th>
								<th class="px-4 py-2.5 text-right">Amount</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-[var(--border)]">
							{#each filtered as exp (exp.id)}
								<tr>
									<td class="px-4 py-2.5 tabular-nums text-[var(--fg-muted)]">{formatDate(exp.expense_date)}</td>
									<td class="px-4 py-2.5 font-medium text-[var(--fg)]">{exp.title}</td>
									<td class="px-4 py-2.5 text-[var(--fg-muted)]">{exp.category_name}</td>
									<td class="px-4 py-2.5 text-[var(--fg-muted)]">{exp.contributor_name}</td>
									<td class="px-4 py-2.5 text-[var(--fg-muted)]">{PAYMENT_METHOD_LABELS[exp.payment_method]}</td>
									<td class="px-4 py-2.5 text-right font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(exp.amount, exp.currency)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</section>
		{/if}
	</main>
</div>
{/if}
