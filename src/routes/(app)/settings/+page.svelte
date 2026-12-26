<script lang="ts">
	import { dev } from '$app/env';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { CURRENCY_CODES, THEME_PREFERENCES, categoryInputSchema, profileUpdateSchema, subcategoryInputSchema } from '$lib/validation';
	import { CURRENCY_META, formatCurrency } from '$lib/utils/format';
	import type { Category, CurrencyCode, ThemePreference } from '$lib/types';
	import {
		Save,
		Plus,
		Trash2,
		Pencil,
		Check,
		X,
		ShieldCheck,
		CheckCircle2,
		Lock,
		RefreshCw
	} from 'lucide-svelte';

	let displayName = $state('');
	let currency = $state<CurrencyCode>('INR');
	let monthlyBudget = $state('75000');
	let retentionDays = $state('30');
	let theme = $state<ThemePreference>('system');
	let profileError = $state<string | null>(null);
	let saving = $state(false);

	// Updatable Category form (Add OR Edit existing category!)
	let editingCatId = $state<string | null>(null);
	let catName = $state('');
	let catColor = $state('#00b386');
	let catIcon = $state('tag');
	let catLimit = $state('');
	let catError = $state<string | null>(null);
	let subDrafts = $state<Record<string, string>>({});

	async function handleAddSubcategory(categoryId: string) {
		const raw = (subDrafts[categoryId] ?? '').trim();
		const parsed = subcategoryInputSchema.safeParse({ category_id: categoryId, name: raw });
		if (!parsed.success) {
			catError = parsed.error.issues[0]?.message ?? 'Invalid subcategory name';
			return;
		}
		catError = null;
		const ok = await workspace.addSubcategory(parsed.data);
		if (ok) {
			subDrafts = { ...subDrafts, [categoryId]: '' };
		}
	}

	const colorPalette = ['#00b386', '#5367ff', '#e5a93c', '#04a3b5', '#eb5b3c', '#7c6cf0', '#2bbf9b', '#8892a6'];

	$effect(() => {
		if (workspace.profile) {
			displayName = workspace.profile.display_name;
			currency = workspace.profile.currency;
			monthlyBudget = String(workspace.profile.monthly_budget);
			retentionDays = String(workspace.profile.retention_days);
			theme = workspace.theme;
		}
	});

	async function saveProfile(event: SubmitEvent) {
		event.preventDefault();
		profileError = null;

		const parsed = profileUpdateSchema.safeParse({
			display_name: displayName,
			currency,
			monthly_budget: monthlyBudget,
			retention_days: retentionDays,
			theme
		});

		if (!parsed.success) {
			profileError = parsed.error.issues[0]?.message ?? 'Invalid profile values';
			return;
		}

		saving = true;
		try {
			await workspace.updateProfile(parsed.data);
		} finally {
			saving = false;
		}
	}

	function startEditCategory(cat: Category) {
		editingCatId = cat.id;
		catName = cat.name;
		catColor = cat.color;
		catIcon = cat.icon;
		catLimit = cat.monthly_limit !== null ? String(cat.monthly_limit) : '';
		catError = null;
	}

	function cancelCategoryEdit() {
		editingCatId = null;
		catName = '';
		catColor = '#00b386';
		catIcon = 'tag';
		catLimit = '';
		catError = null;
	}

	async function submitCategory(event: SubmitEvent) {
		event.preventDefault();
		catError = null;

		const parsed = categoryInputSchema.safeParse({
			name: catName,
			color: catColor,
			icon: catIcon,
			monthly_limit: catLimit
		});

		if (!parsed.success) {
			catError = parsed.error.issues[0]?.message ?? 'Invalid category';
			return;
		}

		const ok = editingCatId
			? await workspace.updateCategory(editingCatId, parsed.data)
			: await workspace.addCategory(parsed.data);

		if (ok) cancelCategoryEdit();
	}
</script>

<svelte:head>
	<title>Settings — Logismos</title>
</svelte:head>

{#if !workspace.canViewSettings}
	<div class="card mx-auto mt-10 max-w-md p-8 text-center">
		<Lock class="mx-auto h-8 w-8 text-[var(--fg-subtle)]" />
		<h1 class="mt-3 text-lg font-semibold text-[var(--fg)]">Admin Access Required</h1>
		<p class="mt-1.5 text-sm text-[var(--fg-muted)]">
			Only Admins can change global budgets, currency, and expense categories.
		</p>
		<a href="/dashboard" class="btn-primary mt-5">Back to Dashboard</a>
	</div>
{:else}
	<div class="animate-fade-in space-y-6">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight text-[var(--fg)]">Settings</h1>
			<p class="mt-0.5 text-sm text-[var(--fg-muted)]">
				Update your budget, currency, theme, and customizable expense categories.
			</p>
		</div>

		<div class="grid grid-cols-1 gap-5 lg:grid-cols-12">
			<!-- Profile & Budget -->
			<form onsubmit={saveProfile} class="card space-y-4 p-6 lg:col-span-7">
				<div class="border-b border-[var(--border)] pb-3">
					<h2 class="text-sm font-semibold text-[var(--fg)]">Profile & Budget</h2>
				</div>

				{#if profileError}
					<p class="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">{profileError}</p>
				{/if}

				<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<div>
						<label for="s-name" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Display name</label>
						<input id="s-name" type="text" class="input-field" bind:value={displayName} required />
					</div>
					<div>
						<label for="s-currency" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Currency</label>
						<select id="s-currency" class="input-field" bind:value={currency}>
							{#each CURRENCY_CODES as code}
								<option value={code}>{CURRENCY_META[code].label}</option>
							{/each}
						</select>
					</div>
					<div>
						<label for="s-budget" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Monthly budget</label>
						<input id="s-budget" type="number" step="1" min="0" class="input-field tabular-nums" bind:value={monthlyBudget} />
					</div>
					<div>
						<label for="s-retention" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Trash retention (days)</label>
						<input id="s-retention" type="number" min="7" max="365" class="input-field tabular-nums" bind:value={retentionDays} />
					</div>
				</div>

				<div>
					<p class="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">Theme</p>
					<div class="grid grid-cols-3 gap-2">
						{#each THEME_PREFERENCES as pref}
							<button
								type="button"
								class="rounded-xl border px-3 py-2 text-xs font-medium capitalize transition {theme === pref
									? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
									: 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)]'}"
								onclick={() => {
									theme = pref;
									workspace.setTheme(pref);
								}}
							>
								{pref}
							</button>
						{/each}
					</div>
				</div>

				<div class="flex items-center justify-end border-t border-[var(--border)] pt-4">
					<button type="submit" class="btn-primary" disabled={saving}>
						<Save class="h-4 w-4" />
						{saving ? 'Saving…' : 'Save settings'}
					</button>
				</div>
			</form>

			<!-- Role & Security Summary -->
			<div class="card space-y-4 p-6 lg:col-span-5">
				<div class="border-b border-[var(--border)] pb-3">
					<h2 class="inline-flex items-center gap-2 text-sm font-semibold text-[var(--fg)]">
						<ShieldCheck class="h-4 w-4 text-[var(--accent)]" />
						Security & Access Summary
					</h2>
				</div>

				<ul class="space-y-3 text-xs">
					<li class="flex items-start gap-2.5">
						<CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
						<div>
							<p class="font-semibold text-[var(--fg)]">Role-Based Table Isolation</p>
							<p class="text-[var(--fg-subtle)]">Admin sees all rows; Home Members see family rows; Guests see read-only shared summaries.</p>
						</div>
					</li>
					<li class="flex items-start gap-2.5">
						<CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
						<div>
							<p class="font-semibold text-[var(--fg)]">Database & Backup Protection</p>
							<p class="text-[var(--fg-subtle)]">RLS policies, soft-delete trash, immutable audit log, and SHA-256 JSON backups.</p>
						</div>
					</li>
				</ul>

				{#if dev && workspace.mode === 'local_vault'}
					<div class="border-t border-[var(--border)] pt-3">
						<button type="button" class="btn-secondary w-full text-xs" onclick={() => void workspace.resetDemoData()}>
							<RefreshCw class="h-3.5 w-3.5" />
							Reset Sample Data
						</button>
					</div>
				{/if}
			</div>
		</div>

		<!-- Updatable Expense Categories -->
		<div class="card p-6">
			<div class="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
				<div>
					<h2 class="text-sm font-semibold text-[var(--fg)]">
						{editingCatId ? 'Edit Category' : 'Manage Categories'}
					</h2>
					<p class="text-xs text-[var(--fg-subtle)]">
						Add, rename, recolor, or update monthly limits. Renaming updates all matching expenses automatically.
					</p>
				</div>
				{#if editingCatId}
					<button type="button" class="btn-ghost text-xs" onclick={cancelCategoryEdit}>
						<X class="h-3.5 w-3.5" /> Cancel edit
					</button>
				{/if}
			</div>

			<form onsubmit={submitCategory} class="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-12">
				<div class="sm:col-span-4">
					<input type="text" class="input-field" placeholder="Category name (e.g. School Fee)" bind:value={catName} maxlength="40" required />
				</div>
				<div class="sm:col-span-3">
					<input type="number" step="1" min="0" class="input-field tabular-nums" placeholder="Monthly limit (optional)" bind:value={catLimit} />
				</div>
				<div class="flex items-center gap-1.5 sm:col-span-3">
					{#each colorPalette as hex}
						<button
							type="button"
							aria-label="Pick color {hex}"
							class="h-6 w-6 rounded-full border-2 transition {catColor === hex ? 'scale-110 border-[var(--fg)]' : 'border-transparent'}"
							style="background-color: {hex};"
							onclick={() => (catColor = hex)}
						></button>
					{/each}
				</div>
				<div class="sm:col-span-2">
					<button type="submit" class="btn-primary w-full">
						{#if editingCatId}
							<Check class="h-4 w-4" />
							Update
						{:else}
							<Plus class="h-4 w-4" />
							Add
						{/if}
					</button>
				</div>
			</form>

			{#if catError}
				<p class="mb-4 text-xs text-[var(--danger)]">{catError}</p>
			{/if}

			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{#each workspace.categories as cat (cat.id)}
					{@const subs = workspace.getSubcategoriesForCategory(cat.id)}
					<div
						class="space-y-2.5 rounded-xl border px-3.5 py-3 transition {editingCatId === cat.id
							? 'border-[var(--accent)] bg-[var(--accent-soft)]'
							: 'border-[var(--border)] bg-[var(--bg-subtle)]/50'}"
					>
						<div class="flex items-center justify-between gap-2">
							<div class="flex min-w-0 items-center gap-2.5">
								<span class="h-3 w-3 shrink-0 rounded-full" style="background-color: {cat.color};"></span>
								<div class="min-w-0">
									<p class="truncate text-xs font-semibold text-[var(--fg)]">{cat.name}</p>
									<p class="text-[11px] text-[var(--fg-subtle)] tabular-nums">
										{cat.monthly_limit ? `Cap: ${formatCurrency(cat.monthly_limit, workspace.currency)}` : 'No monthly cap'}
									</p>
								</div>
							</div>
							<div class="flex shrink-0 items-center gap-1">
								<button
									type="button"
									aria-label="Edit {cat.name}"
									title="Rename or update limit"
									class="rounded-md p-1.5 text-[var(--fg-subtle)] transition hover:bg-[var(--info-soft)] hover:text-[var(--info)]"
									onclick={() => startEditCategory(cat)}
								>
									<Pencil class="h-3.5 w-3.5" />
								</button>
								<button
									type="button"
									aria-label="Delete {cat.name}"
									title="Remove category"
									class="rounded-md p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
									onclick={() => void workspace.removeCategory(cat.id)}
								>
									<Trash2 class="h-3.5 w-3.5" />
								</button>
							</div>
						</div>

						<!-- Subcategories chips & inline add -->
						<div class="border-t border-[var(--border)]/70 pt-2">
							{#if subs.length > 0}
								<div class="mb-2 flex flex-wrap gap-1">
									{#each subs as sub (sub.id)}
										<span class="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--fg-muted)]">
											{sub.name}
											<button
												type="button"
												aria-label="Remove subcategory {sub.name}"
												class="text-[var(--fg-subtle)] hover:text-[var(--danger)]"
												onclick={() => void workspace.removeSubcategory(sub.id)}
											>
												<X class="h-2.5 w-2.5" />
											</button>
										</span>
									{/each}
								</div>
							{/if}
							<form
								class="flex items-center gap-1.5"
								onsubmit={(e) => {
									e.preventDefault();
									void handleAddSubcategory(cat.id);
								}}
							>
								<input
									type="text"
									class="input-field flex-1 py-1 text-[11px]"
									placeholder="+ Subcategory"
									maxlength="40"
									value={subDrafts[cat.id] ?? ''}
									oninput={(e) => {
										subDrafts = { ...subDrafts, [cat.id]: (e.currentTarget as HTMLInputElement).value };
									}}
								/>
								<button type="submit" class="btn-secondary px-2 py-1 text-[11px]" aria-label="Add subcategory to {cat.name}">
									<Plus class="h-3 w-3" />
								</button>
							</form>
						</div>
					</div>
				{/each}
			</div>
		</div>
	</div>
{/if}
