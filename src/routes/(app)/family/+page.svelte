<script lang="ts">
	import { workspace } from '$lib/stores/workspace.svelte';
	import { computeContributorTotals } from '$lib/utils/analytics';
	import { ROLE_META, formatCurrency, getInitials } from '$lib/utils/format';
	import { familyMemberInputSchema } from '$lib/validation';
	import type { FamilyMember, UserRole } from '$lib/types';
	import { Plus, Pencil, Trash2, Lock, Check, X, Shield, Users, User } from 'lucide-svelte';

	const AVATAR_COLORS = ['#00b386', '#5367ff', '#e5a93c', '#04a3b5', '#eb5b3c', '#7c6cf0', '#2bbf9b', '#8892a6'];

	let name = $state('');
	let relation = $state('Spouse');
	let email = $state('');
	let role = $state<UserRole>('member');
	let avatarColor = $state('#00b386');
	let formError = $state<string | null>(null);
	let editingId = $state<string | null>(null);

	const contributions = $derived(computeContributorTotals(workspace.activeExpenses, workspace.familyMembers));
	const contribMap = $derived(new Map(contributions.map((c) => [c.name.toLowerCase(), c])));

	function resetForm() {
		name = '';
		relation = 'Family';
		email = '';
		role = 'member';
		avatarColor = '#00b386';
		editingId = null;
		formError = null;
	}

	function startEdit(member: FamilyMember) {
		editingId = member.id;
		name = member.display_name;
		relation = member.relation;
		email = member.email;
		role = member.role;
		avatarColor = member.avatar_color;
		formError = null;
	}

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		formError = null;

		const parsed = familyMemberInputSchema.safeParse({
			display_name: name,
			relation,
			email,
			role,
			avatar_color: avatarColor
		});

		if (!parsed.success) {
			formError = parsed.error.issues[0]?.message ?? 'Invalid member details';
			return;
		}

		const ok = editingId
			? await workspace.updateFamilyMember(editingId, parsed.data)
			: await workspace.addFamilyMember(parsed.data);

		if (ok) resetForm();
	}
</script>

<svelte:head>
	<title>Family Members — Logismos</title>
</svelte:head>

{#if !workspace.canViewFamily}
	<div class="card mx-auto mt-10 max-w-md p-8 text-center">
		<Lock class="mx-auto h-8 w-8 text-[var(--fg-subtle)]" />
		<h1 class="mt-3 text-lg font-semibold text-[var(--fg)]">Restricted Area</h1>
		<p class="mt-1.5 text-sm text-[var(--fg-muted)]">
			Guest accounts have read-only access to shared summary expenses only.
		</p>
		<a href="/dashboard" class="btn-primary mt-5">Back to Dashboard</a>
	</div>
{:else}
	<div class="animate-fade-in space-y-6">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight text-[var(--fg)]">Family Members</h1>
			<p class="mt-0.5 text-sm text-[var(--fg-muted)]">
				Manage household contributors and assign each person's access role.
			</p>
		</div>

		{#if workspace.canManageFamily}
			<form onsubmit={handleSubmit} class="card space-y-4 p-5 sm:p-6">
				<div class="flex items-center justify-between border-b border-[var(--border)] pb-3">
					<h2 class="text-sm font-semibold text-[var(--fg)]">
						{editingId ? 'Update Family Member' : 'Add Family Member'}
					</h2>
					{#if editingId}
						<button type="button" class="btn-ghost text-xs" onclick={resetForm}>
							<X class="h-3.5 w-3.5" /> Cancel edit
						</button>
					{/if}
				</div>

				{#if formError}
					<p class="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">{formError}</p>
				{/if}

				<div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
					<div>
						<label for="fm-name" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Name *</label>
						<input id="fm-name" type="text" class="input-field" placeholder="e.g. Priya Rivera" bind:value={name} required />
					</div>
					<div>
						<label for="fm-rel" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Relation *</label>
						<input id="fm-rel" type="text" class="input-field" placeholder="Spouse, Parent, Child…" bind:value={relation} required />
					</div>
					<div>
						<label for="fm-email" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Email (optional)</label>
						<input id="fm-email" type="email" class="input-field" placeholder="member@example.com" bind:value={email} />
					</div>
					<div>
						<label for="fm-role" class="mb-1 block text-xs font-medium text-[var(--fg-muted)]">Access Role</label>
						<select id="fm-role" class="input-field" bind:value={role}>
							<option value="admin">Admin (Full Access)</option>
							<option value="member">Home Member (Family Only)</option>
							<option value="guest">Guest (Read-Only Summary)</option>
						</select>
					</div>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-3 pt-1">
					<div class="flex items-center gap-2">
						<span class="text-xs font-medium text-[var(--fg-subtle)]">Badge color:</span>
						{#each AVATAR_COLORS as hex}
							<button
								type="button"
								aria-label="Color {hex}"
								class="h-6 w-6 rounded-full border-2 transition {avatarColor === hex ? 'scale-110 border-[var(--fg)]' : 'border-transparent'}"
								style="background-color: {hex};"
								onclick={() => (avatarColor = hex)}
							></button>
						{/each}
					</div>
					<button type="submit" class="btn-primary">
						{#if editingId}
							<Check class="h-4 w-4" />
							Save changes
						{:else}
							<Plus class="h-4 w-4" />
							Add member
						{/if}
					</button>
				</div>
			</form>
		{:else}
			<div class="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-3 text-xs text-[var(--fg-muted)]">
				<Lock class="h-4 w-4 shrink-0 text-[var(--fg-subtle)]" />
				<span>Only <strong>Admin</strong> can add, edit, or remove family members. You can view the household contribution list below.</span>
			</div>
		{/if}

		<!-- Members Roster & Contribution Totals -->
		<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
			{#each workspace.familyMembers as member (member.id)}
				{@const stats = contribMap.get(member.display_name.toLowerCase())}
				<div class="card flex items-start justify-between gap-4 p-5">
					<div class="flex min-w-0 items-start gap-3.5">
						<span
							class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
							style="background-color: {member.avatar_color};"
						>
							{getInitials(member.display_name)}
						</span>
						<div class="min-w-0">
							<div class="flex flex-wrap items-center gap-2">
								<p class="truncate text-sm font-semibold text-[var(--fg)]">{member.display_name}</p>
								<span
									class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
									style={member.role === 'admin'
										? 'background: var(--info-soft); color: var(--info);'
										: member.role === 'member'
											? 'background: var(--success-soft); color: var(--success);'
											: 'background: var(--warning-soft); color: var(--warning);'}
								>
									{#if member.role === 'admin'}
										<Shield class="h-2.5 w-2.5" />
									{:else if member.role === 'member'}
										<Users class="h-2.5 w-2.5" />
									{:else}
										<User class="h-2.5 w-2.5" />
									{/if}
									{ROLE_META[member.role].short}
								</span>
							</div>
							<p class="mt-0.5 text-xs text-[var(--fg-subtle)]">{member.relation}{member.email ? ` · ${member.email}` : ''}</p>
							<p class="mt-2 text-xs font-medium text-[var(--fg-muted)] tabular-nums">
								Contributed: <strong class="text-[var(--fg)]">{formatCurrency(stats?.total ?? 0, workspace.currency)}</strong>
								<span class="text-[var(--fg-subtle)]"> ({stats?.count ?? 0} expenses)</span>
							</p>
						</div>
					</div>

					{#if workspace.canManageFamily}
						<div class="flex shrink-0 items-center gap-1">
							<button type="button" aria-label="Edit {member.display_name}" class="rounded-lg p-1.5 text-[var(--fg-subtle)] transition hover:bg-[var(--info-soft)] hover:text-[var(--info)]" onclick={() => startEdit(member)}>
								<Pencil class="h-3.5 w-3.5" />
							</button>
							<button type="button" aria-label="Remove {member.display_name}" class="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]" onclick={() => void workspace.removeFamilyMember(member.id)}>
								<Trash2 class="h-3.5 w-3.5" />
							</button>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	</div>
{/if}
