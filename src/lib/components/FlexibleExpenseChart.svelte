<script lang="ts">
	import type { ChartViewType, CurrencyCode } from '$lib/types';
	import type { CategorySlice, MonthlyPoint } from '$lib/utils/analytics';
	import { formatCurrency, formatShortCurrency } from '$lib/utils/format';
	import { goto } from '$app/navigation';
	import CategoryDonutChart from './CategoryDonutChart.svelte';
	import { BarChart3, TrendingUp, PieChart, AlignLeft } from 'lucide-svelte';

	interface Props {
		monthlyPoints: MonthlyPoint[];
		categorySlices: CategorySlice[];
		currency: CurrencyCode;
		budget?: number;
		defaultType?: ChartViewType;
	}

	let {
		monthlyPoints,
		categorySlices,
		currency,
		budget = 0,
		defaultType = 'bar'
	}: Props = $props();

	let chartType = $state<ChartViewType>('bar');
	$effect(() => {
		chartType = defaultType;
	});

	let hoveredIdx = $state<number | null>(null);

	const maxMonth = $derived(Math.max(budget > 0 ? budget * 1.15 : 0, ...monthlyPoints.map((p) => p.total), 100));
	const maxCat = $derived(Math.max(...categorySlices.map((c) => c.total), 100));

	// SVG Line Chart coordinates (viewBox 0 0 600 200)
	const linePoints = $derived.by(() => {
		const n = monthlyPoints.length;
		if (n === 0) return [];
		const padX = 32;
		const padTop = 18;
		const padBottom = 30;
		const width = 600 - padX * 2;
		const height = 200 - padTop - padBottom;

		return monthlyPoints.map((p, idx) => {
			const x = n === 1 ? 300 : padX + (idx / (n - 1)) * width;
			const y = padTop + (1 - p.total / maxMonth) * height;
			return { x, y, ...p };
		});
	});

	const linePath = $derived(
		linePoints.length > 0
			? linePoints.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ')
			: ''
	);

	const areaPath = $derived(
		linePoints.length > 0
			? `${linePath} L ${linePoints[linePoints.length - 1].x.toFixed(1)} 170 L ${linePoints[0].x.toFixed(1)} 170 Z`
			: ''
	);
</script>

<div class="space-y-4">
	<!-- Easy Graph Type Switcher -->
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="text-xs text-[var(--fg-subtle)]">
			{#if chartType === 'bar'}
				Monthly spending bars · click a bar to view expenses
			{:else if chartType === 'line'}
				Smooth monthly trend · click a point to view expenses
			{:else if chartType === 'donut'}
				Category share · click a slice to filter
			{:else}
				Highest to lowest · click a category to filter
			{/if}
		</div>

		<div class="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-1 text-[11px] font-medium">
			<button
				type="button"
				class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition {chartType === 'bar'
					? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
					: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
				onclick={() => (chartType = 'bar')}
			>
				<BarChart3 class="h-3.5 w-3.5" />
				Bar
			</button>
			<button
				type="button"
				class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition {chartType === 'line'
					? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
					: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
				onclick={() => (chartType = 'line')}
			>
				<TrendingUp class="h-3.5 w-3.5" />
				Line
			</button>
			<button
				type="button"
				class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition {chartType === 'donut'
					? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
					: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
				onclick={() => (chartType = 'donut')}
			>
				<PieChart class="h-3.5 w-3.5" />
				Pie
			</button>
			<button
				type="button"
				class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition {chartType === 'horizontal'
					? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
					: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
				onclick={() => (chartType = 'horizontal')}
			>
				<AlignLeft class="h-3.5 w-3.5" />
				List
			</button>
		</div>
	</div>

	{#if chartType === 'bar'}
		<div class="flex h-60 items-end justify-around gap-2 pt-6 pb-6 sm:gap-4">
			{#each monthlyPoints as point, i (point.monthKey)}
				{@const pct = Math.max(point.total > 0 ? 4 : 1, (point.total / maxMonth) * 100)}
				<a
					href="/expenses?month={point.monthKey}"
					class="group relative flex h-full flex-1 flex-col items-center justify-end rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
					title="Open {point.label} expenses: {formatCurrency(point.total, currency)} ({point.count} items)"
				>
					<span class="mb-1 text-[10px] font-semibold text-[var(--fg-muted)] tabular-nums">
						{point.total > 0 ? formatShortCurrency(point.total, currency) : '0'}
					</span>
					<div class="flex w-full max-w-[46px] flex-1 items-end">
						<div
							class="w-full rounded-t-lg transition-all duration-300 {i === monthlyPoints.length - 1
								? 'bg-[var(--accent)] group-hover:opacity-85'
								: 'bg-[var(--accent)]/40 group-hover:bg-[var(--accent)]/80'}"
							style="height: {pct}%;"
						></div>
					</div>
					<span class="mt-2 text-xs font-medium text-[var(--fg-muted)] group-hover:text-[var(--accent)]">{point.label}</span>
				</a>
			{/each}
		</div>
	{:else if chartType === 'line'}
		<div class="w-full overflow-hidden">
			<svg viewBox="0 0 600 200" class="h-60 w-full">
				<defs>
					<linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
						<stop offset="0%" stop-color="var(--accent)" stop-opacity="0.28" />
						<stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02" />
					</linearGradient>
				</defs>
				<!-- Subtle guides -->
				{#each [40, 85, 130, 170] as gy}
					<line x1="24" y1={gy} x2="576" y2={gy} stroke="var(--border)" stroke-dasharray={gy === 170 ? '' : '4 4'} stroke-width="1" />
				{/each}
				{#if areaPath}
					<path d={areaPath} fill="url(#areaGrad)" />
					<path d={linePath} fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
				{/if}
				{#each linePoints as pt, idx (pt.monthKey)}
					<g
						role="button"
						tabindex="0"
						aria-label="Open {pt.label} expenses: {formatCurrency(pt.total, currency)}"
						onmouseenter={() => (hoveredIdx = idx)}
						onmouseleave={() => (hoveredIdx = null)}
						onclick={() => void goto(`/expenses?month=${pt.monthKey}`)}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								void goto(`/expenses?month=${pt.monthKey}`);
							}
						}}
						class="cursor-pointer focus:outline-none"
					>
						<circle cx={pt.x} cy={pt.y} r={hoveredIdx === idx ? 7 : 5} fill="var(--surface)" stroke="var(--accent)" stroke-width="2.5" />
						<text x={pt.x} y={Math.max(12, pt.y - 11)} text-anchor="middle" fill="var(--fg)" font-size="11" font-weight="600">
							{formatShortCurrency(pt.total, currency)}
						</text>
						<text x={pt.x} y="192" text-anchor="middle" fill="var(--fg-subtle)" font-size="11" font-weight="500">
							{pt.label}
						</text>
					</g>
				{/each}
			</svg>
		</div>
	{:else if chartType === 'donut'}
		<CategoryDonutChart slices={categorySlices} {currency} />
	{:else}
		<div class="space-y-2 py-1">
			{#each categorySlices as slice (slice.name)}
				<a
					href="/expenses?category={encodeURIComponent(slice.name)}"
					class="block rounded-lg px-2 py-1.5 transition hover:bg-[var(--bg-subtle)]"
				>
					<div class="mb-1 flex items-center justify-between text-xs">
						<span class="flex items-center gap-2 font-medium text-[var(--fg)]">
							<span class="h-2.5 w-2.5 rounded-full" style="background-color: {slice.color};"></span>
							{slice.name}
						</span>
						<span class="tabular-nums text-[var(--fg-muted)]">
							<strong class="text-[var(--fg)]">{formatCurrency(slice.total, currency)}</strong> ({slice.percentage}%)
						</span>
					</div>
					<div class="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
						<div
							class="h-full rounded-full transition-all duration-300"
							style="width: {Math.max(3, (slice.total / maxCat) * 100)}%; background-color: {slice.color};"
						></div>
					</div>
				</a>
			{/each}
		</div>
	{/if}
</div>
