import { browser, dev } from '$app/env';
import { configureBrowserSupabase, getBrowserSupabase, isSupabaseConfigured } from '$lib/supabase/client';
import {
	DEMO_USER_ID,
	createSeedAuditLog,
	createSeedCategories,
	createSeedExpenses,
	createSeedFamilyMembers,
	createSeedProfile
} from '$lib/data/seed';
import type {
	AuditAction,
	AuditLogEntry,
	BackupSnapshot,
	BudgetTarget,
	Category,
	DayMemo,
	Expense,
	FamilyMember,
	MonthlyIncome,
	QueuedMutation,
	Subcategory,
	SyncState,
	ThemePreference,
	UserProfile,
	UserRole,
	WorkspaceScope
} from '$lib/types';
import {
	backupSnapshotSchema,
	type BudgetTargetInput,
	type CategoryInput,
	type DayMemoInput,
	type ExpenseInput,
	type FamilyMemberInput,
	type MonthlyIncomeInput,
	type ProfileUpdateInput,
	type SubcategoryInput
} from '$lib/validation';
import { downloadTextFile, withRetry } from '$lib/utils/resilience';
import { canonicalizeBackupPayload, expensesToSafeCsv, generateUuid, sha256Hex } from '$lib/utils/security';
import { toastStore } from './toast.svelte';

const VAULT_STORAGE_KEY = 'logismos_vault_v8';
const QUEUE_STORAGE_KEY = 'logismos_offline_queue_v2';
const DEMO_AUTH_KEY = 'logismos_demo_authenticated';
const DEMO_ROLE_KEY = 'logismos_demo_role';
const THEME_KEY = 'logismos_theme_v2';
const SCOPE_KEY = 'logismos_scope_v1';

interface PersistedVault {
	schema_version: number;
	checksum_sha256: string;
	saved_at: string;
	profile: UserProfile;
	family_members: FamilyMember[];
	categories: Category[];
	expenses: Expense[];
	audit_log: AuditLogEntry[];
}

class WorkspaceStore {
	mode = $state<'supabase' | 'local_vault'>('local_vault');
	initialized = $state(false);
	loading = $state(false);
	isAuthenticated = $state(false);
	syncState = $state<SyncState>('local_vault');
	lastSyncedAt = $state<string | null>(null);
	lastChecksum = $state<string | null>(null);
	integrityStatus = $state<'verified' | 'recovered' | 'unverified'>('verified');

	profile = $state<UserProfile | null>(null);
	familyMembers = $state<FamilyMember[]>([]);
	categories = $state<Category[]>([]);
	subcategories = $state<Subcategory[]>([]);
	expenses = $state<Expense[]>([]);
	monthlyIncomes = $state<MonthlyIncome[]>([]);
	dayMemos = $state<DayMemo[]>([]);
	budgetTargets = $state<BudgetTarget[]>([]);
	auditLog = $state<AuditLogEntry[]>([]);
	offlineQueue = $state<QueuedMutation[]>([]);

	// Global UI modals controlled from sidebar/topbar/shortcuts
	addModalOpen = $state(false);
	editingExpense = $state<Expense | null>(null);
	detailExpense = $state<Expense | null>(null);
	theme = $state<ThemePreference>('dark');
	scope = $state<WorkspaceScope>('family');

	private onlineListenerAttached = false;

	// Role-based access control (RBAC)
	role = $derived<UserRole>(this.profile?.role ?? 'admin');
	isAdmin = $derived(this.role === 'admin');
	isMember = $derived(this.role === 'member');
	isGuest = $derived(this.role === 'guest');

	canAdd = $derived(this.role === 'admin' || this.role === 'member');
	canEdit = $derived(this.role === 'admin' || this.role === 'member');
	canDelete = $derived(this.role === 'admin' || this.role === 'member');
	canManageFamily = $derived(this.role === 'admin');
	canViewFamily = $derived(this.role === 'admin' || this.role === 'member');
	canViewCustomTools = $derived(this.role === 'admin' || this.role === 'member');
	canUsePersonal = $derived(this.role === 'admin' || this.role === 'member');
	canManageCategories = $derived(this.role === 'admin');
	canViewRecovery = $derived(this.role === 'admin');
	canViewSettings = $derived(this.role === 'admin');

	householdOwnerId = $derived.by(() => {
		if (this.role === 'admin') return this.profile?.id ?? DEMO_USER_ID;
		return this.familyMembers[0]?.owner_user_id ?? this.profile?.id ?? DEMO_USER_ID;
	});

	effectiveScope = $derived<WorkspaceScope>(this.canUsePersonal ? this.scope : 'family');
	canEditBudgets = $derived(this.effectiveScope === 'personal' ? this.canUsePersonal : this.isAdmin);

	scopedDayMemos = $derived(
		this.dayMemos.filter((m) =>
			this.effectiveScope === 'personal'
				? m.visibility === 'personal' && m.user_id === this.profile?.id
				: m.visibility === 'family'
		)
	);

	scopedBudgetTargets = $derived(
		this.budgetTargets.filter((t) =>
			this.effectiveScope === 'personal'
				? t.visibility === 'personal' && t.user_id === this.profile?.id
				: t.visibility === 'family'
		)
	);

	// Strict authorized table view for the signed-in role AND active Family/Personal switch
	activeExpenses = $derived(
		this.expenses.filter((e) => {
			if (e.deleted_at) return false;
			if (this.effectiveScope === 'personal') {
				return e.visibility === 'personal' && e.user_id === this.profile?.id;
			}
			// Family mode never leaks personal items
			if (e.visibility === 'personal') return false;
			if (this.role === 'admin') return true;
			if (this.role === 'member') return e.visibility === 'family' || e.visibility === 'guest_summary';
			return e.visibility === 'guest_summary';
		})
	);

	// Total including admin_only (only exposed to Admin)
	deletedExpenses = $derived(
		this.role !== 'admin'
			? []
			: this.expenses
					.filter((e) => Boolean(e.deleted_at))
					.sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? ''))
	);

	recurringSeriesKey(e: Expense): string {
		return `${e.user_id}|${e.visibility}|${e.category_name.trim().toLowerCase()}|${e.title.trim().toLowerCase()}`;
	}

	// Deduplicated latest occurrence per recurring bill series (so monthly copies never double-count KPIs or prompts)
	recurringExpenses = $derived.by(() => {
		const map = new Map<string, Expense>();
		const sorted = [...this.activeExpenses]
			.filter((e) => e.is_recurring)
			.sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at));
		for (const item of sorted) {
			const key = this.recurringSeriesKey(item);
			if (!map.has(key)) map.set(key, item);
		}
		return Array.from(map.values());
	});

	currentPeriod = $derived.by(() => {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
	});

	private paidSeriesThisPeriod = $derived.by(() => {
		const paid = new Set<string>();
		for (const e of this.activeExpenses) {
			if (e.is_recurring && e.last_paid_period === this.currentPeriod) {
				paid.add(this.recurringSeriesKey(e));
			}
		}
		return paid;
	});

	unpaidRecurringExpenses = $derived(
		this.recurringExpenses.filter((e) => !this.paidSeriesThisPeriod.has(this.recurringSeriesKey(e)))
	);
	currency = $derived(this.profile?.currency ?? 'INR');

	isPaidThisPeriod(expense: Expense): boolean {
		if (!expense.is_recurring) return false;
		if (expense.last_paid_period === this.currentPeriod) return true;
		return this.paidSeriesThisPeriod.has(this.recurringSeriesKey(expense));
	}

	async init(
		serverUser?: { id: string; email?: string | null } | null,
		supabaseConfig?: { url: string; anonKey: string } | null
	) {
		if (!browser) return;

		configureBrowserSupabase(supabaseConfig?.url, supabaseConfig?.anonKey);
		this.loadTheme();
		const savedScope = localStorage.getItem(SCOPE_KEY) as WorkspaceScope | null;
		this.scope = savedScope === 'personal' ? 'personal' : 'family';
		this.attachNetworkListeners();
		this.loadQueue();

		const configured = isSupabaseConfigured();
		if (configured) {
			this.mode = 'supabase';
			this.syncState = navigator.onLine ? 'syncing' : 'offline_queued';
			const supabase = getBrowserSupabase();
			if (supabase) {
				if (serverUser) {
					this.isAuthenticated = true;
					await this.loadFromSupabase(serverUser.id, serverUser.email ?? '');
				} else {
					const { data } = await supabase.auth.getUser();
					if (data.user) {
						this.isAuthenticated = true;
						await this.loadFromSupabase(data.user.id, data.user.email ?? '');
					} else {
						this.isAuthenticated = false;
						this.syncState = 'synced';
					}
				}
			}
		} else if (dev) {
			this.mode = 'local_vault';
			this.syncState = 'local_vault';
			this.isAuthenticated = localStorage.getItem(DEMO_AUTH_KEY) === 'true';
			const savedRole = (localStorage.getItem(DEMO_ROLE_KEY) as UserRole | null) ?? undefined;
			await this.loadLocalVault(undefined, undefined, savedRole);
		} else {
			// Production strictly forbids Local Vault demo accounts.
			this.mode = 'supabase';
			this.syncState = 'degraded';
			this.isAuthenticated = false;
			this.profile = null;
			this.familyMembers = [];
			this.categories = [];
			this.subcategories = [];
			this.expenses = [];
			this.auditLog = [];
		}

		this.initialized = true;
	}

	private attachNetworkListeners() {
		if (!browser || this.onlineListenerAttached) return;
		this.onlineListenerAttached = true;

		window.addEventListener('online', () => {
			if (this.mode === 'supabase' && this.isAuthenticated) {
				void this.flushOfflineQueue();
			}
		});

		window.addEventListener('offline', () => {
			if (this.mode === 'supabase') {
				this.syncState = 'offline_queued';
				toastStore.warning('You are offline', 'Changes will be queued locally and synced once reconnected.');
			}
		});
	}

	loadTheme() {
		if (!browser) return;
		const saved = localStorage.getItem(THEME_KEY) as ThemePreference | null;
		this.theme = saved && ['light', 'dark', 'system'].includes(saved) ? saved : 'dark';
		this.applyTheme(this.theme);
	}

	setTheme(next: ThemePreference) {
		this.theme = next;
		if (browser) {
			localStorage.setItem(THEME_KEY, next);
			this.applyTheme(next);
		}
		if (this.profile) {
			this.profile = { ...this.profile, theme: next };
			if (this.mode === 'local_vault') {
				void this.persistLocalVault();
			} else if (this.isAuthenticated) {
				const supabase = getBrowserSupabase();
				void supabase?.from('user_profiles').update({ theme: next }).eq('id', this.profile.id);
			}
		}
	}

	setScope(next: WorkspaceScope) {
		if (!this.canUsePersonal) {
			this.scope = 'family';
			return;
		}
		this.scope = next;
		if (browser) {
			localStorage.setItem(SCOPE_KEY, next);
		}
	}

	getIncomeForPeriod(period = this.currentPeriod): MonthlyIncome | null {
		return this.monthlyIncomes.find((row) => row.period === period) ?? null;
	}

	getSubcategoriesForCategory(categoryIdOrName: string | null | undefined): Subcategory[] {
		if (!categoryIdOrName) return [];
		const target = this.categories.find(
			(c) => c.id === categoryIdOrName || c.name.toLowerCase() === categoryIdOrName.toLowerCase()
		);
		if (!target) return [];
		return this.subcategories
			.filter((s) => s.category_id === target.id)
			.sort((a, b) => a.name.localeCompare(b.name));
	}

	private applyTheme(pref: ThemePreference) {
		if (!browser) return;
		const dark =
			pref === 'dark' ||
			(pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
		document.documentElement.classList.toggle('dark', dark);
	}

	// ---------------------------------------------------------------------------
	// Auth helpers (Supabase live + Local Vault email auto-detection)
	// ---------------------------------------------------------------------------
	async authenticateLocalByEmail(email: string): Promise<{ error: string | null }> {
		if (!browser) return { error: 'Browser required' };
		if (!dev) {
			return {
				error: 'Local Vault accounts are disabled in production. Configure Supabase Auth to sign in.'
			};
		}
		const normalized = email.trim().toLowerCase();
		await this.loadLocalVault();

		const matched = this.familyMembers.find((m) => m.email.trim().toLowerCase() === normalized);
		if (!matched) {
			return {
				error: 'Account not found or not authorized. Only users added by your Admin can sign in.'
			};
		}

		this.mode = 'local_vault';
		this.isAuthenticated = true;
		localStorage.setItem(DEMO_AUTH_KEY, 'true');
		localStorage.setItem(DEMO_ROLE_KEY, matched.role);
		this.profile = {
			...(this.profile ?? createSeedProfile(matched.email, matched.display_name, matched.role)),
			role: matched.role,
			display_name: matched.display_name,
			email: matched.email
		};
		await this.persistLocalVault();
		this.syncState = 'local_vault';

		const label = matched.role === 'admin' ? 'Admin' : matched.role === 'member' ? 'Home Member' : 'Guest';
		toastStore.success(`Welcome, ${matched.display_name.split(' ')[0]}`, `Signed in with ${label} access.`);
		return { error: null };
	}

	async signInWithSupabase(email: string, password: string): Promise<{ error: string | null }> {
		const supabase = getBrowserSupabase();
		if (!supabase) return { error: 'Supabase is not configured. Use Local Vault mode or add .env keys.' };
		const { data, error } = await supabase.auth.signInWithPassword({ email, password });
		if (error) return { error: error.message };
		if (data.user) {
			this.isAuthenticated = true;
			await this.loadFromSupabase(data.user.id, data.user.email ?? email);
		}
		return { error: null };
	}

	async signUpWithSupabase(
		email: string,
		password: string,
		displayName: string,
		role: UserRole = 'admin'
	): Promise<{ error: string | null; needsConfirmation?: boolean }> {
		const supabase = getBrowserSupabase();
		if (!supabase) return { error: 'Supabase is not configured.' };
		const { data, error } = await supabase.auth.signUp({
			email,
			password,
			options: {
				data: { display_name: displayName, role }
			}
		});
		if (error) return { error: error.message };
		if (data.user && data.session) {
			this.isAuthenticated = true;
			await this.loadFromSupabase(data.user.id, data.user.email ?? email);
			return { error: null };
		}
		return { error: null, needsConfirmation: true };
	}

	async requestPasswordReset(email: string): Promise<{ error: string | null }> {
		const supabase = getBrowserSupabase();
		if (!supabase) return { error: 'Password reset emails require a connected Supabase project.' };
		const { error } = await supabase.auth.resetPasswordForEmail(email, {
			redirectTo: `${window.location.origin}/login`
		});
		return { error: error?.message ?? null };
	}

	async signOut(clearLocalCache = true) {
		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			await supabase?.auth.signOut();
			try {
				await fetch('/auth/logout', { method: 'POST' });
			} catch {
				// Best-effort server cookie cleanup
			}
		}
		if (browser) {
			localStorage.removeItem(DEMO_AUTH_KEY);
			localStorage.removeItem(DEMO_ROLE_KEY);
			if (clearLocalCache) {
				localStorage.removeItem(QUEUE_STORAGE_KEY);
			}
		}
		this.isAuthenticated = false;
		this.scope = 'family';
		if (browser) localStorage.removeItem(SCOPE_KEY);
		if (this.mode === 'supabase') {
			this.profile = null;
			this.familyMembers = [];
			this.categories = [];
			this.subcategories = [];
			this.expenses = [];
			this.monthlyIncomes = [];
			this.dayMemos = [];
			this.budgetTargets = [];
			this.auditLog = [];
			this.offlineQueue = [];
		}
	}

	// ---------------------------------------------------------------------------
	// Loading: Supabase & Local Vault
	// ---------------------------------------------------------------------------
	private async loadFromSupabase(userId: string, email: string) {
		const supabase = getBrowserSupabase();
		if (!supabase) return;
		this.loading = true;
		this.syncState = 'syncing';

		try {
			const [profileRes, familyRes, catRes, subRes, expRes, incomeRes, memoRes, budgetRes, auditRes] = await withRetry(async () =>
				Promise.all([
					supabase.from('user_profiles').select('*').eq('id', userId).maybeSingle(),
					supabase.from('family_members').select('*').order('created_at', { ascending: true }),
					supabase.from('categories').select('*').order('name'),
					supabase.from('subcategories').select('*').order('name'),
					supabase
						.from('expenses')
						.select('*')
						.order('expense_date', { ascending: false })
						.order('created_at', { ascending: false }),
					supabase.from('monthly_incomes').select('*').order('period', { ascending: false }),
					supabase.from('day_memos').select('*').order('memo_date', { ascending: false }),
					supabase.from('budget_targets').select('*').order('period', { ascending: false }),
					supabase
						.from('expense_audit_log')
						.select('*')
						.eq('user_id', userId)
						.order('created_at', { ascending: false })
						.limit(200)
				])
			);

			// Never silently fall back to 'guest' when PostgREST rejects a request (e.g. 401 / 42501).
			const coreError = profileRes.error ?? familyRes.error ?? expRes.error ?? catRes.error;
			if (coreError) {
				console.error('Supabase query failed:', {
					profile: profileRes.error,
					family: familyRes.error,
					categories: catRes.error,
					subcategories: subRes.error,
					expenses: expRes.error,
					incomes: incomeRes.error
				});
				throw new Error(coreError.message || 'Database rejected session token. Please sign out and sign in again.');
			}

			this.familyMembers = (familyRes.data ?? []) as FamilyMember[];

			// Auto-detect household role from family_members if signed in as a non-owner member/guest
			const memberEntry = this.familyMembers.find(
				(m) => m.email && m.email.trim().toLowerCase() === email.trim().toLowerCase()
			);
			const detectedRole: UserRole =
				memberEntry && memberEntry.owner_user_id !== userId
					? memberEntry.role
					: ((profileRes.data?.role as UserRole) ?? 'guest');
			const ownerId =
				detectedRole === 'admin'
					? userId
					: (memberEntry?.owner_user_id ?? this.familyMembers[0]?.owner_user_id ?? userId);

			if (profileRes.data) {
				this.profile = {
					...profileRes.data,
					email,
					role: detectedRole,
					monthly_budget: Number(profileRes.data.monthly_budget)
				};
				this.setTheme(this.profile.theme);
			} else {
				this.profile = createSeedProfile(
					email,
					memberEntry?.display_name ?? (email.split('@')[0] || 'Member'),
					detectedRole
				);
				this.profile.id = userId;
			}

			// Prefer household owner's shared categories first (avoiding duplicate seed names for members/guests)
			const rawCats = (catRes.data ?? []).map((c) => ({
				...c,
				monthly_limit: c.monthly_limit !== null ? Number(c.monthly_limit) : null
			})) as Category[];
			const catMap = new Map<string, Category>();
			for (const c of rawCats.filter((item) => item.user_id === ownerId)) {
				catMap.set(c.name.trim().toLowerCase(), c);
			}
			for (const c of rawCats.filter((item) => item.user_id !== ownerId)) {
				if (!catMap.has(c.name.trim().toLowerCase())) {
					catMap.set(c.name.trim().toLowerCase(), c);
				}
			}
			this.categories = Array.from(catMap.values()).sort((a, b) => a.name.localeCompare(b.name));
			const visibleCatIds = new Set(this.categories.map((c) => c.id));
			this.subcategories = ((subRes.data ?? []) as Subcategory[]).filter((s) => visibleCatIds.has(s.category_id));

			this.monthlyIncomes =
				detectedRole === 'guest'
					? []
					: ((incomeRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
							id: String(row.id),
							user_id: String(row.user_id),
							period: String(row.period),
							salary_amount: Number(row.salary_amount ?? 0),
							other_income: Number(row.other_income ?? 0),
							currency: (row.currency as MonthlyIncome['currency']) ?? 'INR',
							notes: String(row.notes ?? ''),
							created_at: String(row.created_at),
							updated_at: String(row.updated_at)
						}));

			if (memoRes.error) {
				console.warn('day_memos query warning:', memoRes.error.message);
			}
			this.dayMemos = ((memoRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
				id: String(row.id),
				user_id: String(row.user_id),
				memo_date: String(row.memo_date),
				visibility: row.visibility === 'personal' ? 'personal' : 'family',
				note: String(row.note ?? ''),
				created_at: String(row.created_at),
				updated_at: String(row.updated_at)
			}));

			if (budgetRes.error) {
				console.warn('budget_targets query warning:', budgetRes.error.message);
			}
			this.budgetTargets = ((budgetRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
				id: String(row.id),
				user_id: String(row.user_id),
				period: String(row.period),
				visibility: row.visibility === 'personal' ? 'personal' : 'family',
				category_id: row.category_id ? String(row.category_id) : null,
				amount: Number(row.amount ?? 0),
				notes: String(row.notes ?? ''),
				created_at: String(row.created_at),
				updated_at: String(row.updated_at)
			}));

			this.expenses = (expRes.data ?? []).map((e) => ({
				...e,
				amount: Number(e.amount),
				subcategory_id: e.subcategory_id ?? null,
				subcategory_name: e.subcategory_name ?? null,
				contributor_id: e.contributor_id ?? null,
				contributor_name: e.contributor_name ?? 'Self',
				is_recurring: Boolean(e.is_recurring),
				recurring_frequency: e.recurring_frequency ?? null,
				due_day: e.due_day ?? null,
				last_paid_period: e.last_paid_period ?? null,
				paid_by_name: e.paid_by_name ?? null,
				paid_at: e.paid_at ?? null,
				visibility: e.visibility ?? 'family',
				entry_type: (e.entry_type as Expense['entry_type']) ?? 'expense',
				interest_rate: e.interest_rate !== null && e.interest_rate !== undefined ? Number(e.interest_rate) : null,
				tenure_months: e.tenure_months !== null && e.tenure_months !== undefined ? Number(e.tenure_months) : null,
				compounding: (e.compounding as Expense['compounding']) ?? null,
				expected_return: e.expected_return !== null && e.expected_return !== undefined ? Number(e.expected_return) : null,
				tags: Array.isArray(e.tags) ? e.tags : []
			}));

			this.auditLog = (auditRes.data ?? []) as AuditLogEntry[];
			this.lastSyncedAt = new Date().toISOString();
			this.syncState = this.offlineQueue.length > 0 ? 'offline_queued' : 'synced';
			this.integrityStatus = 'verified';

			await this.persistLocalVault();

			if (this.offlineQueue.length > 0 && navigator.onLine) {
				void this.flushOfflineQueue();
			}
		} catch (err) {
			console.error('Supabase sync failed', err);
			this.syncState = 'degraded';
			if (dev) {
				await this.loadLocalVault(email);
				toastStore.warning('Connection degraded', 'Showing your last verified local backup snapshot.');
			} else {
				const message = err instanceof Error ? err.message : 'Please sign out and sign in again.';
				toastStore.error('Could not load account data', message);
			}
		} finally {
			this.loading = false;
		}
	}

	private async loadLocalVault(
		emailFallback = 'alex.rivera@logismos.app',
		nameFallback = 'Alex Rivera',
		roleOverride?: UserRole
	) {
		if (!browser || !dev) return;
		const raw = localStorage.getItem(VAULT_STORAGE_KEY);
		if (raw) {
			try {
				const parsed = JSON.parse(raw) as PersistedVault;
				const canonical = canonicalizeBackupPayload({
					schema_version: parsed.schema_version ?? 2,
					exported_at: parsed.saved_at,
					profile: parsed.profile,
					family_members: parsed.family_members ?? [],
					categories: parsed.categories,
					expenses: parsed.expenses,
					audit_log: parsed.audit_log
				});
				const expected = await sha256Hex(canonical);
				this.profile = roleOverride ? { ...parsed.profile, role: roleOverride } : parsed.profile;
				this.familyMembers = parsed.family_members?.length ? parsed.family_members : createSeedFamilyMembers(parsed.profile.id);
				this.categories = parsed.categories;
				this.expenses = parsed.expenses;
				this.auditLog = parsed.audit_log;
				this.lastSyncedAt = parsed.saved_at;
				this.lastChecksum = expected;
				this.integrityStatus = expected === parsed.checksum_sha256 ? 'verified' : 'recovered';
				return;
			} catch {
				this.integrityStatus = 'recovered';
			}
		}

		const profile = createSeedProfile(emailFallback, nameFallback, roleOverride ?? 'admin');
		const familyMembers = createSeedFamilyMembers(profile.id);
		const categories = createSeedCategories(profile.id);
		const expenses = createSeedExpenses(profile.id);
		const auditLog = createSeedAuditLog(expenses, profile.id);

		this.profile = profile;
		this.familyMembers = familyMembers;
		this.categories = categories;
		this.expenses = expenses;
		this.auditLog = auditLog;
		this.integrityStatus = 'verified';
		await this.persistLocalVault();
	}

	private async persistLocalVault() {
		if (!browser || !this.profile) return;
		const savedAt = new Date().toISOString();
		const canonical = canonicalizeBackupPayload({
			schema_version: 2,
			exported_at: savedAt,
			profile: this.profile,
			family_members: this.familyMembers,
			categories: this.categories,
			expenses: this.expenses,
			audit_log: this.auditLog
		});
		const checksum = await sha256Hex(canonical);
		const payload: PersistedVault = {
			schema_version: 2,
			checksum_sha256: checksum,
			saved_at: savedAt,
			profile: this.profile,
			family_members: this.familyMembers,
			categories: this.categories,
			expenses: this.expenses,
			audit_log: this.auditLog
		};
		try {
			localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(payload));
			this.lastChecksum = checksum;
			this.lastSyncedAt = savedAt;
		} catch (err) {
			console.warn('Unable to write local backup snapshot', err);
		}
	}

	private appendAudit(
		action: AuditAction,
		expenseId: string,
		oldData: Partial<Expense> | null,
		newData: Partial<Expense> | null
	) {
		const nextId = (this.auditLog[0]?.id ?? 0) + 1;
		const entry: AuditLogEntry = {
			id: nextId,
			user_id: this.profile?.id ?? DEMO_USER_ID,
			expense_id: expenseId,
			action,
			old_data: oldData,
			new_data: newData,
			actor_id: this.profile?.id ?? DEMO_USER_ID,
			created_at: new Date().toISOString()
		};
		this.auditLog = [entry, ...this.auditLog].slice(0, 500);
	}

	// ---------------------------------------------------------------------------
	// Offline Queue
	// ---------------------------------------------------------------------------
	private loadQueue() {
		if (!browser) return;
		try {
			const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
			this.offlineQueue = raw ? (JSON.parse(raw) as QueuedMutation[]) : [];
		} catch {
			this.offlineQueue = [];
		}
	}

	private saveQueue() {
		if (!browser) return;
		localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(this.offlineQueue));
	}

	private enqueueMutation(mutation: Omit<QueuedMutation, 'id' | 'attempts' | 'created_at' | 'last_error'>) {
		const item: QueuedMutation = {
			...mutation,
			id: generateUuid(),
			attempts: 0,
			created_at: new Date().toISOString(),
			last_error: null
		};
		this.offlineQueue = [...this.offlineQueue, item];
		this.saveQueue();
		this.syncState = 'offline_queued';
	}

	async flushOfflineQueue() {
		if (this.mode !== 'supabase' || !this.offlineQueue.length) return;
		const supabase = getBrowserSupabase();
		if (!supabase || !this.profile) return;

		this.syncState = 'syncing';
		const remaining: QueuedMutation[] = [];

		for (const item of this.offlineQueue) {
			try {
				if (item.operation === 'create') {
					const { error } = await withRetry(async () =>
						supabase.from('expenses').upsert(item.payload, { onConflict: 'user_id,idempotency_key' })
					);
					if (error) throw error;
				} else if (item.operation === 'update') {
					let q = supabase.from('expenses').update(item.payload).eq('id', item.expense_id);
					if (item.expected_version) q = q.eq('version', item.expected_version);
					const { error } = await withRetry(async () => q);
					if (error) throw error;
				} else if (item.operation === 'soft_delete') {
					const { error } = await withRetry(async () =>
						supabase.from('expenses').update({ deleted_at: item.payload.deleted_at }).eq('id', item.expense_id)
					);
					if (error) throw error;
				} else if (item.operation === 'restore') {
					const { error } = await withRetry(async () =>
						supabase.from('expenses').update({ deleted_at: null }).eq('id', item.expense_id)
					);
					if (error) throw error;
				} else if (item.operation === 'hard_delete') {
					const { error } = await withRetry(async () =>
						supabase.from('expenses').delete().eq('id', item.expense_id)
					);
					if (error) throw error;
				}
			} catch (err) {
				remaining.push({
					...item,
					attempts: item.attempts + 1,
					last_error: err instanceof Error ? err.message : 'Sync failed'
				});
			}
		}

		this.offlineQueue = remaining;
		this.saveQueue();
		this.syncState = remaining.length === 0 ? 'synced' : 'degraded';

		if (remaining.length === 0) {
			this.lastSyncedAt = new Date().toISOString();
			await this.loadFromSupabase(this.profile.id, this.profile.email);
			toastStore.success('All queued changes synced');
		}
	}

	// ---------------------------------------------------------------------------
	// Family Members CRUD
	// ---------------------------------------------------------------------------
	async addFamilyMember(input: FamilyMemberInput): Promise<boolean> {
		if (!this.canManageFamily) {
			toastStore.error('Unauthorized', 'Only Admins can add family members.');
			return false;
		}

		const duplicate = this.familyMembers.some(
			(m) => m.display_name.toLowerCase() === input.display_name.toLowerCase()
		);
		if (duplicate) {
			toastStore.error('Already added', `${input.display_name} is already in your family list.`);
			return false;
		}

		const member: FamilyMember = {
			id: generateUuid(),
			owner_user_id: this.profile?.id ?? DEMO_USER_ID,
			display_name: input.display_name,
			relation: input.relation,
			email: input.email,
			role: input.role,
			avatar_color: input.avatar_color,
			created_at: new Date().toISOString()
		};

		this.familyMembers = [...this.familyMembers, member];
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			const { error } = await supabase!.from('family_members').insert(member);
			if (error) {
				this.familyMembers = this.familyMembers.filter((m) => m.id !== member.id);
				toastStore.error('Could not add member', error.message);
				return false;
			}
		}

		toastStore.success('Family member added', `${member.display_name} can now be selected as contributor.`);
		return true;
	}

	async updateFamilyMember(id: string, input: FamilyMemberInput): Promise<boolean> {
		if (!this.canManageFamily) {
			toastStore.error('Unauthorized', 'Only Admins can edit family members.');
			return false;
		}
		const current = this.familyMembers.find((m) => m.id === id);
		if (!current) return false;

		const updated: FamilyMember = {
			...current,
			display_name: input.display_name,
			relation: input.relation,
			email: input.email,
			role: input.role,
			avatar_color: input.avatar_color
		};

		this.familyMembers = this.familyMembers.map((m) => (m.id === id ? updated : m));
		// Propagate renamed contributor label cleanly to existing expenses
		if (current.display_name !== updated.display_name) {
			this.expenses = this.expenses.map((e) =>
				e.contributor_id === id || e.contributor_name === current.display_name
					? { ...e, contributor_name: updated.display_name }
					: e
			);
		}
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			await supabase!.from('family_members').update({
				display_name: updated.display_name,
				relation: updated.relation,
				email: updated.email,
				role: updated.role,
				avatar_color: updated.avatar_color
			}).eq('id', id);
		}
		toastStore.success('Member updated', `${updated.display_name} saved.`);
		return true;
	}

	async removeFamilyMember(id: string) {
		if (!this.canManageFamily) return;
		const target = this.familyMembers.find((m) => m.id === id);
		if (!target) return;
		this.familyMembers = this.familyMembers.filter((m) => m.id !== id);
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			await supabase?.from('family_members').delete().eq('id', id);
		}
		toastStore.info('Member removed', 'Past expenses retain their contributor name.');
	}

	// ---------------------------------------------------------------------------
	// Expenses CRUD (RBAC-guarded + Contributor + Recurring + Visibility)
	// ---------------------------------------------------------------------------
	async createExpense(input: ExpenseInput): Promise<Expense | null> {
		if (!this.canAdd) {
			toastStore.error('Read-only access', 'Guests cannot add expenses.');
			return null;
		}

		const userId = this.profile?.id ?? DEMO_USER_ID;
		const idempotencyKey = input.idempotency_key ?? generateUuid();
		const existing = this.expenses.find((e) => e.idempotency_key && e.idempotency_key === idempotencyKey);
		if (existing) {
			toastStore.info('Duplicate prevented', 'This request was already recorded.');
			return existing;
		}

		const now = new Date().toISOString();
		const category = this.categories.find(
			(c) => c.id === input.category_id || c.name.toLowerCase() === input.category_name.toLowerCase()
		);
		const subcategory = input.subcategory_name
			? this.subcategories.find(
					(s) =>
						s.category_id === (category?.id ?? input.category_id) &&
						(s.id === input.subcategory_id || s.name.toLowerCase() === input.subcategory_name!.toLowerCase())
				)
			: null;
		const member = this.familyMembers.find(
			(m) => m.id === input.contributor_id || m.display_name.toLowerCase() === input.contributor_name.toLowerCase()
		);

		// Members cannot create admin_only entries; personal expenses belong strictly to self
		const safeVisibility = !this.isAdmin && input.visibility === 'admin_only' ? 'family' : input.visibility;
		const ownerUserId = safeVisibility === 'personal' ? userId : this.householdOwnerId;

		const newExpense: Expense = {
			id: generateUuid(),
			user_id: ownerUserId,
			category_id: category?.id ?? input.category_id ?? null,
			category_name: category?.name ?? input.category_name,
			subcategory_id: subcategory?.id ?? input.subcategory_id ?? null,
			subcategory_name: subcategory?.name ?? input.subcategory_name ?? null,
			title: input.title,
			merchant: input.merchant,
			amount: input.amount,
			currency: input.currency,
			expense_date: input.expense_date,
			payment_method: input.payment_method,
			status: input.status,
			contributor_id: member?.id ?? input.contributor_id ?? null,
			contributor_name: member?.display_name ?? input.contributor_name,
			is_recurring: input.is_recurring,
			recurring_frequency: input.is_recurring ? (input.recurring_frequency ?? 'monthly') : null,
			due_day: input.is_recurring ? input.due_day : null,
			last_paid_period: input.is_recurring && input.status === 'cleared' ? this.currentPeriod : null,
			paid_by_name: input.is_recurring && input.status === 'cleared' ? (member?.display_name ?? input.contributor_name) : null,
			paid_at: input.is_recurring && input.status === 'cleared' ? now : null,
			visibility: safeVisibility,
			entry_type: input.entry_type ?? 'expense',
			interest_rate: input.entry_type === 'investment' ? (input.interest_rate ?? null) : null,
			tenure_months: input.entry_type === 'investment' ? (input.tenure_months ?? null) : null,
			compounding: input.entry_type === 'investment' ? (input.compounding ?? 'quarterly') : null,
			expected_return: input.entry_type === 'investment' ? (input.expected_return ?? null) : null,
			notes: input.notes,
			tags: input.tags,
			idempotency_key: idempotencyKey,
			version: 1,
			created_at: now,
			updated_at: now,
			deleted_at: null
		};

		this.expenses = [newExpense, ...this.expenses];
		this.appendAudit('CREATE', newExpense.id, null, {
			title: newExpense.title,
			amount: newExpense.amount,
			category_name: newExpense.category_name,
			contributor_name: newExpense.contributor_name
		});
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			if (!navigator.onLine || !supabase) {
				this.enqueueMutation({
					operation: 'create',
					expense_id: newExpense.id,
					idempotency_key: idempotencyKey,
					payload: { ...newExpense }
				});
				toastStore.warning('Saved offline', 'Queued for sync when reconnected.');
				return newExpense;
			}
			try {
				const { data, error } = await withRetry(async () =>
					supabase
						.from('expenses')
						.insert({
							id: newExpense.id,
							user_id: ownerUserId,
							category_id: newExpense.category_id,
							category_name: newExpense.category_name,
							subcategory_id: newExpense.subcategory_id,
							subcategory_name: newExpense.subcategory_name,
							title: newExpense.title,
							merchant: newExpense.merchant,
							amount: newExpense.amount,
							currency: newExpense.currency,
							expense_date: newExpense.expense_date,
							payment_method: newExpense.payment_method,
							status: newExpense.status,
							contributor_id: newExpense.contributor_id,
							contributor_name: newExpense.contributor_name,
							is_recurring: newExpense.is_recurring,
							recurring_frequency: newExpense.recurring_frequency,
							due_day: newExpense.due_day,
							last_paid_period: newExpense.last_paid_period,
							paid_by_name: newExpense.paid_by_name,
							paid_at: newExpense.paid_at,
							visibility: newExpense.visibility,
							entry_type: newExpense.entry_type,
							interest_rate: newExpense.interest_rate,
							tenure_months: newExpense.tenure_months,
							compounding: newExpense.compounding,
							expected_return: newExpense.expected_return,
							notes: newExpense.notes,
							tags: newExpense.tags,
							idempotency_key: idempotencyKey
						})
						.select('*')
						.single()
				);
				if (error) throw error;
				if (data) {
					this.expenses = this.expenses.map((e) =>
						e.id === newExpense.id
							? {
									...data,
									amount: Number(data.amount),
									entry_type: (data.entry_type as Expense['entry_type']) ?? 'expense',
									interest_rate: data.interest_rate !== null && data.interest_rate !== undefined ? Number(data.interest_rate) : null,
									tenure_months: data.tenure_months !== null && data.tenure_months !== undefined ? Number(data.tenure_months) : null,
									compounding: (data.compounding as Expense['compounding']) ?? null,
									expected_return: data.expected_return !== null && data.expected_return !== undefined ? Number(data.expected_return) : null
								}
							: e
					);
					await this.persistLocalVault();
				}
				this.syncState = 'synced';
			} catch (err) {
				this.enqueueMutation({
					operation: 'create',
					expense_id: newExpense.id,
					idempotency_key: idempotencyKey,
					payload: { ...newExpense }
				});
				toastStore.warning('Saved to local backup queue', err instanceof Error ? err.message : 'Will retry syncing.');
			}
		}

		toastStore.success('Expense added', `${newExpense.title} paid by ${newExpense.contributor_name}.`);
		return newExpense;
	}

	async updateExpense(id: string, input: ExpenseInput, expectedVersion: number): Promise<boolean> {
		if (!this.canEdit) {
			toastStore.error('Read-only access', 'Guests cannot edit expenses.');
			return false;
		}
		const current = this.expenses.find((e) => e.id === id);
		if (!current) {
			toastStore.error('Expense not found');
			return false;
		}
		if (current.version !== expectedVersion) {
			toastStore.error('Edit conflict', 'This expense was updated elsewhere. Reopen and retry.');
			return false;
		}

		const category = this.categories.find(
			(c) => c.id === input.category_id || c.name.toLowerCase() === input.category_name.toLowerCase()
		);
		const subcategory = input.subcategory_name
			? this.subcategories.find(
					(s) =>
						s.category_id === (category?.id ?? input.category_id) &&
						(s.id === input.subcategory_id || s.name.toLowerCase() === input.subcategory_name!.toLowerCase())
				)
			: null;
		const member = this.familyMembers.find(
			(m) => m.id === input.contributor_id || m.display_name.toLowerCase() === input.contributor_name.toLowerCase()
		);
		const safeVisibility = !this.isAdmin && input.visibility === 'admin_only' ? 'family' : input.visibility;

		const updated: Expense = {
			...current,
			category_id: category?.id ?? input.category_id ?? null,
			category_name: category?.name ?? input.category_name,
			subcategory_id: subcategory?.id ?? input.subcategory_id ?? null,
			subcategory_name: subcategory?.name ?? input.subcategory_name ?? null,
			title: input.title,
			merchant: input.merchant,
			amount: input.amount,
			currency: input.currency,
			expense_date: input.expense_date,
			payment_method: input.payment_method,
			status: input.status,
			contributor_id: member?.id ?? input.contributor_id ?? null,
			contributor_name: member?.display_name ?? input.contributor_name,
			is_recurring: input.is_recurring,
			recurring_frequency: input.is_recurring ? (input.recurring_frequency ?? 'monthly') : null,
			due_day: input.is_recurring ? input.due_day : null,
			last_paid_period: input.is_recurring
				? input.status === 'cleared'
					? (current.last_paid_period ?? this.currentPeriod)
					: null
				: null,
			paid_by_name: input.is_recurring
				? input.status === 'cleared'
					? (current.paid_by_name ?? member?.display_name ?? input.contributor_name)
					: null
				: null,
			paid_at: input.is_recurring
				? input.status === 'cleared'
					? (current.paid_at ?? new Date().toISOString())
					: null
				: null,
			visibility: safeVisibility,
			entry_type: input.entry_type ?? 'expense',
			interest_rate: input.entry_type === 'investment' ? (input.interest_rate ?? null) : null,
			tenure_months: input.entry_type === 'investment' ? (input.tenure_months ?? null) : null,
			compounding: input.entry_type === 'investment' ? (input.compounding ?? 'quarterly') : null,
			expected_return: input.entry_type === 'investment' ? (input.expected_return ?? null) : null,
			notes: input.notes,
			tags: input.tags,
			version: current.version + 1,
			updated_at: new Date().toISOString()
		};

		this.expenses = this.expenses.map((e) => (e.id === id ? updated : e));
		this.appendAudit('UPDATE', id, { title: current.title, amount: current.amount }, { title: updated.title, amount: updated.amount, contributor_name: updated.contributor_name });
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			const fields = {
				category_id: updated.category_id,
				category_name: updated.category_name,
				subcategory_id: updated.subcategory_id,
				subcategory_name: updated.subcategory_name,
				title: updated.title,
				merchant: updated.merchant,
				amount: updated.amount,
				currency: updated.currency,
				expense_date: updated.expense_date,
				payment_method: updated.payment_method,
				status: updated.status,
				contributor_id: updated.contributor_id,
				contributor_name: updated.contributor_name,
				is_recurring: updated.is_recurring,
				recurring_frequency: updated.recurring_frequency,
				due_day: updated.due_day,
				last_paid_period: updated.last_paid_period,
				paid_by_name: updated.paid_by_name,
				paid_at: updated.paid_at,
				visibility: updated.visibility,
				entry_type: updated.entry_type,
				interest_rate: updated.interest_rate,
				tenure_months: updated.tenure_months,
				compounding: updated.compounding,
				expected_return: updated.expected_return,
				notes: updated.notes,
				tags: updated.tags
			};
			if (!navigator.onLine || !supabase) {
				this.enqueueMutation({
					operation: 'update',
					expense_id: id,
					idempotency_key: generateUuid(),
					expected_version: expectedVersion,
					payload: fields
				});
			} else {
				const { data, error } = await supabase
					.from('expenses')
					.update(fields)
					.eq('id', id)
					.eq('version', expectedVersion)
					.select('*')
					.maybeSingle();
				if (error || !data) {
					this.expenses = this.expenses.map((e) => (e.id === id ? current : e));
					toastStore.error('Update failed', error?.message ?? 'Record modified elsewhere.');
					return false;
				}
			}
		}

		toastStore.success('Expense updated', `${updated.title} saved.`);
		return true;
	}

	async toggleRecurringPaid(id: string, markPaid: boolean) {
		if (!this.canEdit) {
			toastStore.error('Read-only access', 'Only Admin and Home Members can update payment status.');
			return;
		}
		const target = this.expenses.find((e) => e.id === id);
		if (!target) return;

		const now = new Date().toISOString();
		const actorName = this.profile?.display_name ?? 'Member';
		const seriesKey = this.recurringSeriesKey(target);
		const targetMonth = target.expense_date.slice(0, 7);

		// When marking a recurring bill from an earlier month as Paid for the current month,
		// record a NEW entry in the current month so "This Month" KPI, charts, and Recent Expenses reflect it immediately
		// while preserving the previous month's historical record intact.
		if (markPaid && targetMonth < this.currentPeriod) {
			const existingCur = this.expenses.find(
				(e) =>
					!e.deleted_at &&
					e.is_recurring &&
					this.recurringSeriesKey(e) === seriesKey &&
					e.expense_date.slice(0, 7) === this.currentPeriod
			);
			if (existingCur) {
				await this.toggleRecurringPaid(existingCur.id, true);
				return;
			}

			const d = new Date();
			const todayIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
			const idempotencyKey = generateUuid();
			const newId = generateUuid();
			const clone: Expense = {
				...target,
				id: newId,
				expense_date: todayIso,
				status: 'cleared',
				last_paid_period: this.currentPeriod,
				paid_by_name: actorName,
				paid_at: now,
				idempotency_key: idempotencyKey,
				version: 1,
				created_at: now,
				updated_at: now,
				deleted_at: null
			};

			this.expenses = [clone, ...this.expenses];
			this.appendAudit('CREATE', clone.id, null, {
				title: clone.title,
				amount: clone.amount,
				expense_date: clone.expense_date,
				last_paid_period: clone.last_paid_period,
				paid_by_name: actorName
			});
			await this.persistLocalVault();

			if (this.mode === 'supabase') {
				const supabase = getBrowserSupabase();
				if (navigator.onLine && supabase) {
					const { data, error } = await supabase
						.from('expenses')
						.insert({
							id: clone.id,
							user_id: clone.user_id,
							category_id: clone.category_id,
							category_name: clone.category_name,
							subcategory_id: clone.subcategory_id,
							subcategory_name: clone.subcategory_name,
							title: clone.title,
							merchant: clone.merchant,
							amount: clone.amount,
							currency: clone.currency,
							expense_date: clone.expense_date,
							payment_method: clone.payment_method,
							status: clone.status,
							contributor_id: clone.contributor_id,
							contributor_name: clone.contributor_name,
							is_recurring: true,
							recurring_frequency: clone.recurring_frequency ?? 'monthly',
							due_day: clone.due_day,
							last_paid_period: clone.last_paid_period,
							paid_by_name: clone.paid_by_name,
							paid_at: clone.paid_at,
							visibility: clone.visibility,
							entry_type: clone.entry_type,
							interest_rate: clone.interest_rate,
							tenure_months: clone.tenure_months,
							compounding: clone.compounding,
							expected_return: clone.expected_return,
							notes: clone.notes,
							tags: clone.tags,
							idempotency_key: idempotencyKey
						})
						.select('*')
						.single();
					if (error) {
						this.expenses = this.expenses.filter((e) => e.id !== clone.id);
						toastStore.error('Failed to record payment', error.message);
						return;
					}
					if (data) {
						this.expenses = this.expenses.map((e) =>
							e.id === clone.id ? { ...clone, ...data, amount: Number(data.amount) } : e
						);
						await this.persistLocalVault();
					}
				}
			}

			toastStore.success('Recorded for ' + this.currentPeriod, `"${clone.title}" added to this month and marked Paid.`, {
				label: 'Undo',
				handler: () => {
					void this.softDeleteExpense(clone.id);
				}
			});
			return;
		}

		// If unmarking Paid from an older row while a current-month entry exists, update that current-month entry instead
		const rowToUpdate =
			!markPaid && targetMonth < this.currentPeriod
				? (this.expenses.find(
						(e) =>
							!e.deleted_at &&
							e.is_recurring &&
							this.recurringSeriesKey(e) === seriesKey &&
							e.last_paid_period === this.currentPeriod
					) ?? target)
				: target;

		const nextPeriod = markPaid ? this.currentPeriod : null;
		const nextStatus = markPaid ? 'cleared' : 'pending';
		const nextPaidBy = markPaid ? actorName : null;
		const nextPaidAt = markPaid ? now : null;

		this.expenses = this.expenses.map((e) =>
			e.id === rowToUpdate.id
				? {
						...e,
						status: nextStatus,
						last_paid_period: nextPeriod,
						paid_by_name: nextPaidBy,
						paid_at: nextPaidAt,
						version: e.version + 1,
						updated_at: now
					}
				: e
		);

		this.appendAudit(
			'UPDATE',
			rowToUpdate.id,
			{ title: rowToUpdate.title, last_paid_period: rowToUpdate.last_paid_period },
			{ title: rowToUpdate.title, last_paid_period: nextPeriod, paid_by_name: nextPaidBy }
		);
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			if (navigator.onLine && supabase) {
				await supabase
					.from('expenses')
					.update({
						status: nextStatus,
						last_paid_period: nextPeriod,
						paid_by_name: nextPaidBy,
						paid_at: nextPaidAt
					})
					.eq('id', rowToUpdate.id);
			}
		}

		if (markPaid) {
			toastStore.info('Marked as Paid', `"${rowToUpdate.title}" confirmed paid by ${actorName}.`, {
				label: 'Undo',
				handler: () => {
					void this.toggleRecurringPaid(rowToUpdate.id, false);
				}
			});
		} else {
			toastStore.info('Marked as Unpaid', `"${rowToUpdate.title}" is back to awaiting confirmation.`);
		}
	}

	async softDeleteExpense(id: string) {
		if (!this.canDelete) {
			toastStore.error('Read-only access', 'Guests cannot delete expenses.');
			return;
		}
		const target = this.expenses.find((e) => e.id === id);
		if (!target) return;

		const deletedAt = new Date().toISOString();
		this.expenses = this.expenses.map((e) =>
			e.id === id ? { ...e, deleted_at: deletedAt, updated_at: deletedAt, version: e.version + 1 } : e
		);
		this.appendAudit('SOFT_DELETE', id, { title: target.title, deleted_at: null }, { title: target.title, deleted_at: deletedAt });
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			if (navigator.onLine && supabase) {
				await supabase.from('expenses').update({ deleted_at: deletedAt }).eq('id', id);
			}
		}

		toastStore.info('Moved to Trash', `"${target.title}" removed.`, {
			label: 'Undo',
			handler: () => {
				void this.restoreExpense(id);
			}
		});
	}

	async restoreExpense(id: string) {
		const target = this.expenses.find((e) => e.id === id);
		if (!target) return;

		const now = new Date().toISOString();
		this.expenses = this.expenses.map((e) =>
			e.id === id ? { ...e, deleted_at: null, updated_at: now, version: e.version + 1 } : e
		);
		this.appendAudit('RESTORE', id, { title: target.title, deleted_at: target.deleted_at }, { title: target.title, deleted_at: null });
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			await supabase?.from('expenses').update({ deleted_at: null }).eq('id', id);
		}
		toastStore.success('Expense restored', `"${target.title}" is back.`);
	}

	async permanentlyDeleteExpense(id: string) {
		if (!this.isAdmin) return;
		const target = this.expenses.find((e) => e.id === id);
		if (!target) return;

		this.expenses = this.expenses.filter((e) => e.id !== id);
		this.appendAudit('HARD_DELETE', id, { title: target.title, amount: target.amount }, null);
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			await supabase?.from('expenses').delete().eq('id', id);
		}
		toastStore.success('Permanently removed', `"${target.title}" purged.`);
	}

	async emptyTrash() {
		if (!this.isAdmin) return;
		const trashed = [...this.deletedExpenses];
		for (const item of trashed) {
			await this.permanentlyDeleteExpense(item.id);
		}
	}

	// ---------------------------------------------------------------------------
	// Categories CRUD (Updatable / Renameable!)
	// ---------------------------------------------------------------------------
	async addCategory(input: CategoryInput): Promise<boolean> {
		if (!this.canManageCategories) {
			toastStore.error('Unauthorized', 'Only Admins can add categories.');
			return false;
		}
		const duplicate = this.categories.some((c) => c.name.toLowerCase() === input.name.toLowerCase());
		if (duplicate) {
			toastStore.error('Category already exists', `Choose a different name than "${input.name}".`);
			return false;
		}
		const cat: Category = {
			id: generateUuid(),
			user_id: this.profile?.id ?? DEMO_USER_ID,
			name: input.name,
			color: input.color,
			icon: input.icon,
			monthly_limit: input.monthly_limit,
			is_default: false,
			created_at: new Date().toISOString()
		};
		this.categories = [...this.categories, cat].sort((a, b) => a.name.localeCompare(b.name));
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			const { error } = await supabase!.from('categories').insert(cat);
			if (error) {
				this.categories = this.categories.filter((c) => c.id !== cat.id);
				toastStore.error('Failed to add category', error.message);
				return false;
			}
		}
		toastStore.success('Category added', `${cat.name} is ready.`);
		return true;
	}

	async updateCategory(id: string, input: CategoryInput): Promise<boolean> {
		if (!this.canManageCategories) {
			toastStore.error('Unauthorized', 'Only Admins can update categories.');
			return false;
		}
		const current = this.categories.find((c) => c.id === id);
		if (!current) return false;

		const clash = this.categories.some(
			(c) => c.id !== id && c.name.toLowerCase() === input.name.toLowerCase()
		);
		if (clash) {
			toastStore.error('Name already used', `Another category is already named "${input.name}".`);
			return false;
		}

		const updated: Category = {
			...current,
			name: input.name,
			color: input.color,
			icon: input.icon,
			monthly_limit: input.monthly_limit
		};

		this.categories = this.categories
			.map((c) => (c.id === id ? updated : c))
			.sort((a, b) => a.name.localeCompare(b.name));

		// Propagate renamed category to all matching expenses cleanly!
		if (current.name !== updated.name) {
			this.expenses = this.expenses.map((e) =>
				e.category_id === id || e.category_name.toLowerCase() === current.name.toLowerCase()
					? { ...e, category_name: updated.name }
					: e
			);
		}
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			await supabase!.from('categories').update({
				name: updated.name,
				color: updated.color,
				icon: updated.icon,
				monthly_limit: updated.monthly_limit
			}).eq('id', id);
			if (current.name !== updated.name) {
				await supabase!.from('expenses').update({ category_name: updated.name }).eq('category_id', id);
			}
		}

		toastStore.success('Category updated', `${updated.name} saved across your expenses.`);
		return true;
	}

	async removeCategory(id: string) {
		if (!this.canManageCategories) return;
		const target = this.categories.find((c) => c.id === id);
		if (!target) return;
		this.categories = this.categories.filter((c) => c.id !== id);
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			await supabase?.from('categories').delete().eq('id', id);
		}
		toastStore.info('Category removed');
	}

	async addSubcategory(input: SubcategoryInput): Promise<boolean> {
		if (!this.canManageCategories) {
			toastStore.error('Unauthorized', 'Only Admins can add subcategories.');
			return false;
		}
		const clash = this.subcategories.some(
			(s) => s.category_id === input.category_id && s.name.toLowerCase() === input.name.toLowerCase()
		);
		if (clash) {
			toastStore.error('Subcategory exists', `"${input.name}" is already in this category.`);
			return false;
		}
		const sub: Subcategory = {
			id: generateUuid(),
			user_id: this.profile?.id ?? DEMO_USER_ID,
			category_id: input.category_id,
			name: input.name,
			created_at: new Date().toISOString()
		};
		this.subcategories = [...this.subcategories, sub].sort((a, b) => a.name.localeCompare(b.name));

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			const { error } = await supabase!.from('subcategories').insert(sub);
			if (error) {
				this.subcategories = this.subcategories.filter((s) => s.id !== sub.id);
				toastStore.error('Failed to add subcategory', error.message);
				return false;
			}
		}
		toastStore.success('Subcategory added', `${sub.name} ready.`);
		return true;
	}

	async removeSubcategory(id: string) {
		if (!this.canManageCategories) return;
		this.subcategories = this.subcategories.filter((s) => s.id !== id);
		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			await supabase?.from('subcategories').delete().eq('id', id);
		}
		toastStore.info('Subcategory removed');
	}

	async updateOwnProfile(displayName: string, theme: ThemePreference): Promise<boolean> {
		if (!this.profile) return false;
		const trimmed = displayName.trim();
		if (trimmed.length < 2 || trimmed.length > 80) {
			toastStore.error('Invalid name', 'Display name must be between 2 and 80 characters.');
			return false;
		}
		const prevName = this.profile.display_name;
		const next: UserProfile = {
			...this.profile,
			display_name: trimmed,
			theme,
			updated_at: new Date().toISOString()
		};
		this.profile = next;
		this.setTheme(theme);

		if (prevName !== trimmed) {
			this.familyMembers = this.familyMembers.map((m) =>
				m.email && m.email.toLowerCase() === next.email.toLowerCase()
					? { ...m, display_name: trimmed }
					: m
			);
			this.expenses = this.expenses.map((e) =>
				e.contributor_name === prevName ? { ...e, contributor_name: trimmed } : e
			);
		}
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			const { error } = await supabase!.from('user_profiles').update({
				display_name: trimmed,
				theme
			}).eq('id', next.id);
			if (error) {
				toastStore.error('Profile update failed', error.message);
				return false;
			}
		}

		toastStore.success('Profile updated', 'Your name and theme preference are saved.');
		return true;
	}

	async updateProfile(input: ProfileUpdateInput): Promise<boolean> {
		if (!this.profile) return false;
		const next: UserProfile = {
			...this.profile,
			display_name: input.display_name,
			currency: input.currency,
			monthly_budget: input.monthly_budget,
			retention_days: input.retention_days,
			theme: input.theme,
			updated_at: new Date().toISOString()
		};
		this.profile = next;
		this.setTheme(input.theme);
		await this.persistLocalVault();

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			const { error } = await supabase!.from('user_profiles').update({
				display_name: next.display_name,
				currency: next.currency,
				monthly_budget: next.monthly_budget,
				retention_days: next.retention_days,
				theme: next.theme
			}).eq('id', next.id);
			if (error) {
				toastStore.error('Settings sync failed', error.message);
				return false;
			}
		}
		toastStore.success('Settings saved');
		return true;
	}

	async saveMonthlyIncome(input: MonthlyIncomeInput): Promise<boolean> {
		if (!this.canUsePersonal || !this.profile) {
			toastStore.error('Restricted', 'Personal salary tracking is available only to Admin and Home Members.');
			return false;
		}
		const now = new Date().toISOString();
		const existing = this.monthlyIncomes.find((row) => row.period === input.period);
		const record: MonthlyIncome = {
			id: existing?.id ?? generateUuid(),
			user_id: this.profile.id,
			period: input.period,
			salary_amount: input.salary_amount,
			other_income: input.other_income,
			currency: input.currency,
			notes: input.notes,
			created_at: existing?.created_at ?? now,
			updated_at: now
		};

		this.monthlyIncomes = [
			record,
			...this.monthlyIncomes.filter((row) => row.period !== input.period)
		].sort((a, b) => b.period.localeCompare(a.period));

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			const { data, error } = await supabase!
				.from('monthly_incomes')
				.upsert(
					{
						user_id: this.profile.id,
						period: input.period,
						salary_amount: input.salary_amount,
						other_income: input.other_income,
						currency: input.currency,
						notes: input.notes
					},
					{ onConflict: 'user_id,period' }
				)
				.select('*')
				.single();
			if (error) {
				toastStore.error('Salary save failed', error.message);
				return false;
			}
			if (data) {
				const synced: MonthlyIncome = {
					id: String(data.id),
					user_id: String(data.user_id),
					period: String(data.period),
					salary_amount: Number(data.salary_amount),
					other_income: Number(data.other_income),
					currency: data.currency,
					notes: String(data.notes ?? ''),
					created_at: String(data.created_at),
					updated_at: String(data.updated_at)
				};
				this.monthlyIncomes = [
					synced,
					...this.monthlyIncomes.filter((row) => row.period !== synced.period)
				].sort((a, b) => b.period.localeCompare(a.period));
			}
		}

		toastStore.success('Salary updated', `Private salary for ${input.period} saved (only visible to you).`);
		return true;
	}

	// ---------------------------------------------------------------------------
	// Money Manager: Daily Calendar Memos
	// ---------------------------------------------------------------------------
	async saveDayMemo(input: DayMemoInput): Promise<boolean> {
		if (!this.canAdd || !this.profile) {
			toastStore.warning('Read-only access', 'Guests cannot add daily memos.');
			return false;
		}
		const now = new Date().toISOString();
		const existing = this.dayMemos.find(
			(m) =>
				m.user_id === this.profile!.id &&
				m.memo_date === input.memo_date &&
				m.visibility === input.visibility
		);
		const record: DayMemo = {
			id: existing?.id ?? generateUuid(),
			user_id: this.profile.id,
			memo_date: input.memo_date,
			visibility: input.visibility,
			note: input.note.trim(),
			created_at: existing?.created_at ?? now,
			updated_at: now
		};

		this.dayMemos = [
			record,
			...this.dayMemos.filter(
				(m) =>
					!(
						m.user_id === record.user_id &&
						m.memo_date === record.memo_date &&
						m.visibility === record.visibility
					)
			)
		].sort((a, b) => b.memo_date.localeCompare(a.memo_date));

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			if (supabase) {
				const { data, error } = await supabase
					.from('day_memos')
					.upsert(
						{
							user_id: this.profile.id,
							memo_date: record.memo_date,
							visibility: record.visibility,
							note: record.note
						},
						{ onConflict: 'user_id,memo_date,visibility' }
					)
					.select('*')
					.single();
				if (error) {
					toastStore.error('Memo save failed', error.message);
					return false;
				}
				if (data) {
					const synced: DayMemo = {
						id: String(data.id),
						user_id: String(data.user_id),
						memo_date: String(data.memo_date),
						visibility: data.visibility === 'personal' ? 'personal' : 'family',
						note: String(data.note ?? ''),
						created_at: String(data.created_at),
						updated_at: String(data.updated_at)
					};
					this.dayMemos = [
						synced,
						...this.dayMemos.filter(
							(m) =>
								!(
									m.user_id === synced.user_id &&
									m.memo_date === synced.memo_date &&
									m.visibility === synced.visibility
								)
						)
					].sort((a, b) => b.memo_date.localeCompare(a.memo_date));
				}
			}
		}

		toastStore.success('Daily memo saved', input.memo_date);
		return true;
	}

	async deleteDayMemo(id: string): Promise<boolean> {
		const target = this.dayMemos.find((m) => m.id === id);
		if (!target || target.user_id !== this.profile?.id) {
			toastStore.error('Cannot delete memo', 'You can only remove memos you wrote.');
			return false;
		}
		this.dayMemos = this.dayMemos.filter((m) => m.id !== id);
		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			if (supabase) {
				const { error } = await supabase.from('day_memos').delete().eq('id', id);
				if (error) {
					this.dayMemos = [target, ...this.dayMemos].sort((a, b) => b.memo_date.localeCompare(a.memo_date));
					toastStore.error('Memo delete failed', error.message);
					return false;
				}
			}
		}
		toastStore.info('Memo removed');
		return true;
	}

	// ---------------------------------------------------------------------------
	// Money Manager: Per-Month & Per-Scope Budget Targets
	// ---------------------------------------------------------------------------
	async saveBudgetTarget(input: BudgetTargetInput): Promise<boolean> {
		if (!this.profile) return false;
		if (input.visibility === 'family' && !this.isAdmin) {
			toastStore.error('Admin only', 'Only the household Admin can modify shared family budgets.');
			return false;
		}
		if (input.visibility === 'personal' && !this.canUsePersonal) {
			toastStore.error('Restricted', 'Personal budgets are available only to Admin and Home Members.');
			return false;
		}

		const now = new Date().toISOString();
		const categoryId = input.category_id ?? null;
		const existing = this.budgetTargets.find(
			(t) =>
				t.user_id === this.profile!.id &&
				t.period === input.period &&
				t.visibility === input.visibility &&
				(t.category_id ?? null) === categoryId
		);

		const record: BudgetTarget = {
			id: existing?.id ?? generateUuid(),
			user_id: this.profile.id,
			period: input.period,
			visibility: input.visibility,
			category_id: categoryId,
			amount: input.amount,
			notes: input.notes ?? '',
			created_at: existing?.created_at ?? now,
			updated_at: now
		};

		this.budgetTargets = [
			record,
			...this.budgetTargets.filter(
				(t) =>
					!(
						t.user_id === record.user_id &&
						t.period === record.period &&
						t.visibility === record.visibility &&
						(t.category_id ?? null) === categoryId
					)
			)
		].sort((a, b) => b.period.localeCompare(a.period));

		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			if (supabase) {
				let res;
				if (existing) {
					res = await supabase
						.from('budget_targets')
						.update({ amount: record.amount, notes: record.notes })
						.eq('id', existing.id)
						.select('*')
						.single();
				} else {
					res = await supabase
						.from('budget_targets')
						.insert({
							user_id: this.profile.id,
							period: record.period,
							visibility: record.visibility,
							category_id: categoryId,
							amount: record.amount,
							notes: record.notes
						})
						.select('*')
						.single();
				}
				if (res.error) {
					toastStore.error('Budget save failed', res.error.message);
					return false;
				}
				if (res.data) {
					const d = res.data;
					const synced: BudgetTarget = {
						id: String(d.id),
						user_id: String(d.user_id),
						period: String(d.period),
						visibility: d.visibility === 'personal' ? 'personal' : 'family',
						category_id: d.category_id ? String(d.category_id) : null,
						amount: Number(d.amount ?? 0),
						notes: String(d.notes ?? ''),
						created_at: String(d.created_at),
						updated_at: String(d.updated_at)
					};
					this.budgetTargets = [
						synced,
						...this.budgetTargets.filter((t) => t.id !== record.id && t.id !== synced.id)
					].sort((a, b) => b.period.localeCompare(a.period));
				}
			}
		}

		toastStore.success('Budget saved', `Target updated for ${input.period}.`);
		return true;
	}

	async deleteBudgetTarget(id: string): Promise<boolean> {
		const target = this.budgetTargets.find((t) => t.id === id);
		if (!target) return false;
		if (target.visibility === 'family' && !this.isAdmin) {
			toastStore.error('Admin only', 'Only the household Admin can remove shared family budgets.');
			return false;
		}
		if (target.user_id !== this.profile?.id) return false;
		this.budgetTargets = this.budgetTargets.filter((t) => t.id !== id);
		if (this.mode === 'supabase') {
			const supabase = getBrowserSupabase();
			if (supabase) {
				const { error } = await supabase.from('budget_targets').delete().eq('id', id);
				if (error) {
					this.budgetTargets = [target, ...this.budgetTargets].sort((a, b) => b.period.localeCompare(a.period));
					toastStore.error('Budget delete failed', error.message);
					return false;
				}
			}
		}
		toastStore.info('Budget override cleared');
		return true;
	}

	// ---------------------------------------------------------------------------
	// Backups (SHA-256 Verified)
	// ---------------------------------------------------------------------------
	async exportJsonBackup() {
		const exportedAt = new Date().toISOString();
		const canonical = canonicalizeBackupPayload({
			schema_version: 2,
			exported_at: exportedAt,
			profile: this.profile,
			family_members: this.familyMembers,
			categories: this.categories,
			expenses: this.expenses,
			audit_log: this.auditLog
		});
		const checksum = await sha256Hex(canonical);
		const snapshot: BackupSnapshot = {
			schema_version: 2,
			exported_at: exportedAt,
			checksum_sha256: checksum,
			source_mode: this.mode,
			profile: this.profile,
			family_members: this.familyMembers,
			categories: this.categories,
			expenses: this.expenses,
			audit_log: this.auditLog
		};
		downloadTextFile(`logismos-backup-${exportedAt.slice(0, 10)}.json`, JSON.stringify(snapshot, null, 2), 'application/json');
		toastStore.success('Backup downloaded', `SHA-256: ${checksum.slice(0, 12)}…`);
	}

	exportCsv(includeDeleted = false) {
		const list = includeDeleted && this.isAdmin ? this.expenses : this.activeExpenses;
		const csv = expensesToSafeCsv(list);
		downloadTextFile(`logismos-expenses-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
		toastStore.success('CSV exported');
	}

	async importJsonBackup(fileText: string): Promise<{ ok: boolean; message: string }> {
		let parsed: unknown;
		try {
			parsed = JSON.parse(fileText);
		} catch {
			return { ok: false, message: 'Invalid JSON file format.' };
		}

		const validated = backupSnapshotSchema.safeParse(parsed);
		if (!validated.success) {
			return { ok: false, message: validated.error.issues[0]?.message ?? 'Backup schema validation failed.' };
		}

		const snapshot = validated.data;
		const canonical = canonicalizeBackupPayload({
			schema_version: snapshot.schema_version,
			exported_at: snapshot.exported_at,
			profile: snapshot.profile,
			family_members: snapshot.family_members,
			categories: snapshot.categories,
			expenses: snapshot.expenses,
			audit_log: snapshot.audit_log
		});
		const computedChecksum = await sha256Hex(canonical);

		if (computedChecksum.toLowerCase() !== snapshot.checksum_sha256.toLowerCase()) {
			return {
				ok: false,
				message: 'Integrity check failed: SHA-256 checksum mismatch. Restore aborted.'
			};
		}

		const existingExpenseMap = new Map(this.expenses.map((e) => [e.id, e]));
		let restoredCount = 0;
		for (const item of snapshot.expenses) {
			if (!existingExpenseMap.has(item.id)) {
				existingExpenseMap.set(item.id, {
					...item,
					category_id: item.category_id ?? null,
					subcategory_id: item.subcategory_id ?? null,
					subcategory_name: item.subcategory_name ?? null,
					contributor_id: item.contributor_id ?? null,
					contributor_name: item.contributor_name ?? 'Self',
					is_recurring: item.is_recurring ?? false,
					recurring_frequency: item.recurring_frequency ?? null,
					due_day: item.due_day ?? null,
					last_paid_period: item.last_paid_period ?? null,
					paid_by_name: item.paid_by_name ?? null,
					paid_at: item.paid_at ?? null,
					visibility: item.visibility ?? 'family',
					entry_type: item.entry_type ?? 'expense',
					interest_rate: item.interest_rate ?? null,
					tenure_months: item.tenure_months ?? null,
					compounding: item.compounding ?? null,
					expected_return: item.expected_return ?? null,
					idempotency_key: item.idempotency_key ?? null,
					deleted_at: item.deleted_at ?? null,
					user_id: this.profile?.id ?? item.user_id
				});
				restoredCount += 1;
			}
		}

		this.expenses = Array.from(existingExpenseMap.values()).sort((a, b) =>
			b.expense_date.localeCompare(a.expense_date)
		);
		await this.persistLocalVault();

		return {
			ok: true,
			message: `SHA-256 verified! Merged ${restoredCount} new expense record(s).`
		};
	}

	async resetDemoData() {
		if (!dev || this.mode !== 'local_vault') return;
		const role = this.profile?.role ?? 'admin';
		const email = this.profile?.email ?? 'alex.rivera@logismos.app';
		const name = this.profile?.display_name ?? 'Alex Rivera';
		this.profile = createSeedProfile(email, name, role);
		this.familyMembers = createSeedFamilyMembers(this.profile.id);
		this.categories = createSeedCategories(this.profile.id);
		this.expenses = createSeedExpenses(this.profile.id);
		this.auditLog = createSeedAuditLog(this.expenses, this.profile.id);
		await this.persistLocalVault();
		toastStore.success('Demo vault refreshed');
	}

	openAddModal() {
		if (!this.canAdd) {
			toastStore.warning('Read-only access', 'Guests cannot add expenses.');
			return;
		}
		this.editingExpense = null;
		this.addModalOpen = true;
	}

	openEditModal(expense: Expense) {
		if (!this.canEdit) {
			toastStore.warning('Read-only access', 'Guests cannot edit expenses.');
			return;
		}
		this.editingExpense = expense;
		this.addModalOpen = true;
	}

	closeExpenseModal() {
		this.addModalOpen = false;
		this.editingExpense = null;
	}
}

export const workspace = new WorkspaceStore();
