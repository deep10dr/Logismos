export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'INR' | 'JPY' | 'CAD' | 'AUD' | 'SGD';

export type PaymentMethod =
	| 'credit_card'
	| 'debit_card'
	| 'cash'
	| 'upi'
	| 'bank_transfer'
	| 'wallet'
	| 'other'
	| 'card';

export type ExpenseStatus = 'cleared' | 'pending' | 'reimbursable';

export type ThemePreference = 'light' | 'dark' | 'system';

export type UserRole = 'admin' | 'member' | 'guest';

export type ExpenseVisibility = 'family' | 'admin_only' | 'guest_summary' | 'personal';

export type WorkspaceScope = 'family' | 'personal';

export type EntryType = 'expense' | 'investment';

export type CompoundingType = 'monthly' | 'quarterly' | 'yearly' | 'simple' | 'chit_dividend';

export type RecurringFrequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export type AuditAction = 'CREATE' | 'UPDATE' | 'SOFT_DELETE' | 'RESTORE' | 'HARD_DELETE';

export type SyncState = 'synced' | 'syncing' | 'offline_queued' | 'degraded' | 'local_vault';

export type ChartViewType = 'bar' | 'line' | 'donut' | 'horizontal';

export interface UserProfile {
	id: string;
	email: string;
	display_name: string;
	role: UserRole;
	currency: CurrencyCode;
	monthly_budget: number;
	retention_days: number;
	theme: ThemePreference;
	created_at: string;
	updated_at: string;
}

export interface FamilyMember {
	id: string;
	owner_user_id: string;
	display_name: string;
	relation: string;
	email: string;
	role: UserRole;
	avatar_color: string;
	created_at: string;
}

export interface Category {
	id: string;
	user_id: string;
	name: string;
	color: string;
	icon: string;
	monthly_limit: number | null;
	is_default: boolean;
	created_at: string;
}

export interface Subcategory {
	id: string;
	user_id: string;
	category_id: string;
	name: string;
	created_at: string;
}

export interface Expense {
	id: string;
	user_id: string;
	category_id: string | null;
	category_name: string;
	subcategory_id: string | null;
	subcategory_name: string | null;
	title: string;
	merchant: string;
	amount: number;
	currency: CurrencyCode;
	expense_date: string; // YYYY-MM-DD
	payment_method: PaymentMethod;
	status: ExpenseStatus;
	contributor_id: string | null;
	contributor_name: string;
	is_recurring: boolean;
	recurring_frequency: RecurringFrequency | null;
	due_day: number | null;
	last_paid_period: string | null; // YYYY-MM when last confirmed paid
	paid_by_name: string | null;
	paid_at: string | null;
	visibility: ExpenseVisibility;
	entry_type: EntryType;
	interest_rate: number | null;
	tenure_months: number | null;
	compounding: CompoundingType | null;
	expected_return: number | null;
	notes: string;
	tags: string[];
	idempotency_key: string | null;
	version: number;
	created_at: string;
	updated_at: string;
	deleted_at: string | null;
}

export interface AuditLogEntry {
	id: number;
	user_id: string;
	expense_id: string;
	action: AuditAction;
	old_data: Partial<Expense> | null;
	new_data: Partial<Expense> | null;
	actor_id: string | null;
	created_at: string;
}

export interface QueuedMutation {
	id: string;
	operation: 'create' | 'update' | 'soft_delete' | 'restore' | 'hard_delete';
	expense_id: string;
	idempotency_key: string;
	payload: Record<string, unknown>;
	expected_version?: number;
	attempts: number;
	created_at: string;
	last_error: string | null;
}

export interface BackupSnapshot {
	schema_version: number;
	exported_at: string;
	checksum_sha256: string;
	source_mode: 'supabase' | 'local_vault';
	profile: UserProfile | null;
	family_members: FamilyMember[];
	categories: Category[];
	subcategories?: Subcategory[];
	expenses: Expense[];
	audit_log: AuditLogEntry[];
}

export interface MonthlyIncome {
	id: string;
	user_id: string;
	period: string; // YYYY-MM
	salary_amount: number;
	other_income: number;
	currency: CurrencyCode;
	notes: string;
	created_at: string;
	updated_at: string;
}

export interface DayMemo {
	id: string;
	user_id: string;
	memo_date: string; // YYYY-MM-DD
	visibility: 'family' | 'personal';
	note: string;
	created_at: string;
	updated_at: string;
}

export interface BudgetTarget {
	id: string;
	user_id: string;
	period: string; // YYYY-MM
	visibility: 'family' | 'personal';
	category_id: string | null; // null = overall monthly budget
	amount: number;
	notes: string;
	created_at: string;
	updated_at: string;
}

export interface ExpenseFilters {
	search: string;
	category: string; // 'all' or category_name
	subcategory?: string; // 'all' or subcategory_name
	contributor: string; // 'all' or contributor_name
	paymentMethod: string; // 'all' or PaymentMethod
	status: string; // 'all' or ExpenseStatus
	recurring: 'all' | 'recurring' | 'one_time';
	dateFrom: string;
	dateTo: string;
	sortBy: 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc' | 'title_asc';
}
