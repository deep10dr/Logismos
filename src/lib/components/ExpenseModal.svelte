<script lang="ts">
	import { workspace } from '$lib/stores/workspace.svelte';
	import {
		CURRENCY_CODES,
		COMPOUNDING_TYPES,
		EXPENSE_STATUSES,
		EXPENSE_VISIBILITIES,
		PAYMENT_METHODS,
		RECURRING_FREQUENCIES,
		expenseInputSchema
	} from '$lib/validation';
	import {
		CURRENCY_META,
		FREQUENCY_LABELS,
		PAYMENT_METHOD_LABELS,
		VISIBILITY_LABELS,
		formatCurrency,
		todayIsoDate
	} from '$lib/utils/format';
	import { COMPOUNDING_LABELS, calculateInvestmentReturn } from '$lib/utils/returns';
	import { generateUuid } from '$lib/utils/security';
	import type {
		CompoundingType,
		CurrencyCode,
		EntryType,
		ExpenseStatus,
		ExpenseVisibility,
		PaymentMethod,
		RecurringFrequency
	} from '$lib/types';
	import { X, Save, Plus, Repeat, TrendingUp } from 'lucide-svelte';

	const HOUSEHOLD_METHODS: PaymentMethod[] = ['credit_card', 'debit_card', 'cash', 'upi', 'bank_transfer', 'wallet', 'other'];

	const QUICK_TEMPLATES = [
		{ label: 'Home Rent', category: 'House Rent', recurring: true, frequency: 'monthly' as RecurringFrequency, method: 'upi' as PaymentMethod, entryType: 'expense' as EntryType, compounding: null as CompoundingType | null },
		{ label: 'FD', category: 'FD', recurring: true, frequency: 'monthly' as RecurringFrequency, method: 'upi' as PaymentMethod, entryType: 'investment' as EntryType, compounding: 'quarterly' as CompoundingType },
		{ label: 'Chit Fund', category: 'Chit Fund', recurring: true, frequency: 'monthly' as RecurringFrequency, method: 'upi' as PaymentMethod, entryType: 'investment' as EntryType, compounding: 'chit_dividend' as CompoundingType },
		{ label: 'PG Rent', category: 'PG Rent', recurring: true, frequency: 'monthly' as RecurringFrequency, method: 'upi' as PaymentMethod, entryType: 'expense' as EntryType, compounding: null as CompoundingType | null },
		{ label: 'Groceries', category: 'Groceries', recurring: false, frequency: 'weekly' as RecurringFrequency, method: 'cash' as PaymentMethod, entryType: 'expense' as EntryType, compounding: null as CompoundingType | null }
	];

	let title = $state('');
	let merchant = $state('');
	let amount = $state('');
	let currency = $state<CurrencyCode>('INR');
	let expenseDate = $state(todayIsoDate());
	let categoryName = $state('');
	let subcategoryName = $state('');
	let contributorName = $state('');
	let paymentMethod = $state<PaymentMethod>('debit_card');
	let status = $state<ExpenseStatus>('cleared');
	let isRecurring = $state(false);
	let recurringFrequency = $state<RecurringFrequency>('monthly');
	let dueDay = $state('');
	let visibility = $state<ExpenseVisibility>('family');
	let entryType = $state<EntryType>('expense');
	let compounding = $state<CompoundingType>('quarterly');
	let interestRate = $state('');
	let tenureMonths = $state('');
	let expectedReturn = $state('');
	let notes = $state('');
	let tagsInput = $state('');
	let idempotencyKey = $state(generateUuid());

	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);

	const isEditing = $derived(Boolean(workspace.editingExpense));
	const availableVisibilities = $derived<ExpenseVisibility[]>(
		workspace.isAdmin ? [...EXPENSE_VISIBILITIES] : ['family', 'guest_summary', 'personal']
	);
	const availableSubcategories = $derived(workspace.getSubcategoriesForCategory(categoryName));
	const returnPreview = $derived(
		entryType === 'investment' && Number(amount) > 0
			? calculateInvestmentReturn({
					amount: Number(amount),
					compounding,
					interestRate: interestRate === '' ? null : Number(interestRate),
					tenureMonths: tenureMonths === '' ? null : Number(tenureMonths),
					expectedReturn: expectedReturn === '' ? null : Number(expectedReturn)
				})
			: null
	);

	$effect(() => {
		if (workspace.addModalOpen) {
			errors = {};
			if (workspace.editingExpense) {
				const exp = workspace.editingExpense;
				title = exp.title;
				merchant = exp.merchant;
				amount = String(exp.amount);
				currency = exp.currency;
				expenseDate = exp.expense_date;
				categoryName = exp.category_name;
				subcategoryName = exp.subcategory_name ?? '';
				contributorName = exp.contributor_name || workspace.familyMembers[0]?.display_name || workspace.profile?.display_name || 'Self';
				paymentMethod = exp.payment_method === 'card' ? 'credit_card' : exp.payment_method;
				status = exp.status;
				isRecurring = exp.is_recurring;
				recurringFrequency = exp.recurring_frequency ?? 'monthly';
				dueDay = exp.due_day ? String(exp.due_day) : '';
				visibility = exp.visibility;
				entryType = exp.entry_type ?? 'expense';
				compounding = exp.compounding ?? 'quarterly';
				interestRate = exp.interest_rate !== null && exp.interest_rate !== undefined ? String(exp.interest_rate) : '';
				tenureMonths = exp.tenure_months !== null && exp.tenure_months !== undefined ? String(exp.tenure_months) : '';
				expectedReturn = exp.expected_return !== null && exp.expected_return !== undefined ? String(exp.expected_return) : '';
				notes = exp.notes;
				tagsInput = exp.tags.join(', ');
				idempotencyKey = exp.idempotency_key ?? generateUuid();
			} else {
				title = '';
				merchant = '';
				amount = '';
				currency = workspace.currency;
				expenseDate = todayIsoDate();
				categoryName = workspace.categories[0]?.name ?? 'Groceries';
				subcategoryName = '';
				contributorName = workspace.profile?.display_name || workspace.familyMembers[0]?.display_name || 'Self';
				paymentMethod = 'upi';
				status = 'cleared';
				isRecurring = false;
				recurringFrequency = 'monthly';
				dueDay = '';
				visibility = workspace.effectiveScope === 'personal' ? 'personal' : 'family';
				entryType = 'expense';
				compounding = 'quarterly';
				interestRate = '';
				tenureMonths = '';
				expectedReturn = '';
				notes = '';
				tagsInput = '';
				idempotencyKey = generateUuid();
			}
		}
	});

	function applyTemplate(tpl: (typeof QUICK_TEMPLATES)[number]) {
		title = tpl.label;
		const matched = workspace.categories.find((c) => c.name.toLowerCase() === tpl.category.toLowerCase());
		if (matched) categoryName = matched.name;
		isRecurring = tpl.recurring;
		recurringFrequency = tpl.frequency;
		paymentMethod = tpl.method;
		entryType = tpl.entryType;
		if (tpl.compounding) compounding = tpl.compounding;
	}

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (submitting) return;
		errors = {};

		const tags = tagsInput
			.split(',')
			.map((t) => t.trim())
			.filter(Boolean)
			.slice(0, 10);

		const matchedCategory = workspace.categories.find(
			(c) => c.name.toLowerCase() === categoryName.toLowerCase()
		);
		const matchedSubcategory = subcategoryName
			? availableSubcategories.find((s) => s.name.toLowerCase() === subcategoryName.toLowerCase())
			: null;
		const matchedMember = workspace.familyMembers.find(
			(m) => m.display_name.toLowerCase() === contributorName.toLowerCase()
		);

		const parsed = expenseInputSchema.safeParse({
			title,
			merchant,
			amount,
			currency,
			expense_date: expenseDate,
			category_id: matchedCategory?.id ?? null,
			category_name: categoryName,
			subcategory_id: matchedSubcategory?.id ?? null,
			subcategory_name: subcategoryName.trim() || null,
			payment_method: paymentMethod,
			status,
			contributor_id: matchedMember?.id ?? null,
			contributor_name: contributorName || 'Self',
			is_recurring: isRecurring,
			recurring_frequency: isRecurring ? recurringFrequency : null,
			due_day: isRecurring ? dueDay : null,
			visibility,
			entry_type: entryType,
			compounding: entryType === 'investment' ? compounding : null,
			interest_rate: entryType === 'investment' ? interestRate : null,
			tenure_months: entryType === 'investment' ? tenureMonths : null,
			expected_return: entryType === 'investment' ? expectedReturn : null,
			notes,
			tags,
			idempotency_key: idempotencyKey
		});

		if (!parsed.success) {
			const nextErrors: Record<string, string> = {};
			for (const issue of parsed.error.issues) {
				const key = String(issue.path[0] ?? 'form');
				if (!nextErrors[key]) nextErrors[key] = issue.message;
			}
			errors = nextErrors;
			return;
		}

		submitting = true;
		try {
			if (workspace.editingExpense) {
				const ok = await workspace.updateExpense(
					workspace.editingExpense.id,
					parsed.data,
					workspace.editingExpense.version
				);
				if (ok) workspace.closeExpenseModal();
			} else {
				const created = await workspace.createExpense(parsed.data);
				if (created) workspace.closeExpenseModal();
			}
		} finally {
			submitting = false;
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && workspace.addModalOpen) {
			workspace.closeExpenseModal();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if workspace.addModalOpen}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="expense-modal-title"
	>
		<div class="animate-scale-in relative max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] shadow-[var(--shadow-pop)]">
			<!-- Header -->
			<div class="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-elevated)]/95 px-6 py-4 backdrop-blur-sm">
				<div>
					<h2 id="expense-modal-title" class="text-base font-semibold text-[var(--fg)]">
						{isEditing ? 'Edit Expense' : 'Add Expense'}
					</h2>
					<p class="mt-0.5 text-xs text-[var(--fg-subtle)]">
						Track who paid, payment method, and whether it repeats regularly.
					</p>
				</div>
				<button
					type="button"
					aria-label="Close modal"
					class="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]"
					onclick={() => workspace.closeExpenseModal()}
				>
					<X class="h-4.5 w-4.5" />
				</button>
			</div>

			<form onsubmit={handleSubmit} class="space-y-4 px-6 py-5" novalidate>
				{#if !isEditing}
					<div>
						<p class="mb-1.5 text-[11px] font-medium text-[var(--fg-subtle)]">Quick fill regular expense</p>
						<div class="flex flex-wrap gap-1.5">
							{#each QUICK_TEMPLATES as tpl (tpl.label)}
								<button
									type="button"
									class="rounded-full border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
									onclick={() => applyTemplate(tpl)}
								>
									{tpl.label}
								</button>
							{/each}
						</div>
					</div>
				{/if}

				<!-- Title -->
				<div>
					<label for="exp-title" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
						Title <span class="text-red-500">*</span>
					</label>
					<input
						id="exp-title"
						type="text"
						class="input-field"
						placeholder="e.g. Monthly Home Rent, School Fee, Groceries"
						bind:value={title}
						maxlength="120"
						required
					/>
					{#if errors.title}
						<p class="mt-1 text-xs text-[var(--danger)]">{errors.title}</p>
					{/if}
				</div>

				<!-- Amount + Currency + Date -->
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
					<div>
						<label for="exp-amount" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
							Amount <span class="text-red-500">*</span>
						</label>
						<input
							id="exp-amount"
							type="number"
							step="0.01"
							min="0.01"
							class="input-field tabular-nums"
							placeholder="0.00"
							bind:value={amount}
							required
						/>
						{#if errors.amount}
							<p class="mt-1 text-xs text-[var(--danger)]">{errors.amount}</p>
						{/if}
					</div>

					<div>
						<label for="exp-currency" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Currency</label>
						<select id="exp-currency" class="input-field" bind:value={currency}>
							{#each CURRENCY_CODES as code}
								<option value={code}>{code} ({CURRENCY_META[code].symbol})</option>
							{/each}
						</select>
					</div>

					<div>
						<label for="exp-date" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
							Date <span class="text-red-500">*</span>
						</label>
						<input id="exp-date" type="date" class="input-field tabular-nums" bind:value={expenseDate} required />
					</div>
				</div>

				<!-- Contributor (Who gave the money?) + Category -->
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="exp-contributor" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
							Contributor (Who Paid?) <span class="text-red-500">*</span>
						</label>
						<select id="exp-contributor" class="input-field" bind:value={contributorName}>
							{#each workspace.familyMembers as member (member.id)}
								<option value={member.display_name}>{member.display_name} ({member.relation})</option>
							{/each}
							{#if !workspace.familyMembers.some((m) => m.display_name === contributorName)}
								<option value={contributorName || 'Self'}>{contributorName || 'Self'}</option>
							{/if}
						</select>
					</div>

					<div>
						<label for="exp-category" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
							Category <span class="text-red-500">*</span>
						</label>
						<select
							id="exp-category"
							class="input-field"
							bind:value={categoryName}
							onchange={() => {
								if (!workspace.getSubcategoriesForCategory(categoryName).some((s) => s.name === subcategoryName)) {
									subcategoryName = '';
								}
							}}
						>
							{#each workspace.categories as cat (cat.id)}
								<option value={cat.name}>{cat.name}</option>
							{/each}
							{#if !workspace.categories.some((c) => c.name === categoryName)}
								<option value={categoryName}>{categoryName}</option>
							{/if}
						</select>
					</div>
				</div>

				<!-- Subcategory (optional hierarchical label) -->
				<div>
					<label for="exp-subcategory" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
						Subcategory <span class="text-[var(--fg-subtle)]">(optional)</span>
					</label>
					{#if availableSubcategories.length > 0}
						<select id="exp-subcategory" class="input-field" bind:value={subcategoryName}>
							<option value="">None</option>
							{#each availableSubcategories as sub (sub.id)}
								<option value={sub.name}>{sub.name}</option>
							{/each}
							{#if subcategoryName && !availableSubcategories.some((s) => s.name === subcategoryName)}
								<option value={subcategoryName}>{subcategoryName}</option>
							{/if}
						</select>
					{:else}
						<input
							id="exp-subcategory"
							type="text"
							class="input-field"
							placeholder="No subcategories yet — optional label (or add in Settings)"
							bind:value={subcategoryName}
							maxlength="40"
						/>
					{/if}
				</div>

				<!-- Payment Method + Merchant -->
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="exp-method" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Payment Method</label>
						<select id="exp-method" class="input-field" bind:value={paymentMethod}>
							{#each HOUSEHOLD_METHODS as method}
								<option value={method}>{PAYMENT_METHOD_LABELS[method]}</option>
							{/each}
						</select>
					</div>

					<div>
						<label for="exp-merchant" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Paid To / Vendor</label>
						<input id="exp-merchant" type="text" class="input-field" placeholder="e.g. Landlord, School, Bank" bind:value={merchant} maxlength="80" />
					</div>
				</div>

				<!-- Recurring / Regular Expense Toggle -->
				<div class="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)]/70 p-3.5">
					<label class="flex cursor-pointer items-center justify-between gap-3">
						<span class="flex items-center gap-2 text-xs font-semibold text-[var(--fg)]">
							<Repeat class="h-4 w-4 text-[var(--accent)]" />
							Regular / Recurring expense (Rent, EMI, School, Bill)
						</span>
						<input type="checkbox" class="h-4 w-4 accent-[var(--accent)]" bind:checked={isRecurring} />
					</label>

					{#if isRecurring}
						<div class="mt-3 grid grid-cols-2 gap-3 border-t border-[var(--border)] pt-3">
							<div>
								<label for="exp-freq" class="mb-1 block text-[11px] font-medium text-[var(--fg-subtle)]">Frequency</label>
								<select id="exp-freq" class="input-field py-1.5 text-xs" bind:value={recurringFrequency}>
									{#each RECURRING_FREQUENCIES as freq}
										<option value={freq}>{FREQUENCY_LABELS[freq]}</option>
									{/each}
								</select>
							</div>
							<div>
								<label for="exp-due" class="mb-1 block text-[11px] font-medium text-[var(--fg-subtle)]">Due day (1–31)</label>
								<input id="exp-due" type="number" min="1" max="31" class="input-field py-1.5 text-xs tabular-nums" placeholder="e.g. 5" bind:value={dueDay} />
							</div>
						</div>
					{/if}
				</div>

				<!-- Investment / Return Calculator (FD, Chit Fund, etc.) -->
				<div class="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)]/70 p-3.5">
					<label class="flex cursor-pointer items-center justify-between gap-3">
						<span class="flex items-center gap-2 text-xs font-semibold text-[var(--fg)]">
							<TrendingUp class="h-4 w-4 text-[var(--accent)]" />
							Investment / Return Calculator (FD, Chit Fund, Interest, Turnover)
						</span>
						<input
							type="checkbox"
							class="h-4 w-4 accent-[var(--accent)]"
							checked={entryType === 'investment'}
							onchange={(e) => {
								entryType = (e.currentTarget as HTMLInputElement).checked ? 'investment' : 'expense';
							}}
						/>
					</label>

					{#if entryType === 'investment'}
						<div class="mt-3 space-y-3 border-t border-[var(--border)] pt-3">
							<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
								<div class="sm:col-span-2">
									<label for="exp-comp" class="mb-1 block text-[11px] font-medium text-[var(--fg-subtle)]">Calculation Method</label>
									<select id="exp-comp" class="input-field py-1.5 text-xs" bind:value={compounding}>
										{#each COMPOUNDING_TYPES as mode}
											<option value={mode}>{COMPOUNDING_LABELS[mode]}</option>
										{/each}
									</select>
								</div>
								<div>
									<label for="exp-rate" class="mb-1 block text-[11px] font-medium text-[var(--fg-subtle)]">Annual Interest / Return (%)</label>
									<input id="exp-rate" type="number" step="0.01" min="0" max="100" class="input-field py-1.5 text-xs tabular-nums" placeholder="e.g. 7.5" bind:value={interestRate} />
								</div>
								<div>
									<label for="exp-tenure" class="mb-1 block text-[11px] font-medium text-[var(--fg-subtle)]">Tenure (Months)</label>
									<input id="exp-tenure" type="number" min="1" max="600" class="input-field py-1.5 text-xs tabular-nums" placeholder={compounding === 'chit_dividend' ? 'e.g. 20' : 'e.g. 12'} bind:value={tenureMonths} />
								</div>
								<div class="sm:col-span-2">
									<label for="exp-override" class="mb-1 block text-[11px] font-medium text-[var(--fg-subtle)]">
										Expected Maturity / Payout Turnover (optional override)
									</label>
									<input id="exp-override" type="number" step="0.01" min="0" class="input-field py-1.5 text-xs tabular-nums" placeholder="Leave blank to auto-calculate" bind:value={expectedReturn} />
								</div>
							</div>

							{#if returnPreview && returnPreview.configured}
								<div class="grid grid-cols-3 gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5 text-center text-[11px]">
									<div>
										<p class="text-[var(--fg-subtle)]">{returnPreview.isChit ? 'Total Pool' : 'Principal'}</p>
										<p class="mt-0.5 font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(returnPreview.totalContributed, currency)}</p>
									</div>
									<div>
										<p class="text-[var(--fg-subtle)]">{returnPreview.isChit ? 'Dividend / Gain' : 'Est. Interest'}</p>
										<p class="mt-0.5 font-semibold tabular-nums" style="color: {returnPreview.interestOrGain >= 0 ? 'var(--success)' : 'var(--danger)'};">
											{returnPreview.interestOrGain >= 0 ? '+' : ''}{formatCurrency(returnPreview.interestOrGain, currency)}
										</p>
									</div>
									<div>
										<p class="text-[var(--fg-subtle)]">Turnover / Mat.</p>
										<p class="mt-0.5 font-semibold text-[var(--fg)] tabular-nums">{formatCurrency(returnPreview.maturityTurnover, currency)}</p>
									</div>
								</div>
							{/if}
						</div>
					{/if}
				</div>

				<!-- Visibility + Status -->
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="exp-visibility" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Who can view this?</label>
						<select id="exp-visibility" class="input-field" bind:value={visibility}>
							{#each availableVisibilities as vis}
								<option value={vis}>{VISIBILITY_LABELS[vis]}</option>
							{/each}
						</select>
					</div>

					<div>
						<label for="exp-status" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Status</label>
						<select id="exp-status" class="input-field capitalize" bind:value={status}>
							{#each EXPENSE_STATUSES as st}
								<option value={st} class="capitalize">{st}</option>
							{/each}
						</select>
					</div>
				</div>

				<!-- Notes -->
				<div>
					<label for="exp-notes" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Notes</label>
					<textarea id="exp-notes" rows="2" class="input-field resize-none" placeholder="Optional details…" bind:value={notes} maxlength="1000"></textarea>
				</div>

				<div class="flex items-center justify-end gap-2.5 border-t border-[var(--border)] pt-4">
					<button type="button" class="btn-secondary" onclick={() => workspace.closeExpenseModal()}>Cancel</button>
					<button type="submit" class="btn-primary" disabled={submitting}>
						{#if isEditing}
							<Save class="h-4 w-4" />
							{submitting ? 'Saving…' : 'Save changes'}
						{:else}
							<Plus class="h-4 w-4" />
							{submitting ? 'Adding…' : 'Add expense'}
						{/if}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}
