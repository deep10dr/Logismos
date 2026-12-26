<script lang="ts">
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toastStore } from '$lib/stores/toast.svelte';
	import { daysSince, formatCurrency, formatDate, formatDateTime } from '$lib/utils/format';
	import {
		Trash2,
		RotateCcw,
		History,
		Download,
		Upload,
		ShieldCheck,
		RefreshCw,
		AlertTriangle,
		CheckCircle2,
		DatabaseBackup,
		Lock
	} from 'lucide-svelte';

	let activeTab = $state<'trash' | 'audit' | 'backups'>('trash');
	let auditFilter = $state<'ALL' | 'CREATE' | 'UPDATE' | 'SOFT_DELETE' | 'RESTORE' | 'HARD_DELETE'>('ALL');
	let confirmEmptyTrash = $state(false);
	let importResult = $state<{ ok: boolean; message: string } | null>(null);
	let importing = $state(false);

	const filteredAudit = $derived(
		auditFilter === 'ALL'
			? workspace.auditLog
			: workspace.auditLog.filter((entry) => entry.action === auditFilter)
	);

	async function handleBackupUpload(event: Event) {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;

		importing = true;
		importResult = null;
		try {
			const text = await file.text();
			const res = await workspace.importJsonBackup(text);
			importResult = res;
			if (res.ok) {
				toastStore.success('Backup restored', res.message);
			} else {
				toastStore.error('Restore aborted', res.message);
			}
		} finally {
			importing = false;
			input.value = '';
		}
	}

	async function handleEmptyTrash() {
		await workspace.emptyTrash();
		confirmEmptyTrash = false;
	}
</script>

<svelte:head>
	<title>Recovery & Redundancy — Logismos</title>
</svelte:head>

{#if !workspace.canViewRecovery}
	<div class="card mx-auto mt-10 max-w-md p-8 text-center">
		<Lock class="mx-auto h-8 w-8 text-[var(--fg-subtle)]" />
		<h1 class="mt-3 text-lg font-semibold text-[var(--fg)]">Admin Access Required</h1>
		<p class="mt-1.5 text-sm text-[var(--fg-muted)]">
			Audit logs, Trash recovery, and backups are restricted to Admins.
		</p>
		<a href="/dashboard" class="btn-primary mt-5">Back to Dashboard</a>
	</div>
{:else}
<div class="animate-fade-in space-y-6">
	<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight text-[var(--fg)]">Recovery & Redundancy</h1>
			<p class="mt-1 text-sm text-[var(--fg-muted)]">
				Restore soft-deleted records, audit every change, verify checksums, and manage backups.
			</p>
		</div>
		<button type="button" class="btn-primary" onclick={() => void workspace.exportJsonBackup()}>
			<Download class="h-4 w-4" />
			Download JSON Backup
		</button>
	</div>

	<!-- Health Summary Strip -->
	<div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
		<div class="card flex items-start gap-3 p-4">
			<span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)]">
				<ShieldCheck class="h-4.5 w-4.5" />
			</span>
			<div class="min-w-0">
				<p class="text-xs font-medium text-[var(--fg-subtle)]">Snapshot Integrity</p>
				<p class="mt-0.5 text-sm font-semibold capitalize text-[var(--fg)]">{workspace.integrityStatus}</p>
				<p class="mt-0.5 truncate font-mono-num text-[11px] text-[var(--fg-subtle)]">
					{workspace.lastChecksum ? `sha256:${workspace.lastChecksum.slice(0, 14)}…` : 'Awaiting first write'}
				</p>
			</div>
		</div>

		<div class="card flex items-start gap-3 p-4">
			<span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)]">
				<Trash2 class="h-4.5 w-4.5" />
			</span>
			<div>
				<p class="text-xs font-medium text-[var(--fg-subtle)]">Recoverable Trash</p>
				<p class="mt-0.5 text-sm font-semibold text-[var(--fg)] tabular-nums">
					{workspace.deletedExpenses.length} item{workspace.deletedExpenses.length === 1 ? '' : 's'}
				</p>
				<p class="mt-0.5 text-[11px] text-[var(--fg-subtle)]">
					{workspace.profile?.retention_days ?? 30}-day retention window
				</p>
			</div>
		</div>

		<div class="card flex items-start gap-3 p-4">
			<span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)]">
				<RefreshCw class="h-4.5 w-4.5" />
			</span>
			<div>
				<p class="text-xs font-medium text-[var(--fg-subtle)]">Offline Write Queue</p>
				<p class="mt-0.5 text-sm font-semibold text-[var(--fg)] tabular-nums">
					{workspace.offlineQueue.length} pending
				</p>
				{#if workspace.offlineQueue.length > 0 && workspace.mode === 'supabase'}
					<button
						type="button"
						class="mt-0.5 text-[11px] font-semibold text-[var(--accent)] hover:underline"
						onclick={() => void workspace.flushOfflineQueue()}
					>
						Retry sync now
					</button>
				{:else}
					<p class="mt-0.5 text-[11px] text-[var(--fg-subtle)]">
						{workspace.lastSyncedAt ? `Last saved ${formatDateTime(workspace.lastSyncedAt)}` : 'Idle'}
					</p>
				{/if}
			</div>
		</div>
	</div>

	<!-- Tabs -->
	<div class="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 text-xs font-medium">
		<button
			type="button"
			class="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition {activeTab === 'trash'
				? 'bg-[var(--accent-soft)] text-[var(--accent)]'
				: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
			onclick={() => (activeTab = 'trash')}
		>
			<Trash2 class="h-3.5 w-3.5" />
			Trash ({workspace.deletedExpenses.length})
		</button>
		<button
			type="button"
			class="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition {activeTab === 'audit'
				? 'bg-[var(--accent-soft)] text-[var(--accent)]'
				: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
			onclick={() => (activeTab = 'audit')}
		>
			<History class="h-3.5 w-3.5" />
			Audit Log ({workspace.auditLog.length})
		</button>
		<button
			type="button"
			class="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition {activeTab === 'backups'
				? 'bg-[var(--accent-soft)] text-[var(--accent)]'
				: 'text-[var(--fg-subtle)] hover:text-[var(--fg)]'}"
			onclick={() => (activeTab = 'backups')}
		>
			<DatabaseBackup class="h-3.5 w-3.5" />
			Backup & Restore
		</button>
	</div>

	{#if activeTab === 'trash'}
		<div class="card overflow-hidden">
			<div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-4">
				<div>
					<h2 class="text-sm font-semibold text-[var(--fg)]">Soft-Deleted Expenses</h2>
					<p class="text-xs text-[var(--fg-subtle)]">Items here are excluded from dashboard totals until restored.</p>
				</div>
				{#if workspace.deletedExpenses.length > 0}
					{#if confirmEmptyTrash}
						<div class="flex items-center gap-2">
							<span class="text-xs font-medium text-[var(--danger)]">Permanently delete all?</span>
							<button type="button" class="btn-danger px-3 py-1.5 text-xs" onclick={handleEmptyTrash}>Confirm</button>
							<button type="button" class="btn-secondary px-3 py-1.5 text-xs" onclick={() => (confirmEmptyTrash = false)}>Cancel</button>
						</div>
					{:else}
						<button type="button" class="btn-secondary text-xs text-[var(--danger)]" onclick={() => (confirmEmptyTrash = true)}>
							Empty Trash
						</button>
					{/if}
				{/if}
			</div>

			{#if workspace.deletedExpenses.length === 0}
				<div class="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
					<CheckCircle2 class="h-7 w-7 text-emerald-500/80" />
					<p class="text-sm font-medium text-[var(--fg)]">Trash is empty</p>
					<p class="text-xs text-[var(--fg-subtle)]">Deleted expenses will land here safely before permanent purge.</p>
				</div>
			{:else}
				<div class="divide-y divide-[var(--border)]">
					{#each workspace.deletedExpenses as item (item.id)}
						{@const elapsed = item.deleted_at ? daysSince(item.deleted_at) : 0}
						{@const left = Math.max(0, (workspace.profile?.retention_days ?? 30) - elapsed)}
						<div class="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center">
							<div class="min-w-0">
								<p class="truncate text-sm font-medium text-[var(--fg)]">{item.title}</p>
								<p class="mt-0.5 text-xs text-[var(--fg-subtle)]">
									{item.category_name} · {formatDate(item.expense_date)} · <span class="tabular-nums font-medium text-[var(--fg-muted)]">{formatCurrency(item.amount, item.currency)}</span> · {left}d left before expiry
								</p>
							</div>
							<div class="flex shrink-0 items-center gap-2">
								<button
									type="button"
									class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition hover:opacity-85"
									style="background-color: var(--success-soft); color: var(--success); border: 1px solid color-mix(in srgb, var(--success) 30%, transparent);"
									onclick={() => void workspace.restoreExpense(item.id)}
								>
									<RotateCcw class="h-3.5 w-3.5" />
									Restore
								</button>
								<button
									type="button"
									class="btn-ghost px-2.5 py-1.5 text-xs text-[var(--danger)] hover:bg-[var(--danger-soft)]"
									onclick={() => void workspace.permanentlyDeleteExpense(item.id)}
								>
									Purge
								</button>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{:else if activeTab === 'audit'}
		<div class="card overflow-hidden">
			<div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-4">
				<div>
					<h2 class="text-sm font-semibold text-[var(--fg)]">Immutable Audit Log</h2>
					<p class="text-xs text-[var(--fg-subtle)]">Append-only record of every create, update, delete, and restore event.</p>
				</div>
				<select class="input-field w-auto text-xs" bind:value={auditFilter} aria-label="Filter audit actions">
					<option value="ALL">All actions</option>
					<option value="CREATE">CREATE</option>
					<option value="UPDATE">UPDATE</option>
					<option value="SOFT_DELETE">SOFT_DELETE</option>
					<option value="RESTORE">RESTORE</option>
					<option value="HARD_DELETE">HARD_DELETE</option>
				</select>
			</div>

			{#if filteredAudit.length === 0}
				<p class="px-6 py-12 text-center text-sm text-[var(--fg-subtle)]">No audit events match this filter.</p>
			{:else}
				<div class="divide-y divide-[var(--border)]">
					{#each filteredAudit.slice(0, 60) as entry (entry.id)}
						<div class="px-5 py-3.5">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<div class="flex items-center gap-2.5">
									<span
										class="rounded-md px-2 py-0.5 font-mono-num text-[10px] font-semibold"
										style={entry.action === 'CREATE'
											? 'background: var(--success-soft); color: var(--success);'
											: entry.action === 'SOFT_DELETE' || entry.action === 'HARD_DELETE'
												? 'background: var(--danger-soft); color: var(--danger);'
												: entry.action === 'RESTORE'
													? 'background: var(--warning-soft); color: var(--warning);'
													: 'background: var(--info-soft); color: var(--info);'}
									>
										{entry.action}
									</span>
									<span class="text-xs font-medium text-[var(--fg)]">
										{String(entry.new_data?.title ?? entry.old_data?.title ?? entry.expense_id)}
									</span>
								</div>
								<span class="text-[11px] text-[var(--fg-subtle)] tabular-nums">
									{formatDateTime(entry.created_at)}
								</span>
							</div>
							<p class="mt-1 font-mono-num text-[11px] text-[var(--fg-subtle)]">
								record: {entry.expense_id.slice(0, 12)}…
								{#if entry.new_data?.amount !== undefined}
									· amount: {entry.new_data.amount}
								{/if}
								{#if entry.old_data?.amount !== undefined && entry.new_data?.amount !== entry.old_data.amount}
									(was {entry.old_data.amount})
								{/if}
							</p>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{:else}
		<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
			<!-- Export -->
			<div class="card flex flex-col justify-between p-6">
				<div>
					<h2 class="text-sm font-semibold text-[var(--fg)]">Export Redundant Snapshot</h2>
					<p class="mt-1.5 text-xs leading-relaxed text-[var(--fg-muted)]">
						Download your entire ledger, categories, budget settings, and audit trail in JSON signed with a SHA-256 integrity hash, or export a spreadsheet-safe CSV.
					</p>
				</div>
				<div class="mt-5 flex flex-wrap gap-2.5">
					<button type="button" class="btn-primary" onclick={() => void workspace.exportJsonBackup()}>
						<Download class="h-4 w-4" />
						JSON Backup (SHA-256)
					</button>
					<button type="button" class="btn-secondary" onclick={() => workspace.exportCsv(true)}>
						<Download class="h-4 w-4" />
						Full CSV (incl. Trash)
					</button>
				</div>
			</div>

			<!-- Import / Restore -->
			<div class="card flex flex-col justify-between p-6">
				<div>
					<h2 class="text-sm font-semibold text-[var(--fg)]">Verify & Restore from Backup</h2>
					<p class="mt-1.5 text-xs leading-relaxed text-[var(--fg-muted)]">
						Upload a previously exported Logismos JSON snapshot. Before merging any rows, the file's schema and SHA-256 checksum are cryptographically verified to reject tampered or corrupted files.
					</p>
				</div>

				<div class="mt-5 space-y-3">
					<label class="btn-secondary w-full cursor-pointer">
						<Upload class="h-4 w-4" />
						{importing ? 'Verifying checksum…' : 'Select JSON backup file'}
						<input
							type="file"
							accept="application/json,.json"
							class="sr-only"
							onchange={handleBackupUpload}
							disabled={importing}
						/>
					</label>

					{#if importResult}
						<div
							class="flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
							style={importResult.ok
								? 'border-color: color-mix(in srgb, var(--success) 35%, transparent); background: var(--success-soft); color: var(--success);'
								: 'border-color: color-mix(in srgb, var(--danger) 35%, transparent); background: var(--danger-soft); color: var(--danger);'}
						>
							{#if importResult.ok}
								<CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0" />
							{:else}
								<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" />
							{/if}
							<span>{importResult.message}</span>
						</div>
					{/if}
				</div>
			</div>
		</div>
	{/if}
</div>
{/if}
