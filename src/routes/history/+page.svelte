<script lang="ts">
	import { browser } from '$app/env';
	import { goto } from '$app/navigation';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toastStore } from '$lib/stores/toast.svelte';
	import {
		FREQUENCY_LABELS,
		PAYMENT_METHOD_LABELS,
		ROLE_META,
		VISIBILITY_LABELS,
		formatCurrency,
		formatDate,
		getInitials,
		monthKeyFromDate,
		quarterFromDate
	} from '$lib/utils/format';
	import { downloadTextFile } from '$lib/utils/resilience';
	import { expensesToSafeCsv } from '$lib/utils/security';
	import type { Expense, PaymentMethod } from '$lib/types';
	import Logo from '$lib/components/Logo.svelte';
	import {
		Search,
		SlidersHorizontal,
		Download,
		Printer,
		RotateCcw,
		Columns3,
		Layers,
		CheckCircle2,
		Clock,
		Repeat,
		Lock,
		Sun,
		Moon,
		Save
	} from 'lucide-svelte';

	type ColumnKey =
		| 'date'
		| 'title'
		| 'category'
		| 'contributor'
		| 'method'
		| 'vendor'
		| 'type'
		| 'updates'
		| 'status'
		| 'visibility'
		| 'notes'
		| 'amount';

	type GroupMode = 'none' | 'month' | 'quarter' | 'category' | 'contributor' | 'method';
	type Density = 'compact' | 'comfortable' | 'spacious';
	type SortMode = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc' | 'title_asc' | 'contributor_asc';
	type DatePreset = 'all' | 'this_month' | 'last_month' | 'this_quarter' | 'this_year' | 'last_year' | 'custom';

	const prefsKey = $derived(
		`logismos_custom_history_prefs_v2_${(workspace.profile?.email ?? 'default').toLowerCase()}`
	);

	const ALL_COLUMNS: Array<{ key: ColumnKey; label: string }> = [
		{ key: 'date', label: 'Date' },
		{ key: 'title', label: 'Expense' },
		{ key: 'category', label: 'Category' },
		{ key: 'contributor', label: 'Contributor' },
		{ key: 'method', label: 'Paid Via' },
		{ key: 'vendor', label: 'Vendor' },
		{ key: 'type', label: 'Type' },
		{ key: 'updates', label: 'Updates (Paid?)' },
		{ key: 'status', label: 'Status' },
		{ key: 'visibility', label: 'Visibility' },
		{ key: 'notes', label: 'Notes' },
		{ key: 'amount', label: 'Amount' }
	];

	const DEFAULT_COLUMNS: Record<ColumnKey, boolean> = {
		date: true,
		title: true,
		category: true,
		contributor: true,
		method: true,
		vendor: false,
		type: true,
		updates: true,
		status: false,
		visibility: false,
		notes: false,
		amount: true
	};

	const FILTER_METHODS: PaymentMethod[] = ['credit_card', 'debit_card', 'cash', 'upi', 'bank_transfer', 'wallet', 'other'];

	const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

	let reportTitle = $state('Custom Expense History');
	let search = $state('');
	let category = $state('all');
	let contributor = $state('all');
	let paymentMethod = $state('all');
	let recurring = $state<'all' | 'recurring' | 'one_time'>('all');
	let paidState = $state<'all' | 'paid' | 'unpaid'>('all');
	let selectedYear = $state<string>('all'); // 'all' or '2026', '2025', ...
	let selectedMonth = $state<string>('all'); // 'all' or '01'..'12'
	let selectedQuarter = $state<string>('all'); // 'all' or '1'..'4'
	let datePreset = $state<DatePreset>('all');
	let dateFrom = $state('');
	let dateTo = $state('');
	let sortBy = $state<SortMode>('date_desc');
	let groupBy = $state<GroupMode>('month');
	let density = $state<Density>('comfortable');
	let showControls = $state(true);
	let visibleCols = $state<Record<ColumnKey, boolean>>({ ...DEFAULT_COLUMNS });
	let prefsLoaded = $state(false);

	// Guard unauthenticated access
	$effect(() => {
		if (workspace.initialized && !workspace.isAuthenticated) {
			void goto('/login?next=%2Fhistory', { replace: true });
		}
	});

	// Load saved per-user view preferences
	$effect(() => {
		if (!browser || !workspace.initialized || prefsLoaded) return;
		prefsLoaded = true;
		try {
			const raw = localStorage.getItem(prefsKey);
			if (!raw) return;
			const saved = JSON.parse(raw) as Partial<{
				reportTitle: string;
				groupBy: GroupMode;
				density: Density;
				sortBy: SortMode;
				visibleCols: Partial<Record<ColumnKey, boolean>>;
				datePreset: DatePreset;
			}>;
			if (saved.reportTitle) reportTitle = saved.reportTitle;
			if (saved.groupBy) groupBy = saved.groupBy;
			if (saved.density) density = saved.density;
			if (saved.sortBy) sortBy = saved.sortBy;
			if (saved.datePreset) applyDatePreset(saved.datePreset);
			if (saved.visibleCols) visibleCols = { ...DEFAULT_COLUMNS, ...saved.visibleCols };
		} catch {
			// Ignore invalid cached view preferences
		}
	});

	function saveViewPrefs() {
		if (!browser) return;
		localStorage.setItem(
			prefsKey,
			JSON.stringify({
				reportTitle,
				groupBy,
				density,
				sortBy,
				datePreset,
				visibleCols
			})
		);
		toastStore.success('View saved', 'Your custom columns, grouping, and density are saved for next time.');
	}

	function resetView() {
		reportTitle = 'Custom Expense History';
		search = '';
		category = 'all';
		contributor = 'all';
		paymentMethod = 'all';
		recurring = 'all';
		paidState = 'all';
		selectedYear = 'all';
		selectedMonth = 'all';
		selectedQuarter = 'all';
		datePreset = 'all';
		dateFrom = '';
		dateTo = '';
		sortBy = 'date_desc';
		groupBy = 'month';
		density = 'comfortable';
		visibleCols = { ...DEFAULT_COLUMNS };
		if (browser) localStorage.removeItem(prefsKey);
		toastStore.info('View reset to defaults');
	}

	function pad(n: number) {
		return String(n).padStart(2, '0');
	}

	function applyDatePreset(preset: DatePreset) {
		datePreset = preset;
		selectedYear = 'all';
		selectedMonth = 'all';
		selectedQuarter = 'all';
		const now = new Date();
		const y = now.getFullYear();
		const m = now.getMonth(); // 0-11

		if (preset === 'all') {
			dateFrom = '';
			dateTo = '';
		} else if (preset === 'this_month') {
			selectedYear = String(y);
			selectedMonth = pad(m + 1);
			dateFrom = `${y}-${pad(m + 1)}-01`;
			const last = new Date(y, m + 1, 0).getDate();
			dateTo = `${y}-${pad(m + 1)}-${pad(last)}`;
		} else if (preset === 'last_month') {
			const prev = new Date(y, m - 1, 1);
			const py = prev.getFullYear();
			const pm = prev.getMonth();
			const last = new Date(py, pm + 1, 0).getDate();
			selectedYear = String(py);
			selectedMonth = pad(pm + 1);
			dateFrom = `${py}-${pad(pm + 1)}-01`;
			dateTo = `${py}-${pad(pm + 1)}-${pad(last)}`;
		} else if (preset === 'this_quarter') {
			const qNum = Math.floor(m / 3) + 1;
			const qStart = Math.floor(m / 3) * 3;
			const last = new Date(y, qStart + 3, 0).getDate();
			selectedYear = String(y);
			selectedQuarter = String(qNum);
			dateFrom = `${y}-${pad(qStart + 1)}-01`;
			dateTo = `${y}-${pad(qStart + 3)}-${pad(last)}`;
		} else if (preset === 'this_year') {
			selectedYear = String(y);
			dateFrom = `${y}-01-01`;
			dateTo = `${y}-12-31`;
		} else if (preset === 'last_year') {
			selectedYear = String(y - 1);
			dateFrom = `${y - 1}-01-01`;
			dateTo = `${y - 1}-12-31`;
		}
	}

	function selectYear(year: string) {
		selectedYear = year;
		datePreset = 'custom';
		dateFrom = '';
		dateTo = '';
	}

	function selectMonth(monthCode: string) {
		selectedMonth = monthCode;
		selectedQuarter = 'all';
		datePreset = 'custom';
		dateFrom = '';
		dateTo = '';
	}

	function selectQuarter(q: string) {
		selectedQuarter = q;
		selectedMonth = 'all';
		datePreset = 'custom';
		dateFrom = '';
		dateTo = '';
	}

	const availableYears = $derived.by(() => {
		const years = new Set<string>([String(new Date().getFullYear()), String(new Date().getFullYear() - 1)]);
		for (const exp of workspace.activeExpenses) {
			if (exp.expense_date.length >= 4) years.add(exp.expense_date.slice(0, 4));
		}
		return Array.from(years).sort((a, b) => b.localeCompare(a));
	});

	// Per-month totals (respects selectedYear) so each Jan–Dec button shows live spend!
	const monthTotals = $derived.by(() => {
		const totals = Array.from({ length: 12 }, () => ({ total: 0, count: 0 }));
		for (const exp of workspace.activeExpenses) {
			if (selectedYear !== 'all' && exp.expense_date.slice(0, 4) !== selectedYear) continue;
			const mIdx = Number(exp.expense_date.slice(5, 7)) - 1;
			if (mIdx >= 0 && mIdx < 12) {
				totals[mIdx].total += exp.amount;
				totals[mIdx].count += 1;
			}
		}
		return totals;
	});

	const contributorOptions = $derived(
		Array.from(new Set(workspace.activeExpenses.map((e) => e.contributor_name))).sort()
	);

	const filtered = $derived.by(() => {
		const q = search.trim().toLowerCase();
		const rows = workspace.activeExpenses.filter((exp) => {
			if (category !== 'all' && exp.category_name !== category) return false;
			if (contributor !== 'all' && exp.contributor_name !== contributor) return false;
			if (paymentMethod !== 'all' && exp.payment_method !== paymentMethod) return false;
			if (recurring === 'recurring' && !exp.is_recurring) return false;
			if (recurring === 'one_time' && exp.is_recurring) return false;
			if (paidState === 'paid' && !workspace.isPaidThisPeriod(exp)) return false;
			if (paidState === 'unpaid' && (!exp.is_recurring || workspace.isPaidThisPeriod(exp))) return false;
			if (selectedYear !== 'all' && exp.expense_date.slice(0, 4) !== selectedYear) return false;
			if (selectedMonth !== 'all' && exp.expense_date.slice(5, 7) !== selectedMonth) return false;
			if (selectedQuarter !== 'all' && String(quarterFromDate(exp.expense_date)) !== selectedQuarter) return false;
			if (dateFrom && exp.expense_date < dateFrom) return false;
			if (dateTo && exp.expense_date > dateTo) return false;

			if (q) {
				const text = `${exp.title} ${exp.merchant} ${exp.category_name} ${exp.contributor_name} ${exp.notes}`.toLowerCase();
				if (!text.includes(q)) return false;
			}
			return true;
		});

		return rows.sort((a, b) => {
			switch (sortBy) {
				case 'date_asc':
					return a.expense_date.localeCompare(b.expense_date);
				case 'amount_desc':
					return b.amount - a.amount;
				case 'amount_asc':
					return a.amount - b.amount;
				case 'title_asc':
					return a.title.localeCompare(b.title);
				case 'contributor_asc':
					return a.contributor_name.localeCompare(b.contributor_name);
				case 'date_desc':
				default:
					return b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at);
			}
		});
	});

	function getGroupLabel(exp: Expense): string {
		if (groupBy === 'month') {
			const mk = monthKeyFromDate(exp.expense_date);
			const [y, m] = mk.split('-').map(Number);
			return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(new Date(y, (m || 1) - 1, 1));
		}
		if (groupBy === 'quarter') {
			return `Q${quarterFromDate(exp.expense_date)} ${exp.expense_date.slice(0, 4)}`;
		}
		if (groupBy === 'category') return exp.category_name;
		if (groupBy === 'contributor') return exp.contributor_name;
		if (groupBy === 'method') return PAYMENT_METHOD_LABELS[exp.payment_method];
		return 'All Expenses';
	}

	const grouped = $derived.by(() => {
		if (groupBy === 'none') {
			return [{ key: 'all', label: 'All Expenses', items: filtered, total: filtered.reduce((s, e) => s + e.amount, 0) }];
		}
		const map = new Map<string, Expense[]>();
		for (const exp of filtered) {
			const label = getGroupLabel(exp);
			const list = map.get(label) ?? [];
			list.push(exp);
			map.set(label, list);
		}
		return Array.from(map.entries()).map(([label, items]) => ({
			key: label,
			label,
			items,
			total: items.reduce((s, e) => s + e.amount, 0)
		}));
	});

	const totalAmount = $derived(filtered.reduce((s, e) => s + e.amount, 0));
	const avgAmount = $derived(filtered.length > 0 ? totalAmount / filtered.length : 0);
	const unpaidCount = $derived(filtered.filter((e) => e.is_recurring && !workspace.isPaidThisPeriod(e)).length);
	const cellPad = $derived(
		density === 'compact' ? 'px-3 py-2 text-xs' : density === 'spacious' ? 'px-5 py-4 text-sm' : 'px-4 py-3 text-sm'
	);

	function getMemberColor(name: string) {
		return workspace.familyMembers.find((m) => m.display_name.toLowerCase() === name.toLowerCase())?.avatar_color ?? '#00b386';
	}

	function exportFilteredCsv() {
		const csv = expensesToSafeCsv(filtered);
		downloadTextFile(`logismos-history-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
		toastStore.success('Filtered CSV exported', `${filtered.length} row(s) downloaded.`);
	}

	function toggleTheme() {
		const isDark = document.documentElement.classList.contains('dark');
		workspace.setTheme(isDark ? 'light' : 'dark');
	}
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
				Custom Expense History is available to Admin and Home Members. Guests have read-only summary access.
			</p>
			<a href="/dashboard" class="btn-primary mt-5">Back to Dashboard</a>
		</div>
	</div>
{:else}
<div class="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
	<!-- Focused Full-Width Top Bar (hides on print) -->
	<header class="no-print sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)]/95 px-4 backdrop-blur-md sm:px-6">
		<div class="flex items-center gap-3">
			<Logo size={28} />
			<span class="hidden text-xs text-[var(--fg-subtle)] sm:inline">/</span>
			<span class="hidden rounded-full border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--fg-muted)] sm:inline">
				{ROLE_META[workspace.role].label} View
			</span>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<button type="button" class="btn-ghost p-2" aria-label="Toggle theme" onclick={toggleTheme}>
				<Sun class="hidden h-4 w-4 dark:block" />
				<Moon class="block h-4 w-4 dark:hidden" />
			</button>
			<button type="button" class="btn-secondary text-xs" onclick={() => (showControls = !showControls)}>
				<SlidersHorizontal class="h-3.5 w-3.5" />
				{showControls ? 'Hide Controls' : 'Customize'}
			</button>
			<button type="button" class="btn-secondary text-xs" onclick={saveViewPrefs}>
				<Save class="h-3.5 w-3.5" />
				Save View
			</button>
			<button type="button" class="btn-secondary text-xs" onclick={exportFilteredCsv}>
				<Download class="h-3.5 w-3.5" />
				CSV
			</button>
			<button type="button" class="btn-primary text-xs" onclick={() => window.print()}>
				<Printer class="h-3.5 w-3.5" />
				Print / PDF
			</button>
		</div>
	</header>

	<main class="mx-auto max-w-[1440px] space-y-5 px-4 py-6 sm:px-6">
		<!-- Editable Report Title + Summary Strip -->
		<div class="flex flex-col justify-between gap-4 md:flex-row md:items-end">
			<div class="min-w-0 flex-1">
				<input
					type="text"
					bind:value={reportTitle}
					aria-label="Report title"
					class="w-full max-w-lg rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-2xl font-semibold tracking-tight text-[var(--fg)] transition hover:border-[var(--border)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none"
				/>
				<p class="mt-0.5 px-1 text-xs text-[var(--fg-subtle)]">
					Generated {new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
					{#if dateFrom || dateTo} · Range: {dateFrom || 'Start'} to {dateTo || 'Now'}{/if}
					· Showing authorized {ROLE_META[workspace.role].label} records
				</p>
			</div>

			<div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
				<div class="card px-4 py-2.5">
					<p class="text-[10px] font-semibold tracking-wide text-[var(--fg-subtle)] uppercase">Total</p>
					<p class="mt-0.5 text-base font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(totalAmount, workspace.currency)}</p>
				</div>
				<div class="card px-4 py-2.5">
					<p class="text-[10px] font-semibold tracking-wide text-[var(--fg-subtle)] uppercase">Records</p>
					<p class="mt-0.5 text-base font-semibold text-[var(--fg)] tabular-nums">{filtered.length}</p>
				</div>
				<div class="card px-4 py-2.5">
					<p class="text-[10px] font-semibold tracking-wide text-[var(--fg-subtle)] uppercase">Average</p>
					<p class="mt-0.5 text-base font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(avgAmount, workspace.currency)}</p>
				</div>
				<div class="card px-4 py-2.5">
					<p class="text-[10px] font-semibold tracking-wide text-[var(--fg-subtle)] uppercase">Unpaid Bills</p>
					<p class="mt-0.5 text-base font-semibold tabular-nums" style="color: {unpaidCount > 0 ? 'var(--warning)' : 'var(--success)'};">
						{unpaidCount}
					</p>
				</div>
			</div>
		</div>

		<!-- Customizable Controls Panel -->
		{#if showControls}
			<div class="no-print card space-y-4 p-5">
				<!-- Year, Quarter & Separate Month Pickers -->
				<div class="space-y-3">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex flex-wrap items-center gap-1.5">
							<span class="mr-1 text-[11px] font-semibold text-[var(--fg-subtle)] uppercase">Year</span>
							<button
								type="button"
								class="rounded-full border px-3 py-1 text-xs font-medium transition {selectedYear === 'all'
									? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
									: 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)] hover:text-[var(--fg)]'}"
								onclick={() => selectYear('all')}
							>
								All Years
							</button>
							{#each availableYears as yr (yr)}
								<button
									type="button"
									class="rounded-full border px-3 py-1 text-xs font-medium tabular-nums transition {selectedYear === yr
										? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
										: 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)] hover:text-[var(--fg)]'}"
									onclick={() => selectYear(yr)}
								>
									{yr}
								</button>
							{/each}

							<span class="mx-1 h-4 w-px bg-[var(--border)]"></span>
							<span class="mr-1 text-[11px] font-semibold text-[var(--fg-subtle)] uppercase">Quarter</span>
							{#each ['1', '2', '3', '4'] as q (q)}
								<button
									type="button"
									class="rounded-full border px-2.5 py-1 text-xs font-medium transition {selectedQuarter === q
										? 'border-[var(--info)] bg-[var(--info-soft)] text-[var(--info)]'
										: 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)] hover:text-[var(--fg)]'}"
									onclick={() => selectQuarter(selectedQuarter === q ? 'all' : q)}
								>
									Q{q}
								</button>
							{/each}
						</div>

						<button type="button" class="btn-ghost text-xs" onclick={resetView}>
							<RotateCcw class="h-3.5 w-3.5" />
							Reset All
						</button>
					</div>

					<!-- Separate Month-by-Month Grid (Jan–Dec) -->
					<div class="grid grid-cols-4 gap-1.5 sm:grid-cols-7 lg:grid-cols-13">
						<button
							type="button"
							class="flex flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-center transition {selectedMonth === 'all' && selectedQuarter === 'all'
								? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
								: 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)] hover:text-[var(--fg)]'}"
							onclick={() => selectMonth('all')}
						>
							<span class="text-[11px] font-semibold">All</span>
							<span class="text-[9px] text-[var(--fg-subtle)]">Months</span>
						</button>
						{#each MONTH_NAMES as mLabel, idx (mLabel)}
							{@const mCode = pad(idx + 1)}
							{@const mStat = monthTotals[idx]}
							<button
								type="button"
								class="flex flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-center transition {selectedMonth === mCode
									? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
									: mStat.count > 0
										? 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--fg)] hover:border-[var(--accent)]'
										: 'border-[var(--border)] bg-[var(--bg-subtle)]/60 text-[var(--fg-subtle)] hover:text-[var(--fg-muted)]'}"
								onclick={() => selectMonth(selectedMonth === mCode ? 'all' : mCode)}
								title="{mLabel}: {mStat.count} expense(s) · {formatCurrency(mStat.total, workspace.currency)}"
							>
								<span class="text-[11px] font-semibold">{mLabel}</span>
								<span class="text-[9px] tabular-nums {selectedMonth === mCode ? 'text-[var(--accent)]' : 'text-[var(--fg-subtle)]'}">
									{mStat.count > 0 ? `${mStat.count}` : '—'}
								</span>
							</button>
						{/each}
					</div>
				</div>

				<!-- Search & Filters -->
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
					<div class="relative sm:col-span-2">
						<Search class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--fg-subtle)]" />
						<input
							type="search"
							class="input-field pl-10"
							placeholder="Search title, vendor, contributor, notes…"
							bind:value={search}
							aria-label="Search history"
						/>
					</div>

					<select class="input-field" bind:value={category} aria-label="Filter category">
						<option value="all">All categories</option>
						{#each workspace.categories as cat (cat.id)}
							<option value={cat.name}>{cat.name}</option>
						{/each}
					</select>

					<select class="input-field" bind:value={contributor} aria-label="Filter contributor">
						<option value="all">All contributors</option>
						{#each contributorOptions as person}
							<option value={person}>{person}</option>
						{/each}
					</select>

					<select class="input-field" bind:value={paymentMethod} aria-label="Filter payment method">
						<option value="all">All payment methods</option>
						{#each FILTER_METHODS as m}
							<option value={m}>{PAYMENT_METHOD_LABELS[m]}</option>
						{/each}
					</select>

					<select class="input-field" bind:value={paidState} aria-label="Filter paid state">
						<option value="all">All payment states</option>
						<option value="paid">Paid bills</option>
						<option value="unpaid">Unpaid regular bills</option>
					</select>
				</div>

				<!-- Grouping, Sort, Density & Custom Date Range -->
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
					<div class="flex items-center gap-2">
						<Layers class="h-4 w-4 shrink-0 text-[var(--fg-subtle)]" />
						<select class="input-field" bind:value={groupBy} aria-label="Group rows by">
							<option value="none">No grouping</option>
							<option value="month">Group by Month</option>
							<option value="quarter">Group by Quarter</option>
							<option value="category">Group by Category</option>
							<option value="contributor">Group by Contributor</option>
							<option value="method">Group by Payment Method</option>
						</select>
					</div>

					<select class="input-field" bind:value={sortBy} aria-label="Sort order">
						<option value="date_desc">Sort: Newest first</option>
						<option value="date_asc">Sort: Oldest first</option>
						<option value="amount_desc">Sort: Highest amount</option>
						<option value="amount_asc">Sort: Lowest amount</option>
						<option value="title_asc">Sort: Title A–Z</option>
						<option value="contributor_asc">Sort: Contributor A–Z</option>
					</select>

					<select class="input-field" bind:value={recurring} aria-label="Filter recurring">
						<option value="all">All types</option>
						<option value="recurring">Regular bills only</option>
						<option value="one_time">One-time only</option>
					</select>

					<div class="grid grid-cols-3 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] p-0.5 text-[11px] font-medium">
						{#each [['compact', 'Tight'], ['comfortable', 'Normal'], ['spacious', 'Loose']] as [val, label]}
							<button
								type="button"
								class="rounded-md py-1.5 transition {density === val
									? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
									: 'text-[var(--fg-subtle)]'}"
								onclick={() => (density = val as Density)}
							>
								{label}
							</button>
						{/each}
					</div>

					<input type="date" class="input-field tabular-nums" bind:value={dateFrom} oninput={() => { datePreset = 'custom'; selectedYear = 'all'; selectedMonth = 'all'; selectedQuarter = 'all'; }} aria-label="From date" />
					<input type="date" class="input-field tabular-nums" bind:value={dateTo} oninput={() => { datePreset = 'custom'; selectedYear = 'all'; selectedMonth = 'all'; selectedQuarter = 'all'; }} aria-label="To date" />
				</div>

				<!-- Column Visibility Toggles -->
				<div class="border-t border-[var(--border)] pt-3">
					<p class="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-muted)]">
						<Columns3 class="h-3.5 w-3.5" />
						Show / Hide Columns
					</p>
					<div class="flex flex-wrap gap-2">
						{#each ALL_COLUMNS as col (col.key)}
							<label
								class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition {visibleCols[col.key]
									? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--fg)]'
									: 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-subtle)]'}"
							>
								<input type="checkbox" class="h-3.5 w-3.5 accent-[var(--accent)]" bind:checked={visibleCols[col.key]} />
								{col.label}
							</label>
						{/each}
					</div>
				</div>
			</div>
		{/if}

		<!-- Grouped / Flat Table Output -->
		{#if filtered.length === 0}
			<div class="card px-6 py-16 text-center text-sm text-[var(--fg-subtle)]">
				No expenses match your customized filters.
			</div>
		{:else}
			<div class="space-y-4">
				{#each grouped as grp (grp.key)}
					<section class="card overflow-hidden">
						{#if groupBy !== 'none'}
							<div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-subtle)] px-5 py-3">
								<h2 class="text-sm font-semibold text-[var(--fg)]">
									{grp.label}
									<span class="ml-1.5 text-xs font-normal text-[var(--fg-subtle)]">({grp.items.length})</span>
								</h2>
								<span class="text-sm font-semibold text-[var(--accent)] tabular-nums">
									Subtotal: {formatCurrency(grp.total, workspace.currency)}
								</span>
							</div>
						{/if}

						<div class="overflow-x-auto">
							<table class="w-full text-left">
								<thead class="border-b border-[var(--border)] bg-[var(--bg-subtle)]/50 text-[11px] font-semibold tracking-wide text-[var(--fg-subtle)] uppercase">
									<tr>
										{#if visibleCols.date}<th class="px-4 py-2.5">Date</th>{/if}
										{#if visibleCols.title}<th class="px-4 py-2.5">Expense</th>{/if}
										{#if visibleCols.category}<th class="px-4 py-2.5">Category</th>{/if}
										{#if visibleCols.contributor}<th class="px-4 py-2.5">Contributor</th>{/if}
										{#if visibleCols.method}<th class="px-4 py-2.5">Paid Via</th>{/if}
										{#if visibleCols.vendor}<th class="px-4 py-2.5">Vendor</th>{/if}
										{#if visibleCols.type}<th class="px-4 py-2.5">Type</th>{/if}
										{#if visibleCols.updates}<th class="px-4 py-2.5">Updates</th>{/if}
										{#if visibleCols.status}<th class="px-4 py-2.5">Status</th>{/if}
										{#if visibleCols.visibility}<th class="px-4 py-2.5">Visibility</th>{/if}
										{#if visibleCols.notes}<th class="px-4 py-2.5">Notes</th>{/if}
										{#if visibleCols.amount}<th class="px-4 py-2.5 text-right">Amount</th>{/if}
									</tr>
								</thead>
								<tbody class="divide-y divide-[var(--border)]">
									{#each grp.items as exp (exp.id)}
										<tr class="transition hover:bg-[var(--surface-hover)]">
											{#if visibleCols.date}
												<td class="{cellPad} whitespace-nowrap text-[var(--fg-muted)] tabular-nums">{formatDate(exp.expense_date)}</td>
											{/if}
											{#if visibleCols.title}
												<td class="{cellPad} font-medium text-[var(--fg)]">
													<span class="inline-flex items-center gap-1.5">
														{exp.title}
														{#if exp.visibility === 'admin_only'}
															<Lock class="h-3 w-3 text-[var(--fg-subtle)]" />
														{/if}
													</span>
												</td>
											{/if}
											{#if visibleCols.category}
												<td class="{cellPad} whitespace-nowrap text-[var(--fg-muted)]">{exp.category_name}</td>
											{/if}
											{#if visibleCols.contributor}
												<td class="{cellPad} whitespace-nowrap">
													<span class="inline-flex items-center gap-2 text-xs font-medium text-[var(--fg)]">
														<span
															class="flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
															style="background-color: {getMemberColor(exp.contributor_name)};"
														>
															{getInitials(exp.contributor_name)}
														</span>
														{exp.contributor_name}
													</span>
												</td>
											{/if}
											{#if visibleCols.method}
												<td class="{cellPad} whitespace-nowrap text-[var(--fg-muted)]">{PAYMENT_METHOD_LABELS[exp.payment_method]}</td>
											{/if}
											{#if visibleCols.vendor}
												<td class="{cellPad} text-[var(--fg-muted)]">{exp.merchant || '—'}</td>
											{/if}
											{#if visibleCols.type}
												<td class="{cellPad} whitespace-nowrap">
													{#if exp.is_recurring}
														<span class="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-semibold" style="color: var(--info);">
															<Repeat class="h-3 w-3" />
															{exp.recurring_frequency ? FREQUENCY_LABELS[exp.recurring_frequency] : 'Recurring'}
														</span>
													{:else}
														<span class="text-xs text-[var(--fg-subtle)]">One-time</span>
													{/if}
												</td>
											{/if}
											{#if visibleCols.updates}
												<td class="{cellPad} whitespace-nowrap">
													{#if exp.is_recurring}
														{@const paid = workspace.isPaidThisPeriod(exp)}
														{#if workspace.canEdit}
															<button
																type="button"
																class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition"
																style={paid
																	? 'background: var(--success-soft); color: var(--success);'
																	: 'background: var(--warning-soft); color: var(--warning);'}
																onclick={() => void workspace.toggleRecurringPaid(exp.id, !paid)}
															>
																{#if paid}
																	<CheckCircle2 class="h-3 w-3" /> Paid
																{:else}
																	<Clock class="h-3 w-3" /> Paid?
																{/if}
															</button>
														{:else}
															<span
																class="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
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
											{/if}
											{#if visibleCols.status}
												<td class="{cellPad} capitalize text-[var(--fg-muted)]">{exp.status}</td>
											{/if}
											{#if visibleCols.visibility}
												<td class="{cellPad} whitespace-nowrap text-xs text-[var(--fg-muted)]">{VISIBILITY_LABELS[exp.visibility]}</td>
											{/if}
											{#if visibleCols.notes}
												<td class="{cellPad} max-w-[220px] truncate text-xs text-[var(--fg-subtle)]">{exp.notes || '—'}</td>
											{/if}
											{#if visibleCols.amount}
												<td class="{cellPad} whitespace-nowrap text-right font-semibold text-[var(--fg)] tabular-nums">
													{formatCurrency(exp.amount, exp.currency)}
												</td>
											{/if}
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					</section>
				{/each}
			</div>
		{/if}
	</main>
</div>
{/if}
