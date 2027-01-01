<script lang="ts">
	import { workspace } from '$lib/stores/workspace.svelte';
	import {
		formatCurrency,
		formatFullMonthLabel,
		monthKeyFromDate,
		shiftMonthKey,
		todayIsoDate
	} from '$lib/utils/format';
	import { computeBudgetOverview } from '$lib/utils/ledger';
	import CategoryIcon from '$lib/components/CategoryIcon.svelte';
	import {
		AlertTriangle,
		CalendarClock,
		CheckCircle2,
		ChevronLeft,
		ChevronRight,
		Lock,
		Pencil,
		RotateCcw,
		Target,
		TrendingUp,
		X
	} from 'lucide-svelte';

	let selectedPeriod = $state<string>(monthKeyFromDate(todayIsoDate()));
	let editingKey = $state<string | null>(null); // '__overall__' or category_id
	let draftAmount = $state('');
	let draftNotes = $state('');
	let saving = $state(false);

	const fallbackOverallBudget = $derived.by(() => {
		if (workspace.effectiveScope === 'personal') return 0;
		return workspace.profile?.monthly_budget && workspace.profile.monthly_budget > 0
			? workspace.profile.monthly_budget
			: 0;
	});

	const overview = $derived(
		computeBudgetOverview({
			period: selectedPeriod,
			scope: workspace.effectiveScope,
			expenses: workspace.activeExpenses,
			categories: workspace.categories,
			budgetTargets: workspace.scopedBudgetTargets,
			fallbackOverallBudget
		})
	);

	const overallOverride = $derived(
		workspace.scopedBudgetTargets.find(
			(t) => t.period === selectedPeriod && t.category_id === null
		) ?? null
	);

	const currentMonthKey = $derived(monthKeyFromDate(todayIsoDate()));
	const isCurrentMonth = $derived(selectedPeriod === currentMonthKey);
	const pacingMarkerPct = $derived(Math.min(99, Math.max(1, Math.round(overview.elapsedFraction * 100))));

	const statusMeta = {
		on_track: { label: 'On pace', bg: 'var(--success-soft)', fg: 'var(--success)', bar: 'var(--success)' },
		caution: { label: 'Watch pace', bg: 'var(--warning-soft)', fg: 'var(--warning)', bar: 'var(--warning)' },
		over: { label: 'Over budget', bg: 'var(--danger-soft)', fg: 'var(--danger)', bar: 'var(--danger)' },
		unset: { label: 'Not set', bg: 'var(--bg-subtle)', fg: 'var(--fg-subtle)', bar: 'var(--fg-subtle)' }
	} as const;

	const overallStatus = $derived(statusMeta[overview.pacingStatus]);

	function startEditOverall() {
		editingKey = '__overall__';
		draftAmount = overview.totalLimit > 0 ? String(overview.totalLimit) : '';
		draftNotes = overallOverride?.notes ?? '';
	}

	function startEditCategory(categoryId: string, currentLimit: number | null, currentNotes: string) {
		editingKey = categoryId;
		draftAmount = currentLimit !== null ? String(currentLimit) : '';
		draftNotes = currentNotes;
	}

	function cancelEdit() {
		editingKey = null;
		draftAmount = '';
		draftNotes = '';
	}

	async function saveTarget(event: SubmitEvent) {
		event.preventDefault();
		if (!editingKey) return;
		const numeric = Number(draftAmount);
		if (!Number.isFinite(numeric) || numeric < 0) return;

		saving = true;
		try {
			const ok = await workspace.saveBudgetTarget({
				period: selectedPeriod,
				visibility: workspace.effectiveScope,
				category_id: editingKey === '__overall__' ? null : editingKey,
				amount: Math.round(numeric * 100) / 100,
				notes: draftNotes.trim()
			});
			if (ok) cancelEdit();
		} finally {
			saving = false;
		}
	}

	async function clearOverride(categoryId: string | null) {
		const target = workspace.scopedBudgetTargets.find(
			(t) => t.period === selectedPeriod && (t.category_id ?? null) === categoryId
		);
		if (!target) return;
		await workspace.deleteBudgetTarget(target.id);
		if (editingKey === (categoryId ?? '__overall__')) cancelEdit();
	}

	function getCategoryOverride(categoryId: string) {
		return workspace.scopedBudgetTargets.find(
			(t) => t.period === selectedPeriod && t.category_id === categoryId
		);
	}
</script>

<svelte:head>
	<title>Budgets — Logismos</title>
</svelte:head>

<div class="animate-fade-in space-y-6">
	<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight text-[var(--fg)]">Budgets</h1>
			<p class="mt-0.5 flex items-center gap-1.5 text-sm text-[var(--fg-muted)]">
				{#if workspace.effectiveScope === 'personal'}
					<Lock class="h-3.5 w-3.5 text-[var(--accent)]" />
					Private personal budget pacing — visible only to you.
				{:else}
					Track household spending pace, category caps, and safe daily allowance.
				{/if}
			</p>
		</div>

		<div class="flex items-center gap-2">
			<button
				type="button"
				class="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--fg-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]"
				aria-label="Previous month"
				onclick={() => {
					selectedPeriod = shiftMonthKey(selectedPeriod, -1);
					cancelEdit();
				}}
			>
				<ChevronLeft class="h-4 w-4" />
			</button>
			<span class="min-w-[140px] text-center text-sm font-semibold text-[var(--fg)]">
				{formatFullMonthLabel(selectedPeriod)}
			</span>
			<button
				type="button"
				class="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--fg-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]"
				aria-label="Next month"
				onclick={() => {
					selectedPeriod = shiftMonthKey(selectedPeriod, 1);
					cancelEdit();
				}}
			>
				<ChevronRight class="h-4 w-4" />
			</button>
			{#if !isCurrentMonth}
				<button
					type="button"
					class="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
					onclick={() => {
						selectedPeriod = currentMonthKey;
						cancelEdit();
					}}
				>
					Today
				</button>
			{/if}
		</div>
	</div>

	<!-- Overall Monthly Budget Card with Today Pacing Marker -->
	<div class="card p-5 sm:p-6">
		<div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
			<div>
				<div class="flex flex-wrap items-center gap-2">
					<Target class="h-4 w-4 text-[var(--accent)]" />
					<h2 class="text-sm font-semibold text-[var(--fg)]">
						{workspace.effectiveScope === 'personal' ? 'Personal Monthly Budget' : 'Household Monthly Budget'}
					</h2>
					<span
						class="rounded-full px-2 py-0.5 text-[11px] font-semibold"
						style="background: {overallStatus.bg}; color: {overallStatus.fg};"
					>
						{overallStatus.label}
					</span>
					{#if overview.limitSource === 'override'}
						<span class="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--info)]">
							Monthly target
						</span>
					{:else if overview.limitSource === 'default'}
						<span class="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--fg-subtle)]">
							Default
						</span>
					{/if}
				</div>
				<div class="mt-2 flex flex-wrap items-baseline gap-2 tabular-nums">
					<span class="text-3xl font-bold tracking-tight text-[var(--fg)]">
						{formatCurrency(overview.totalSpent, workspace.currency)}
					</span>
					<span class="text-sm text-[var(--fg-subtle)]">
						of {overview.totalLimit > 0 ? formatCurrency(overview.totalLimit, workspace.currency) : 'no budget set'}
					</span>
				</div>
				{#if overview.investmentSpent > 0}
					<p class="mt-1 flex items-center gap-1.5 text-xs text-[var(--fg-subtle)] tabular-nums">
						<TrendingUp class="h-3.5 w-3.5 text-[var(--info)]" />
						Expenses {formatCurrency(overview.expenseOnlySpent, workspace.currency)} · Investments {formatCurrency(overview.investmentSpent, workspace.currency)}
					</p>
				{/if}
			</div>

			{#if workspace.canEditBudgets}
				<div class="flex items-center gap-2">
					{#if overallOverride}
						<button
							type="button"
							class="btn-ghost text-xs"
							title="Revert to default budget"
							onclick={() => void clearOverride(null)}
						>
							<RotateCcw class="h-3.5 w-3.5" />
							Reset
						</button>
					{/if}
					<button type="button" class="btn-secondary text-xs" onclick={startEditOverall}>
						<Pencil class="h-3.5 w-3.5" />
						{overview.totalLimit > 0 ? 'Adjust budget' : 'Set budget'}
					</button>
				</div>
			{/if}
		</div>

		{#if editingKey === '__overall__'}
			<form class="mt-4 flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3 sm:flex-row sm:items-end" onsubmit={saveTarget}>
				<div class="flex-1">
					<label for="overall-budget" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
						Target for {formatFullMonthLabel(selectedPeriod)} ({workspace.currency})
					</label>
					<input
						id="overall-budget"
						type="number"
						step="0.01"
						min="0"
						required
						class="input-field tabular-nums"
						bind:value={draftAmount}
						placeholder="e.g. 88800"
					/>
				</div>
				<div class="flex-1">
					<label for="overall-notes" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Note (optional)</label>
					<input
						id="overall-notes"
						type="text"
						maxlength="240"
						class="input-field"
						bind:value={draftNotes}
						placeholder="e.g. Festival month buffer"
					/>
				</div>
				<div class="flex items-center gap-2">
					<button type="submit" class="btn-primary px-4 py-2 text-xs" disabled={saving}>
						{saving ? 'Saving…' : 'Save'}
					</button>
					<button type="button" class="btn-ghost p-2" aria-label="Cancel" onclick={cancelEdit}>
						<X class="h-4 w-4" />
					</button>
				</div>
			</form>
		{/if}

		<!-- Progress Bar with Today Pacing Line -->
		{#if overview.totalLimit > 0}
			<div class="mt-5">
				<div class="relative h-3.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
					<div
						class="h-full rounded-full transition-all duration-300"
						style="width: {Math.min(100, overview.pctUsed)}%; background: {overallStatus.bar};"
					></div>
					{#if isCurrentMonth}
						<div
							class="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[var(--fg)] shadow-sm"
							style="left: {pacingMarkerPct}%;"
							title="Today ({pacingMarkerPct}% through month)"
						></div>
					{/if}
				</div>
				<div class="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fg-subtle)] tabular-nums">
					<span>{overview.pctUsed}% used</span>
					{#if isCurrentMonth}
						<span class="inline-flex items-center gap-1">
							<CalendarClock class="h-3.5 w-3.5" />
							Today marker: {pacingMarkerPct}% of month elapsed (Day {overview.elapsedDays}/{overview.totalDays})
						</span>
					{:else}
						<span>{selectedPeriod < currentMonthKey ? 'Closed month' : 'Upcoming month'}</span>
					{/if}
				</div>
			</div>
		{/if}

		<!-- Money Manager KPI Strip -->
		<div class="mt-5 grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-3">
			<div class="rounded-xl bg-[var(--bg-subtle)] px-4 py-3">
				<p class="text-[11px] font-medium text-[var(--fg-subtle)] uppercase">
					{overview.remaining >= 0 ? 'Remaining' : 'Over Budget By'}
				</p>
				<p
					class="mt-0.5 text-lg font-bold tabular-nums"
					style={overview.totalLimit <= 0
						? 'color: var(--fg-subtle);'
						: overview.remaining >= 0
							? 'color: var(--success);'
							: 'color: var(--danger);'}
				>
					{overview.totalLimit > 0 ? formatCurrency(Math.abs(overview.remaining), workspace.currency) : '—'}
				</p>
			</div>

			<div class="rounded-xl bg-[var(--bg-subtle)] px-4 py-3">
				<p class="text-[11px] font-medium text-[var(--fg-subtle)] uppercase">Safe Daily Allowance</p>
				<p class="mt-0.5 text-lg font-bold text-[var(--fg)] tabular-nums">
					{#if overview.totalLimit > 0 && overview.remainingDays > 0}
						{formatCurrency(overview.safeDailyAllowance, workspace.currency)}
					{:else}
						—
					{/if}
				</p>
				<p class="text-[10px] text-[var(--fg-subtle)]">
					{overview.remainingDays > 0 ? `across ${overview.remainingDays} day${overview.remainingDays === 1 ? '' : 's'} left` : 'Month ended'}
				</p>
			</div>

			<div class="rounded-xl bg-[var(--bg-subtle)] px-4 py-3">
				<p class="text-[11px] font-medium text-[var(--fg-subtle)] uppercase">Avg Daily Spend</p>
				<p class="mt-0.5 text-lg font-bold text-[var(--fg)] tabular-nums">
					{overview.elapsedDays > 0 ? formatCurrency(overview.avgDailySpend, workspace.currency) : '—'}
				</p>
				<p class="text-[10px] text-[var(--fg-subtle)]">
					{overview.elapsedDays > 0 ? `over ${overview.elapsedDays} elapsed day${overview.elapsedDays === 1 ? '' : 's'}` : 'Not started'}
				</p>
			</div>
		</div>
	</div>

	<!-- Category Budgets -->
	<div class="card overflow-hidden">
		<div class="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
			<div>
				<h2 class="text-sm font-semibold text-[var(--fg)]">Category Budgets</h2>
				<p class="text-xs text-[var(--fg-subtle)]">
					{#if workspace.effectiveScope === 'personal'}
						Set optional personal caps for {formatFullMonthLabel(selectedPeriod)} without affecting family budgets.
					{:else if workspace.isAdmin}
						Click any category limit to override just {formatFullMonthLabel(selectedPeriod)}.
					{:else}
						Household category targets managed by your Admin.
					{/if}
				</p>
			</div>
		</div>

		<div class="divide-y divide-[var(--border)]">
			{#each overview.categories as row (row.categoryId)}
				{@const st = statusMeta[row.status]}
				{@const override = getCategoryOverride(row.categoryId)}
				<div class="px-5 py-4 transition hover:bg-[var(--surface-hover)]">
					<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
						<div class="flex min-w-0 items-center gap-3">
							<CategoryIcon icon={row.icon} color={row.color} size="sm" />
							<div class="min-w-0">
								<div class="flex flex-wrap items-center gap-2">
									<a
										href="/expenses?category={encodeURIComponent(row.categoryName)}&month={selectedPeriod}&view=table"
										class="truncate text-sm font-semibold text-[var(--fg)] hover:text-[var(--accent)]"
									>
										{row.categoryName}
									</a>
									{#if row.status === 'over'}
										<span class="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold" style="background: var(--danger-soft); color: var(--danger);">
											<AlertTriangle class="h-2.5 w-2.5" />
											Over
										</span>
									{:else if row.status === 'on_track'}
										<span class="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold" style="background: var(--success-soft); color: var(--success);">
											<CheckCircle2 class="h-2.5 w-2.5" />
											On pace
										</span>
									{/if}
									{#if row.source === 'override'}
										<span class="rounded bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--info)]">Override</span>
									{/if}
								</div>
								<p class="text-xs text-[var(--fg-subtle)] tabular-nums">
									{row.count} transaction{row.count === 1 ? '' : 's'}
									{#if row.notes} · {row.notes}{/if}
								</p>
							</div>
						</div>

						<div class="flex items-center justify-between gap-3 sm:justify-end">
							<div class="text-left tabular-nums sm:text-right">
								<p class="text-sm font-semibold text-[var(--fg)]">
									{formatCurrency(row.spent, workspace.currency)}
									<span class="text-xs font-normal text-[var(--fg-subtle)]">
										/ {row.limit !== null ? formatCurrency(row.limit, workspace.currency) : 'No cap'}
									</span>
								</p>
								{#if row.remaining !== null}
									<p class="text-[11px] font-medium" style="color: {row.remaining >= 0 ? 'var(--success)' : 'var(--danger)'};">
										{row.remaining >= 0
											? `${formatCurrency(row.remaining, workspace.currency)} left`
											: `${formatCurrency(Math.abs(row.remaining), workspace.currency)} over`}
									</p>
								{/if}
							</div>

							{#if workspace.canEditBudgets}
								<div class="flex items-center gap-1">
									{#if override}
										<button
											type="button"
											title="Clear monthly override"
											aria-label="Reset {row.categoryName} budget"
											class="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]"
											onclick={() => void clearOverride(row.categoryId)}
										>
											<RotateCcw class="h-3.5 w-3.5" />
										</button>
									{/if}
									<button
										type="button"
										title="Set limit for {row.categoryName}"
										aria-label="Edit {row.categoryName} budget"
										class="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--info-soft)] hover:text-[var(--info)]"
										onclick={() => startEditCategory(row.categoryId, row.limit, row.notes)}
									>
										<Pencil class="h-3.5 w-3.5" />
									</button>
								</div>
							{/if}
						</div>
					</div>

					{#if row.limit !== null && row.limit > 0}
						<div class="relative mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
							<div
								class="h-full rounded-full transition-all duration-300"
								style="width: {Math.min(100, row.pct)}%; background: {st.bar};"
							></div>
							{#if isCurrentMonth}
								<div
									class="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[var(--fg)]/75"
									style="left: {pacingMarkerPct}%;"
								></div>
							{/if}
						</div>
					{/if}

					{#if editingKey === row.categoryId}
						<form class="mt-3 flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3 sm:flex-row sm:items-end" onsubmit={saveTarget}>
							<div class="flex-1">
								<label for="cat-limit-{row.categoryId}" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
									Limit for {row.categoryName} ({formatFullMonthLabel(selectedPeriod)})
								</label>
								<input
									id="cat-limit-{row.categoryId}"
									type="number"
									step="0.01"
									min="0"
									required
									class="input-field tabular-nums"
									bind:value={draftAmount}
								/>
							</div>
							<div class="flex-1">
								<label for="cat-notes-{row.categoryId}" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Note (optional)</label>
								<input
									id="cat-notes-{row.categoryId}"
									type="text"
									maxlength="240"
									class="input-field"
									bind:value={draftNotes}
								/>
							</div>
							<div class="flex items-center gap-2">
								<button type="submit" class="btn-primary px-4 py-2 text-xs" disabled={saving}>
									{saving ? 'Saving…' : 'Save'}
								</button>
								<button type="button" class="btn-ghost p-2" aria-label="Cancel" onclick={cancelEdit}>
									<X class="h-4 w-4" />
								</button>
							</div>
						</form>
					{/if}
				</div>
			{/each}
		</div>
	</div>
</div>
