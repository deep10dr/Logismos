<script lang="ts">
	import type { MonthlyPoint } from '$lib/utils/analytics';
	import type { CurrencyCode } from '$lib/types';
	import { formatCurrency, formatShortCurrency } from '$lib/utils/format';

	interface Props {
		points: MonthlyPoint[];
		currency: CurrencyCode;
		budget?: number;
	}

	let { points, currency, budget = 0 }: Props = $props();
	let hoveredIndex = $state<number | null>(null);

	const maxVal = $derived(
		Math.max(
			budget > 0 ? budget * 1.15 : 0,
			...points.map((p) => p.total),
			500
		)
	);

	const gridTicks = $derived([0, 0.25, 0.5, 0.75, 1].map((t) => t * maxVal));
</script>

<div class="relative flex h-64 w-full flex-col">
	<!-- Hover tooltip -->
	<div class="mb-2 flex h-7 items-center justify-between text-xs">
		{#if hoveredIndex !== null && points[hoveredIndex]}
			{@const p = points[hoveredIndex]}
			<div class="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1">
				<span class="font-semibold text-[var(--fg)]">{p.label}</span>
				<span class="font-mono-num text-[var(--accent)] font-semibold">{formatCurrency(p.total, currency)}</span>
				<span class="text-[var(--fg-subtle)]">({p.count} items)</span>
			</div>
		{:else}
			<span class="text-[var(--fg-subtle)]">Hover a bar to inspect monthly spend</span>
		{/if}

		{#if budget > 0}
			<span class="inline-flex items-center gap-1.5 text-[11px] text-[var(--fg-subtle)]">
				<span class="h-0.5 w-3 border-t border-dashed border-amber-500"></span>
				Budget {formatShortCurrency(budget, currency)}
			</span>
		{/if}
	</div>

	<div class="relative flex flex-1 gap-3">
		<!-- Y axis labels -->
		<div class="flex flex-col-reverse justify-between pb-6 text-right text-[10px] font-medium text-[var(--fg-subtle)] tabular-nums">
			{#each gridTicks as tick}
				<span>{formatShortCurrency(tick, currency)}</span>
			{/each}
		</div>

		<!-- Chart Plot Area -->
		<div class="relative flex-1 pb-6">
			<!-- Horizontal grid lines -->
			<div class="pointer-events-none absolute inset-x-0 top-0 bottom-6 flex flex-col-reverse justify-between">
				{#each gridTicks as _, i}
					<div class="w-full border-t {i === 0 ? 'border-[var(--border-strong)]' : 'border-dashed border-[var(--border)]'}"></div>
				{/each}
			</div>

			<!-- Budget threshold line -->
			{#if budget > 0 && budget <= maxVal}
				<div
					class="pointer-events-none absolute inset-x-0 border-t border-dashed border-amber-500/80"
					style="top: {(1 - budget / maxVal) * 100}%;"
				></div>
			{/if}

			<!-- Bars -->
			<div class="relative z-10 flex h-full items-end justify-around gap-2 px-1 sm:gap-4">
				{#each points as point, i (point.monthKey)}
					{@const pct = Math.max(point.total > 0 ? 3 : 0, (point.total / maxVal) * 100)}
					{@const overBudget = budget > 0 && point.total > budget}
					<button
						type="button"
						class="group relative flex h-full flex-1 flex-col items-center justify-end focus:outline-none"
						aria-label="{point.label}: {formatCurrency(point.total, currency)}"
						onmouseenter={() => (hoveredIndex = i)}
						onmouseleave={() => (hoveredIndex = null)}
						onfocus={() => (hoveredIndex = i)}
						onblur={() => (hoveredIndex = null)}
					>
						<div class="flex h-full w-full max-w-[44px] items-end justify-center">
							<div
								class="w-full rounded-t-lg transition-all duration-300 {overBudget
									? 'bg-rose-500/85 group-hover:bg-rose-500'
									: i === points.length - 1
										? 'bg-[var(--accent)] group-hover:opacity-90'
										: 'bg-[var(--accent)]/40 group-hover:bg-[var(--accent)]/80'}"
								style="height: {pct}%;"
							></div>
						</div>
						<span
							class="absolute -bottom-5.5 text-[11px] font-medium transition {hoveredIndex === i || i === points.length - 1
								? 'text-[var(--fg)]'
								: 'text-[var(--fg-subtle)]'}"
						>
							{point.label}
						</span>
					</button>
				{/each}
			</div>
		</div>
	</div>
</div>
