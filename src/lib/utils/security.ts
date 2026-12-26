import type { Expense } from '$lib/types';

/**
 * Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
 * before wrapping a CSV cell in quotes.
 */
export function sanitizeCsvCell(value: unknown): string {
	const raw = value === null || value === undefined ? '' : String(value);
	const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
	return `"${safe.replaceAll('"', '""')}"`;
}

export function expensesToSafeCsv(expenses: Expense[]): string {
	const headers = [
		'id',
		'expense_date',
		'title',
		'merchant',
		'category_name',
		'subcategory_name',
		'contributor_name',
		'amount',
		'currency',
		'payment_method',
		'is_recurring',
		'recurring_frequency',
		'last_paid_period',
		'paid_by_name',
		'visibility',
		'entry_type',
		'interest_rate',
		'tenure_months',
		'compounding',
		'expected_return',
		'status',
		'tags',
		'notes',
		'version',
		'deleted_at'
	];

	const lines = expenses.map((item) =>
		[
			item.id,
			item.expense_date,
			item.title,
			item.merchant,
			item.category_name,
			item.subcategory_name ?? '',
			item.contributor_name,
			item.amount.toFixed(2),
			item.currency,
			item.payment_method,
			item.is_recurring ? 'yes' : 'no',
			item.recurring_frequency ?? '',
			item.last_paid_period ?? '',
			item.paid_by_name ?? '',
			item.visibility,
			item.entry_type,
			item.interest_rate ?? '',
			item.tenure_months ?? '',
			item.compounding ?? '',
			item.expected_return ?? '',
			item.status,
			item.tags.join('; '),
			item.notes,
			item.version,
			item.deleted_at ?? ''
		]
			.map(sanitizeCsvCell)
			.join(',')
	);

	return [headers.join(','), ...lines].join('\n');
}

/**
 * Compute SHA-256 hex digest using Web Crypto API (works in browser & Node 20+).
 */
export async function sha256Hex(payload: string): Promise<string> {
	const data = new TextEncoder().encode(payload);
	const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
	return Array.from(new Uint8Array(hashBuffer))
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join('');
}

/**
 * Safe redirect validator to prevent open redirect attacks on login flows.
 */
export function getSafeRedirectPath(raw: string | null | undefined, fallback = '/dashboard'): string {
	if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) {
		return fallback;
	}
	try {
		const url = new URL(raw, 'http://localhost');
		if (url.origin !== 'http://localhost') return fallback;
		return `${url.pathname}${url.search}${url.hash}`;
	} catch {
		return fallback;
	}
}

export function generateUuid(): string {
	if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
		return globalThis.crypto.randomUUID();
	}
	return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
		const r = (Math.random() * 16) | 0;
		const v = c === 'x' ? r : (r & 0x3) | 0x8;
		return v.toString(16);
	});
}

/**
 * Compute a deterministic canonical payload string for backup checksum verification.
 */
export function canonicalizeBackupPayload(input: {
	schema_version: number;
	exported_at: string;
	profile: unknown;
	family_members?: unknown[];
	categories: unknown[];
	expenses: unknown[];
	audit_log: unknown[];
}): string {
	return JSON.stringify({
		schema_version: input.schema_version,
		exported_at: input.exported_at,
		profile: input.profile,
		family_members: input.family_members ?? [],
		categories: input.categories,
		expenses: input.expenses,
		audit_log: input.audit_log
	});
}
