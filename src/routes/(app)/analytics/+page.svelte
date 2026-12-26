<script lang="ts">
	import { workspace } from '$lib/stores/workspace.svelte';
	import {
		computeCategoryBreakdown,
		computeContributorTotals,
		computeMonthlyTrend,
		computePeriodComparisons,
		computeQuarterlyComparison,
		computeTopMerchants
	} from '$lib/utils/analytics';
	import { formatCurrency, getInitials, monthKeyFromDate, todayIsoDate } from '$lib/utils/format';
	import FlexibleExpenseChart from '$lib/components/FlexibleExpenseChart.svelte';
	import QuarterComparisonChart from '$lib/components/QuarterComparisonChart.svelte';
	import { Download, TrendingUp, TrendingDown, ExternalLink } from 'lucide-svelte';

	let scope = $state<'this_month' | 'all_time'>('all_time');
	const currentYear = new Date().getFullYear();
	const currentMonthKey = $derived(monthKeyFromDate(todayIsoDate()));

	const trendPoints = $derived(computeMonthlyTrend(workspace.activeExpenses, 6));
	const comparisons = $derived(computePeriodComparisons(workspace.activeExpenses));
	const quarterlyData = $derived(computeQuarterlyComparison(workspace.activeExpenses, currentYear));
	const categorySlices = $derived(
		computeCategoryBreakdown(
			workspace.activeExpenses,
			workspace.categories,
			scope === 'this_month' ? currentMonthKey : undefined
		)
	);
	const contributors = $derived(computeContributorTotals(workspace.activeExpenses, workspace.familyMembers));
	const maxContrib = $derived(Math.max(...contributors.map((c) => c.total), 1));
	const topMerchants = $derived(computeTopMerchants(workspace.activeExpenses, 6));
	const maxMerchant = $derived(Math.max(...topMerchants.map((m) => m.total), 1));
</script>

<svelte:head>
	<title>Analytics — Logismos</title>
</svelte:head>

<div class="animate-fade-in space-y-6">
	<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight text-[var(--fg)]">Analytics</h1>
			<p class="mt-0.5 text-sm text-[var(--fg-muted)]">
				Compare months, quarters, years, contributors, and categories with any chart view.
			</p>
		</div>
		<div class="flex items-center gap-2">
			<div class="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 text-xs font-medium">
				<button type="button" class="rounded-lg px-3 py-1.5 transition {scope === 'this_month' ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--fg-subtle)]'}" onclick={() => (scope = 'this_month')}>
					This Month
				</button>
				<button type="button" class="rounded-lg px-3 py-1.5 transition {scope === 'all_time' ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--fg-subtle)]'}" onclick={() => (scope = 'all_time')}>
					All Time
				</button>
			</div>
			{#if workspace.canViewCustomTools}
				<a
					href="/analytics-studio"
					target="_blank"
					rel="noopener noreferrer"
					class="btn-secondary"
					title="Open customizable analytics studio in a new tab"
				>
					<ExternalLink class="h-4 w-4" />
					Custom Analytics
				</a>
			{/if}
			<button type="button" class="btn-secondary" onclick={() => workspace.exportCsv(false)}>
				<Download class="h-4 w-4" />
				Export
			</button>
		</div>
	</div>

	<!-- Period Comparisons (Month, Quarter, Year) -->
	<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
		{#each [comparisons.month, comparisons.quarter, comparisons.year] as comp (comp.label)}
			<div class="card p-5">
				<p class="text-xs font-medium text-[var(--fg-subtle)]">{comp.label}</p>
				<div class="mt-2 flex items-baseline justify-between gap-2">
					<span class="text-xl font-semibold text-[var(--fg)] tabular-nums">
						{formatCurrency(comp.currentTotal, workspace.currency)}
					</span>
					{#if comp.deltaPct !== null}
						<span
							class="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums"
							style={comp.deltaAmount > 0
								? 'background: var(--danger-soft); color: var(--danger);'
								: 'background: var(--success-soft); color: var(--success);'}
						>
							{#if comp.deltaAmount > 0}
								<TrendingUp class="h-3 w-3" />+{comp.deltaPct}%
							{:else}
								<TrendingDown class="h-3 w-3" />{comp.deltaPct}%
							{/if}
						</span>
					{/if}
				</div>
				<p class="mt-1.5 text-xs text-[var(--fg-subtle)] tabular-nums">
					{comp.previousLabel}: {formatCurrency(comp.previousTotal, workspace.currency)}
					{#if comp.deltaAmount !== 0}
						<span class="ml-1 font-medium text-[var(--fg-muted)]">
							({comp.deltaAmount > 0 ? '+' : ''}{formatCurrency(comp.deltaAmount, workspace.currency)})
						</span>
					{/if}
				</p>
			</div>
		{/each}
	</div>

	<!-- Switchable Chart + Quarterly Chart -->
	<div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
		<div class="card p-5 sm:p-6 lg:col-span-7">
			<h2 class="mb-3 text-sm font-semibold text-[var(--fg)]">Choose Your Graph View</h2>
			<FlexibleExpenseChart
				monthlyPoints={trendPoints}
				categorySlices={categorySlices}
				currency={workspace.currency}
				budget={workspace.profile?.monthly_budget ?? 0}
				defaultType="line"
			/>
		</div>

		<div class="card p-5 sm:p-6 lg:col-span-5">
			<h2 class="mb-1 text-sm font-semibold text-[var(--fg)]">Quarter Comparison ({currentYear} vs {currentYear - 1})</h2>
			<p class="mb-4 text-xs text-[var(--fg-subtle)]">Track year-over-year spending growth</p>
			<QuarterComparisonChart data={quarterlyData} currency={workspace.currency} {currentYear} />
		</div>
	</div>

	<!-- Contributor Totals & Top Vendors -->
	<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
		<div class="card p-5 sm:p-6">
			<h2 class="text-sm font-semibold text-[var(--fg)]">Contribution by Family Member</h2>
			<p class="mb-4 text-xs text-[var(--fg-subtle)]">Who paid how much across visible expenses</p>
			<div class="space-y-3.5">
				{#each contributors as person (person.name)}
					<div>
						<div class="mb-1.5 flex items-center justify-between text-xs">
							<span class="inline-flex items-center gap-2 font-medium text-[var(--fg)]">
								<span class="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-semibold text-white" style="background-color: {person.color};">
									{getInitials(person.name)}
								</span>
								{person.name}
							</span>
							<span class="tabular-nums text-[var(--fg-muted)]">
								<strong class="text-[var(--fg)]">{formatCurrency(person.total, workspace.currency)}</strong> · {person.percentage}%
							</span>
						</div>
						<div class="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
							<div class="h-full rounded-full" style="width: {Math.max(4, (person.total / maxContrib) * 100)}%; background-color: {person.color};"></div>
						</div>
					</div>
				{/each}
			</div>
		</div>

		<div class="card p-5 sm:p-6">
			<h2 class="text-sm font-semibold text-[var(--fg)]">Top Vendors / Bills</h2>
			<p class="mb-4 text-xs text-[var(--fg-subtle)]">Largest expense destinations</p>
			<div class="space-y-3.5">
				{#each topMerchants as item (item.merchant)}
					<div>
						<div class="mb-1 flex items-center justify-between text-xs">
							<span class="truncate font-medium text-[var(--fg)]">{item.merchant}</span>
							<span class="tabular-nums text-[var(--fg-muted)]">
								<strong class="text-[var(--fg)]">{formatCurrency(item.total, workspace.currency)}</strong> · {item.count}x
							</span>
						</div>
						<div class="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
							<div class="h-full rounded-full bg-[var(--accent)]" style="width: {Math.max(4, (item.total / maxMerchant) * 100)}%;"></div>
						</div>
					</div>
				{/each}
			</div>
		</div>
	</div>

	<!-- Category Health -->
	<div class="card p-5 sm:p-6">
		<h2 class="mb-1 text-sm font-semibold text-[var(--fg)]">Category Budget Breakdown</h2>
		<p class="mb-4 text-xs text-[var(--fg-subtle)]">Compare spending against each category limit</p>
		<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
			{#each categorySlices as slice (slice.name)}
				{@const pct = slice.limit && slice.limit > 0 ? Math.min(100, Math.round((slice.total / slice.limit) * 100)) : slice.percentage}
				{@const over = Boolean(slice.limit && slice.total > slice.limit)}
				<div class="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)]/60 p-4">
					<div class="flex items-center justify-between gap-2 text-xs">
						<span class="flex items-center gap-2 font-semibold text-[var(--fg)]">
							<span class="h-2.5 w-2.5 rounded-full" style="background-color: {slice.color};"></span>
							{slice.name}
						</span>
						<span class="tabular-nums font-medium {over ? 'text-[var(--danger)]' : 'text-[var(--fg)]'}">
							{formatCurrency(slice.total, workspace.currency)}
							{#if slice.limit}
								<span class="text-[var(--fg-subtle)]"> / {formatCurrency(slice.limit, workspace.currency)}</span>
							{/if}
						</span>
					</div>
					<div class="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--border)]">
						<div class="h-full rounded-full" style="width: {pct}%; background-color: {over ? 'var(--danger)' : slice.color};"></div>
					</div>
				</div>
			{/each}
		</div>
	</div>
</div>
