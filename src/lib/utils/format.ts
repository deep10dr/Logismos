import type { CurrencyCode, ExpenseVisibility, PaymentMethod, RecurringFrequency, UserRole } from '$lib/types';

export const CURRENCY_META: Record<CurrencyCode, { symbol: string; label: string }> = {
	USD: { symbol: '$', label: 'US Dollar (USD)' },
	EUR: { symbol: '€', label: 'Euro (EUR)' },
	GBP: { symbol: '£', label: 'British Pound (GBP)' },
	INR: { symbol: '₹', label: 'Indian Rupee (INR)' },
	JPY: { symbol: '¥', label: 'Japanese Yen (JPY)' },
	CAD: { symbol: 'CA$', label: 'Canadian Dollar (CAD)' },
	AUD: { symbol: 'A$', label: 'Australian Dollar (AUD)' },
	SGD: { symbol: 'S$', label: 'Singapore Dollar (SGD)' }
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
	credit_card: 'Credit Card',
	debit_card: 'Debit Card',
	cash: 'Cash / Hand Money',
	upi: 'UPI',
	bank_transfer: 'Bank Transfer',
	wallet: 'Digital Wallet',
	card: 'Card',
	other: 'Other'
};

export const ROLE_META: Record<UserRole, { label: string; short: string; description: string }> = {
	admin: {
		label: 'Admin',
		short: 'Admin',
		description: 'Full access: all expenses, family roles, categories, audit log & backups'
	},
	member: {
		label: 'Home Member',
		short: 'Member',
		description: 'Household access: view, add & edit shared family expenses and charts'
	},
	guest: {
		label: 'Guest',
		short: 'Guest',
		description: 'Read-only access to guest-visible summary expenses and spending graphs'
	}
};

export const VISIBILITY_LABELS: Record<ExpenseVisibility, string> = {
	family: 'Family (Admin & Members)',
	guest_summary: 'Shared (All incl. Guest)',
	admin_only: 'Admin Only (Private)',
	personal: 'Personal (Only Me)'
};

export const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
	weekly: 'Weekly',
	monthly: 'Monthly',
	quarterly: 'Quarterly',
	yearly: 'Yearly'
};

export function formatCurrency(amount: number, currency: CurrencyCode = 'USD'): string {
	try {
		return new Intl.NumberFormat('en-US', {
			style: 'currency',
			currency,
			minimumFractionDigits: currency === 'JPY' ? 0 : 2,
			maximumFractionDigits: currency === 'JPY' ? 0 : 2
		}).format(amount);
	} catch {
		return `${CURRENCY_META[currency]?.symbol ?? '$'}${amount.toFixed(2)}`;
	}
}

export function formatShortCurrency(amount: number, currency: CurrencyCode = 'USD'): string {
	const symbol = CURRENCY_META[currency]?.symbol ?? '$';
	if (Math.abs(amount) >= 1_000_000) return `${symbol}${(amount / 1_000_000).toFixed(1)}M`;
	if (Math.abs(amount) >= 1_000) return `${symbol}${(amount / 1_000).toFixed(1)}k`;
	return `${symbol}${Math.round(amount)}`;
}

export function formatDate(isoDate: string): string {
	if (!isoDate) return '—';
	const normalized = isoDate.length === 10 ? `${isoDate}T00:00:00` : isoDate;
	const parsed = new Date(normalized);
	if (Number.isNaN(parsed.getTime())) return isoDate;
	return new Intl.DateTimeFormat('en-US', {
		month: 'short',
		day: 'numeric',
		year: 'numeric'
	}).format(parsed);
}

export function formatDateTime(isoString: string): string {
	const parsed = new Date(isoString);
	if (Number.isNaN(parsed.getTime())) return isoString;
	return new Intl.DateTimeFormat('en-US', {
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	}).format(parsed);
}

export function todayIsoDate(): string {
	const now = new Date();
	const y = now.getFullYear();
	const m = String(now.getMonth() + 1).padStart(2, '0');
	const d = String(now.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

export function monthKeyFromDate(isoDate: string): string {
	return isoDate.slice(0, 7); // YYYY-MM
}

export function quarterFromDate(isoDate: string): number {
	const month = Number(isoDate.slice(5, 7)) || 1;
	return Math.ceil(month / 3);
}

export function formatMonthLabel(monthKey: string): string {
	const [y, m] = monthKey.split('-').map(Number);
	const date = new Date(y, (m || 1) - 1, 1);
	return new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date);
}

export function formatFullMonthLabel(monthKey: string): string {
	const [y, m] = monthKey.split('-').map(Number);
	const date = new Date(y, (m || 1) - 1, 1);
	return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(date);
}

export function shiftMonthKey(monthKey: string, delta: number): string {
	const [y, m] = monthKey.split('-').map(Number);
	const date = new Date(y, (m || 1) - 1 + delta, 1);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function daysInMonth(monthKey: string): number {
	const [y, m] = monthKey.split('-').map(Number);
	return new Date(y, m || 1, 0).getDate();
}

export function formatShortDayParts(isoDate: string): { dayNum: string; weekday: string; monthYear: string } {
	const normalized = isoDate.length === 10 ? `${isoDate}T00:00:00` : isoDate;
	const parsed = new Date(normalized);
	if (Number.isNaN(parsed.getTime())) return { dayNum: '—', weekday: '', monthYear: isoDate };
	return {
		dayNum: String(parsed.getDate()).padStart(2, '0'),
		weekday: new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(parsed),
		monthYear: new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' }).format(parsed)
	};
}

export function daysSince(isoString: string): number {
	const parsed = new Date(isoString);
	if (Number.isNaN(parsed.getTime())) return 0;
	return Math.max(0, Math.floor((Date.now() - parsed.getTime()) / (1000 * 60 * 60 * 24)));
}

export function getTimeGreeting(date = new Date()): string {
	const hour = date.getHours();
	if (hour >= 5 && hour < 12) return 'Good morning';
	if (hour >= 12 && hour < 17) return 'Good afternoon';
	if (hour >= 17 && hour < 21) return 'Good evening';
	return 'Good night';
}

export function getInitials(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return '?';
	if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
	return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
