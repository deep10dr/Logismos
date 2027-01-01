import { z } from 'zod';

export const CURRENCY_CODES = ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'CAD', 'AUD', 'SGD'] as const;
export const PAYMENT_METHODS = [
	'credit_card',
	'debit_card',
	'cash',
	'upi',
	'bank_transfer',
	'wallet',
	'other',
	'card'
] as const;
export const EXPENSE_STATUSES = ['cleared', 'pending', 'reimbursable'] as const;
export const THEME_PREFERENCES = ['light', 'dark', 'system'] as const;
export const USER_ROLES = ['admin', 'member', 'guest'] as const;
export const EXPENSE_VISIBILITIES = ['family', 'guest_summary', 'admin_only', 'personal'] as const;
export const RECURRING_FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
export const ENTRY_TYPES = ['expense', 'investment'] as const;
export const COMPOUNDING_TYPES = ['quarterly', 'monthly', 'yearly', 'simple', 'chit_dividend'] as const;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const expenseInputSchema = z.object({
	title: z
		.string()
		.trim()
		.min(1, 'Title is required')
		.max(120, 'Title must be 120 characters or fewer'),
	merchant: z.string().trim().max(80, 'Merchant must be 80 characters or fewer').default(''),
	amount: z.coerce
		.number({ error: 'Enter a valid amount' })
		.finite('Amount must be finite')
		.positive('Amount must be greater than 0')
		.max(99_999_999.99, 'Amount exceeds the maximum allowed limit')
		.transform((val) => Math.round(val * 100) / 100),
	currency: z.enum(CURRENCY_CODES).default('USD'),
	expense_date: z
		.string()
		.regex(ISO_DATE_RE, 'Use YYYY-MM-DD date format')
		.refine((val) => !Number.isNaN(Date.parse(`${val}T00:00:00Z`)), 'Invalid calendar date'),
	category_id: z.string().nullable().optional().default(null),
	category_name: z
		.string()
		.trim()
		.min(1, 'Category is required')
		.max(40, 'Category must be 40 characters or fewer'),
	subcategory_id: z.string().nullable().optional().default(null),
	subcategory_name: z
		.union([z.string().trim().max(40, 'Subcategory must be 40 characters or fewer'), z.null()])
		.transform((val) => (!val ? null : val))
		.optional()
		.default(null),
	payment_method: z.enum(PAYMENT_METHODS).default('debit_card'),
	status: z.enum(EXPENSE_STATUSES).default('cleared'),
	contributor_id: z.string().nullable().optional().default(null),
	contributor_name: z
		.string()
		.trim()
		.min(1, 'Select who paid / contributed')
		.max(80, 'Contributor name is too long')
		.default('Self'),
	is_recurring: z.boolean().default(false),
	recurring_frequency: z.enum(RECURRING_FREQUENCIES).nullable().optional().default(null),
	due_day: z
		.union([z.coerce.number().int().min(1).max(31), z.literal(''), z.null()])
		.transform((val) => (val === '' || val === null ? null : Number(val)))
		.default(null),
	visibility: z.enum(EXPENSE_VISIBILITIES).default('family'),
	entry_type: z.enum(ENTRY_TYPES).default('expense'),
	interest_rate: z
		.union([z.coerce.number().finite().min(0).max(100), z.literal(''), z.null()])
		.transform((val) => (val === '' || val === null ? null : Math.round(Number(val) * 1000) / 1000))
		.default(null),
	tenure_months: z
		.union([z.coerce.number().int().min(1).max(600), z.literal(''), z.null()])
		.transform((val) => (val === '' || val === null ? null : Number(val)))
		.default(null),
	compounding: z.enum(COMPOUNDING_TYPES).nullable().optional().default(null),
	expected_return: z
		.union([z.coerce.number().finite().min(0).max(999_999_999.99), z.literal(''), z.null()])
		.transform((val) => (val === '' || val === null ? null : Math.round(Number(val) * 100) / 100))
		.default(null),
	notes: z.string().trim().max(1000, 'Notes must be 1000 characters or fewer').default(''),
	tags: z
		.array(z.string().trim().min(1).max(24))
		.max(10, 'Maximum 10 tags allowed')
		.default([]),
	idempotency_key: z.string().uuid().optional()
});

export const subcategoryInputSchema = z.object({
	category_id: z.string().min(1, 'Parent category is required'),
	name: z.string().trim().min(1, 'Subcategory name is required').max(40, 'Max 40 characters')
});

export const categoryInputSchema = z.object({
	name: z.string().trim().min(1, 'Name is required').max(40, 'Max 40 characters'),
	color: z.string().regex(HEX_COLOR_RE, 'Use a valid hex color like #0f766e'),
	icon: z.string().trim().min(1).max(32).default('tag'),
	monthly_limit: z
		.union([z.coerce.number().min(0).max(99_999_999.99), z.literal(''), z.null()])
		.transform((val) => (val === '' || val === null ? null : Math.round(Number(val) * 100) / 100))
		.default(null)
});

export const familyMemberInputSchema = z.object({
	display_name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
	relation: z.string().trim().min(1, 'Relation is required').max(40).default('Family'),
	email: z
		.union([z.string().trim().email('Enter a valid email').max(254), z.literal('')])
		.default(''),
	role: z.enum(USER_ROLES).default('member'),
	avatar_color: z.string().regex(HEX_COLOR_RE, 'Invalid hex color').default('#0f766e')
});

export const monthlyIncomeSchema = z.object({
	period: z.string().regex(PERIOD_RE, 'Use YYYY-MM period format'),
	salary_amount: z.coerce
		.number({ error: 'Enter a valid salary amount' })
		.finite()
		.min(0, 'Salary cannot be negative')
		.max(99_999_999.99)
		.transform((val) => Math.round(val * 100) / 100),
	other_income: z.coerce
		.number()
		.finite()
		.min(0, 'Other income cannot be negative')
		.max(99_999_999.99)
		.default(0)
		.transform((val) => Math.round(val * 100) / 100),
	currency: z.enum(CURRENCY_CODES).default('INR'),
	notes: z.string().trim().max(500).default('')
});

export const dayMemoInputSchema = z.object({
	memo_date: z
		.string()
		.regex(ISO_DATE_RE, 'Use YYYY-MM-DD date format')
		.refine((val) => !Number.isNaN(Date.parse(`${val}T00:00:00Z`)), 'Invalid calendar date'),
	visibility: z.enum(['family', 'personal']).default('family'),
	note: z.string().trim().min(1, 'Memo cannot be empty').max(500, 'Max 500 characters')
});

export const budgetTargetInputSchema = z.object({
	period: z.string().regex(PERIOD_RE, 'Use YYYY-MM period format'),
	visibility: z.enum(['family', 'personal']).default('family'),
	category_id: z.string().uuid().nullable().optional().default(null),
	amount: z.coerce
		.number({ error: 'Enter a valid budget amount' })
		.finite('Amount must be finite')
		.min(0, 'Budget cannot be negative')
		.max(99_999_999.99)
		.transform((val) => Math.round(val * 100) / 100),
	notes: z.string().trim().max(240, 'Max 240 characters').default('')
});

export const profileUpdateSchema = z.object({
	display_name: z.string().trim().min(1, 'Display name is required').max(80),
	currency: z.enum(CURRENCY_CODES),
	monthly_budget: z.coerce.number().finite().min(0).max(99_999_999.99),
	retention_days: z.coerce.number().int().min(7).max(365),
	theme: z.enum(THEME_PREFERENCES)
});

export const loginSchema = z.object({
	email: z.string().trim().email('Enter a valid email address').max(254),
	password: z.string().min(6, 'Password must be at least 6 characters').max(128)
});

export const signupSchema = z
	.object({
		display_name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
		email: z.string().trim().email('Enter a valid email address').max(254),
		password: z
			.string()
			.min(8, 'Use at least 8 characters')
			.max(128)
			.regex(/[A-Za-z]/, 'Include at least one letter')
			.regex(/[0-9]/, 'Include at least one number'),
		confirm_password: z.string()
	})
	.refine((data) => data.password === data.confirm_password, {
		message: 'Passwords do not match',
		path: ['confirm_password']
	});

export const backupSnapshotSchema = z.object({
	schema_version: z.number().int().min(1).max(2),
	exported_at: z.string().min(1),
	checksum_sha256: z.string().length(64).regex(/^[a-f0-9]{64}$/i, 'Invalid SHA-256 checksum format'),
	source_mode: z.enum(['supabase', 'local_vault']).optional().default('local_vault'),
	profile: z.record(z.string(), z.unknown()).nullable().optional().default(null),
	family_members: z.array(z.record(z.string(), z.unknown())).optional().default([]),
	categories: z.array(
		z.object({
			id: z.string().min(1),
			user_id: z.string().min(1),
			name: z.string().min(1).max(40),
			color: z.string().regex(HEX_COLOR_RE),
			icon: z.string().min(1).max(32),
			monthly_limit: z.number().nullable().optional().default(null),
			is_default: z.boolean().optional().default(false),
			created_at: z.string()
		})
	),
	expenses: z.array(
		z.object({
			id: z.string().min(1),
			user_id: z.string().min(1),
			category_id: z.string().nullable().optional().default(null),
			category_name: z.string().min(1).max(40),
			subcategory_id: z.string().nullable().optional().default(null),
			subcategory_name: z.string().max(40).nullable().optional().default(null),
			title: z.string().min(1).max(120),
			merchant: z.string().max(80).default(''),
			amount: z.number().positive().max(99_999_999.99),
			currency: z.enum(CURRENCY_CODES).default('USD'),
			expense_date: z.string().regex(ISO_DATE_RE),
			payment_method: z.enum(PAYMENT_METHODS).default('debit_card'),
			status: z.enum(EXPENSE_STATUSES).default('cleared'),
			contributor_id: z.string().nullable().optional().default(null),
			contributor_name: z.string().max(80).optional().default('Self'),
			is_recurring: z.boolean().optional().default(false),
			recurring_frequency: z.enum(RECURRING_FREQUENCIES).nullable().optional().default(null),
			due_day: z.number().int().min(1).max(31).nullable().optional().default(null),
			last_paid_period: z.string().nullable().optional().default(null),
			paid_by_name: z.string().max(80).nullable().optional().default(null),
			paid_at: z.string().nullable().optional().default(null),
			visibility: z.enum(EXPENSE_VISIBILITIES).optional().default('family'),
			entry_type: z.enum(ENTRY_TYPES).optional().default('expense'),
			interest_rate: z.number().min(0).max(100).nullable().optional().default(null),
			tenure_months: z.number().int().min(1).max(600).nullable().optional().default(null),
			compounding: z.enum(COMPOUNDING_TYPES).nullable().optional().default(null),
			expected_return: z.number().min(0).max(999_999_999.99).nullable().optional().default(null),
			notes: z.string().max(1000).default(''),
			tags: z.array(z.string()).default([]),
			idempotency_key: z.string().nullable().optional().default(null),
			version: z.number().int().min(1).default(1),
			created_at: z.string(),
			updated_at: z.string(),
			deleted_at: z.string().nullable().optional().default(null)
		})
	),
	audit_log: z.array(z.record(z.string(), z.unknown())).optional().default([])
});

export type ExpenseInput = z.infer<typeof expenseInputSchema>;
export type CategoryInput = z.infer<typeof categoryInputSchema>;
export type SubcategoryInput = z.infer<typeof subcategoryInputSchema>;
export type FamilyMemberInput = z.infer<typeof familyMemberInputSchema>;
export type MonthlyIncomeInput = z.infer<typeof monthlyIncomeSchema>;
export type DayMemoInput = z.infer<typeof dayMemoInputSchema>;
export type BudgetTargetInput = z.infer<typeof budgetTargetInputSchema>;
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

export function getPasswordStrength(password: string): {
	score: number;
	label: 'Weak' | 'Fair' | 'Good' | 'Strong';
	color: string;
} {
	let score = 0;
	if (password.length >= 8) score += 1;
	if (password.length >= 12) score += 1;
	if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
	if (/[0-9]/.test(password)) score += 1;
	if (/[^A-Za-z0-9]/.test(password)) score += 1;

	if (score <= 1) return { score: 1, label: 'Weak', color: '#dc2626' };
	if (score === 2) return { score: 2, label: 'Fair', color: '#d97706' };
	if (score === 3 || score === 4) return { score: 3, label: 'Good', color: '#0284c7' };
	return { score: 4, label: 'Strong', color: '#059669' };
}
