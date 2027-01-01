<script lang="ts">
	import type { CategorySlice } from '$lib/utils/analytics';
	import type { CurrencyCode } from '$lib/types';
	import { formatCurrency } from '$lib/utils/format';
	import { goto } from '$app/navigation';

	interface Props {
		slices: CategorySlice[];
		currency: CurrencyCode;
	}

	let { slices, currency }: Props = $props();
	let hoveredIndex = $state<number | null>(null);

	function openCategory(name: string) {
		void goto(`/expenses?category=${encodeURIComponent(name)}`);
	}

	const radius = 64;
	const strokeWidth = 18;
	const circumference = 2 * Math.PI * radius;

	const totalAmount = $derived(slices.reduce((sum, s) => sum + s.total, 0));

	const arcs = $derived.by(() => {
		let cumulative = 0;
		return slices.map((slice) => {
			const fraction = totalAmount > 0 ? slice.total / totalAmount : 0;
			const dash = fraction * circumference;
			const offset = -cumulative * circumference;
			cumulative += fraction;
			return { ...slice, dash, offset };
		});
	});

	const activeSlice = $derived(hoveredIndex !== null ? arcs[hoveredIndex] : null);
</script>

{#if slices.length === 0}
	<div class="flex h-56 flex-col items-center justify-center text-center text-sm text-[var(--fg-subtle)]">
		No expenses recorded for this period yet.
	</div>
{:else}
	<div class="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
		<!-- SVG Donut -->
		<div class="relative flex h-44 w-44 shrink-0 items-center justify-center">
			<svg viewBox="0 0 168 168" class="h-full w-full -rotate-90">
				<circle
					cx="84"
					cy="84"
					r={radius}
					fill="none"
					stroke="var(--bg-subtle)"
					stroke-width={strokeWidth}
				/>
				{#each arcs as arc, i (arc.name)}
					<circle
						cx="84"
						cy="84"
						r={radius}
						fill="none"
						stroke={arc.color}
						stroke-width={hoveredIndex === i ? strokeWidth + 4 : strokeWidth}
						stroke-dasharray="{Math.max(0, arc.dash - 2)} {circumference}"
						stroke-dashoffset={arc.offset}
						stroke-linecap="butt"
						class="cursor-pointer transition-all duration-200"
						opacity={hoveredIndex === null || hoveredIndex === i ? 1 : 0.35}
						onmouseenter={() => (hoveredIndex = i)}
						onmouseleave={() => (hoveredIndex = null)}
						onclick={() => openCategory(arc.name)}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								openCategory(arc.name);
							}
						}}
						tabindex="0"
						role="button"
						aria-label="Open {arc.name} expenses: {formatCurrency(arc.total, currency)} ({arc.percentage}%)"
					/>
				{/each}
			</svg>
			<div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
				<span class="max-w-[100px] truncate text-[11px] font-medium text-[var(--fg-subtle)]">
					{activeSlice ? activeSlice.name : 'Total Spend'}
				</span>
				<span class="mt-0.5 text-lg font-semibold tracking-tight text-[var(--fg)] tabular-nums">
					{formatCurrency(activeSlice ? activeSlice.total : totalAmount, currency)}
				</span>
				{#if activeSlice}
					<span class="text-[11px] font-semibold" style="color: {activeSlice.color};">
						{activeSlice.percentage}%
					</span>
				{/if}
			</div>
		</div>

		<!-- Legend -->
		<ul class="w-full min-w-0 flex-1 space-y-2">
			{#each arcs.slice(0, 6) as arc, i (arc.name)}
				<li>
					<button
						type="button"
						class="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-[var(--bg-subtle)]"
						onmouseenter={() => (hoveredIndex = i)}
						onmouseleave={() => (hoveredIndex = null)}
						onclick={() => openCategory(arc.name)}
					>
						<div class="flex min-w-0 items-center gap-2.5">
							<span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background-color: {arc.color};"></span>
							<span class="truncate text-xs font-medium text-[var(--fg)]">{arc.name}</span>
						</div>
						<div class="flex shrink-0 items-center gap-2.5 tabular-nums">
							<span class="text-xs font-semibold text-[var(--fg)]">{formatCurrency(arc.total, currency)}</span>
							<span class="w-10 text-right text-[11px] text-[var(--fg-subtle)]">{arc.percentage}%</span>
						</div>
					</button>
				</li>
			{/each}
		</ul>
	</div>
{/if}
