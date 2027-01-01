<script lang="ts">
	import type { CurrencyCode } from '$lib/types';
	import type { QuarterComparisonPoint } from '$lib/utils/analytics';
	import { formatCurrency, formatShortCurrency } from '$lib/utils/format';

	interface Props {
		data: QuarterComparisonPoint[];
		currency: CurrencyCode;
		currentYear?: number;
	}

	let { data, currency, currentYear = new Date().getFullYear() }: Props = $props();
	const prevYear = $derived(currentYear - 1);
	const maxVal = $derived(Math.max(...data.flatMap((d) => [d.currentYear, d.previousYear]), 100));
</script>

<div class="space-y-4">
	<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
		<div class="flex items-center gap-4">
			<span class="inline-flex items-center gap-1.5 font-medium text-[var(--fg)]">
				<span class="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]"></span>
				{currentYear}
			</span>
			<span class="inline-flex items-center gap-1.5 font-medium text-[var(--fg-muted)]">
				<span class="h-2.5 w-2.5 rounded-sm bg-[#d4d7e0] dark:bg-[#363945]"></span>
				{prevYear}
			</span>
		</div>
		<span class="text-[11px] text-[var(--fg-subtle)]">Click a bar to open quarter</span>
	</div>

	<div class="grid grid-cols-4 gap-3 pt-4 sm:gap-5">
		{#each data as q (q.quarter)}
			{@const curPct = Math.max(q.currentYear > 0 ? 6 : 2, (q.currentYear / maxVal) * 100)}
			{@const prevPct = Math.max(q.previousYear > 0 ? 6 : 2, (q.previousYear / maxVal) * 100)}
			<div class="flex flex-col items-center">
				<div class="flex h-40 w-full items-end justify-center gap-1.5 sm:gap-2">
					<!-- Previous Year Bar -->
					<a
						href="/expenses?quarter={prevYear}-{q.quarter}"
						class="group flex h-full w-6 flex-col items-center justify-end sm:w-8"
						title="Open {q.quarter} {prevYear} expenses: {formatCurrency(q.previousYear, currency)}"
					>
						<span class="mb-1 text-[9px] text-[var(--fg-subtle)] tabular-nums">
							{q.previousYear > 0 ? formatShortCurrency(q.previousYear, currency) : '—'}
						</span>
						<div
							class="w-full rounded-t-md bg-[#d4d7e0] transition-all duration-300 group-hover:opacity-80 dark:bg-[#363945]"
							style="height: {prevPct}%;"
						></div>
					</a>

					<!-- Current Year Bar -->
					<a
						href="/expenses?quarter={currentYear}-{q.quarter}"
						class="group flex h-full w-6 flex-col items-center justify-end sm:w-8"
						title="Open {q.quarter} {currentYear} expenses: {formatCurrency(q.currentYear, currency)}"
					>
						<span class="mb-1 text-[9px] font-semibold text-[var(--fg)] tabular-nums">
							{q.currentYear > 0 ? formatShortCurrency(q.currentYear, currency) : '—'}
						</span>
						<div
							class="w-full rounded-t-md bg-[var(--accent)] transition-all duration-300 group-hover:opacity-85"
							style="height: {curPct}%;"
						></div>
					</a>
				</div>

				<div class="mt-2.5 flex flex-col items-center gap-0.5">
					<span class="text-xs font-semibold text-[var(--fg)]">{q.quarter}</span>
					{#if q.deltaPct !== null && q.currentYear > 0}
						<span
							class="rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"
							style={q.deltaPct > 0
								? 'background: var(--danger-soft); color: var(--danger);'
								: 'background: var(--success-soft); color: var(--success);'}
						>
							{q.deltaPct > 0 ? `+${q.deltaPct}%` : `${q.deltaPct}%`}
						</span>
					{:else}
						<span class="text-[10px] text-[var(--fg-subtle)]">—</span>
					{/if}
				</div>
			</div>
		{/each}
	</div>
</div>
