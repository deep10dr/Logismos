import type { Category, Expense, ExpenseFilters, FamilyMember } from '$lib/types';
import { formatMonthLabel, monthKeyFromDate, quarterFromDate } from './format';

export interface MonthlyPoint {
	monthKey: string;
	label: string;
	total: number;
	count: number;
}

export interface CategorySlice {
	name: string;
	color: string;
	total: number;
	count: number;
	percentage: number;
	limit: number | null;
}

export interface PeriodComparison {
	label: string;
	currentLabel: string;
	previousLabel: string;
	currentTotal: number;
	previousTotal: number;
	deltaAmount: number;
	deltaPct: number | null;
}

export interface QuarterComparisonPoint {
	quarter: string;
	currentYear: number;
	previousYear: number;
	deltaPct: number | null;
}

export interface ContributorTotal {
	name: string;
	color: string;
	total: number;
	count: number;
	percentage: number;
}

export function getActiveExpenses(expenses: Expense[]): Expense[] {
	return expenses.filter((e) => !e.deleted_at);
}

export function getDeletedExpenses(expenses: Expense[]): Expense[] {
	return expenses
		.filter((e) => Boolean(e.deleted_at))
		.sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? ''));
}

export function filterExpenses(expenses: Expense[], filters: ExpenseFilters): Expense[] {
	const query = filters.search.trim().toLowerCase();

	const filtered = expenses.filter((item) => {
		if (item.deleted_at) return false;
		if (filters.category !== 'all' && item.category_name !== filters.category) return false;
		if (filters.subcategory && filters.subcategory !== 'all' && (item.subcategory_name ?? '') !== filters.subcategory) return false;
		if (filters.contributor !== 'all' && item.contributor_name !== filters.contributor) return false;
		if (filters.paymentMethod !== 'all' && item.payment_method !== filters.paymentMethod) return false;
		if (filters.status !== 'all' && item.status !== filters.status) return false;
		if (filters.recurring === 'recurring' && !item.is_recurring) return false;
		if (filters.recurring === 'one_time' && item.is_recurring) return false;
		if (filters.dateFrom && item.expense_date < filters.dateFrom) return false;
		if (filters.dateTo && item.expense_date > filters.dateTo) return false;

		if (query) {
			const haystack = [
				item.title,
				item.merchant,
				item.category_name,
				item.subcategory_name ?? '',
				item.contributor_name,
				item.notes,
				item.tags.join(' ')
			]
				.join(' ')
				.toLowerCase();
			if (!haystack.includes(query)) return false;
		}

		return true;
	});

	return filtered.sort((a, b) => {
		switch (filters.sortBy) {
			case 'date_asc':
				return a.expense_date.localeCompare(b.expense_date);
			case 'amount_desc':
				return b.amount - a.amount;
			case 'amount_asc':
				return a.amount - b.amount;
			case 'title_asc':
				return a.title.localeCompare(b.title);
			case 'date_desc':
			default:
				return (
					b.expense_date.localeCompare(a.expense_date) ||
					b.created_at.localeCompare(a.created_at)
				);
		}
	});
}

export function computeMonthlyTrend(expenses: Expense[], months = 6): MonthlyPoint[] {
	const now = new Date();
	const keys: string[] = [];
	for (let i = months - 1; i >= 0; i -= 1) {
		const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
		keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
	}

	const bucket = new Map<string, { total: number; count: number }>();
	for (const key of keys) {
		bucket.set(key, { total: 0, count: 0 });
	}

	for (const exp of expenses) {
		if (exp.deleted_at) continue;
		const key = monthKeyFromDate(exp.expense_date);
		const entry = bucket.get(key);
		if (entry) {
			entry.total = Math.round((entry.total + exp.amount) * 100) / 100;
			entry.count += 1;
		}
	}

	return keys.map((monthKey) => {
		const entry = bucket.get(monthKey) ?? { total: 0, count: 0 };
		return {
			monthKey,
			label: formatMonthLabel(monthKey),
			total: entry.total,
			count: entry.count
		};
	});
}

function calcDelta(current: number, previous: number): { deltaAmount: number; deltaPct: number | null } {
	const deltaAmount = Math.round((current - previous) * 100) / 100;
	const deltaPct = previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null;
	return { deltaAmount, deltaPct };
}

export function computePeriodComparisons(expenses: Expense[], referenceDate = new Date()): {
	month: PeriodComparison;
	quarter: PeriodComparison;
	year: PeriodComparison;
} {
	const active = expenses.filter((e) => !e.deleted_at);
	const curYear = referenceDate.getFullYear();
	const curMonthIdx = referenceDate.getMonth(); // 0-11
	const curMonthKey = `${curYear}-${String(curMonthIdx + 1).padStart(2, '0')}`;
	const prevMonthDate = new Date(curYear, curMonthIdx - 1, 1);
	const prevMonthKey = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;

	const curQ = Math.floor(curMonthIdx / 3) + 1;
	const prevQYear = curQ === 1 ? curYear - 1 : curYear;
	const prevQ = curQ === 1 ? 4 : curQ - 1;
	const prevYear = curYear - 1;

	let curMonthTotal = 0;
	let prevMonthTotal = 0;
	let curQTotal = 0;
	let prevQTotal = 0;
	let curYearTotal = 0;
	let prevYearTotal = 0;

	for (const exp of active) {
		const mk = monthKeyFromDate(exp.expense_date);
		const y = Number(exp.expense_date.slice(0, 4));
		const q = quarterFromDate(exp.expense_date);

		if (mk === curMonthKey) curMonthTotal += exp.amount;
		if (mk === prevMonthKey) prevMonthTotal += exp.amount;
		if (y === curYear && q === curQ) curQTotal += exp.amount;
		if (y === prevQYear && q === prevQ) prevQTotal += exp.amount;
		if (y === curYear) curYearTotal += exp.amount;
		if (y === prevYear) prevYearTotal += exp.amount;
	}

	curMonthTotal = Math.round(curMonthTotal * 100) / 100;
	prevMonthTotal = Math.round(prevMonthTotal * 100) / 100;
	curQTotal = Math.round(curQTotal * 100) / 100;
	prevQTotal = Math.round(prevQTotal * 100) / 100;
	curYearTotal = Math.round(curYearTotal * 100) / 100;
	prevYearTotal = Math.round(prevYearTotal * 100) / 100;

	return {
		month: {
			label: 'Month vs Last Month',
			currentLabel: formatMonthLabel(curMonthKey),
			previousLabel: formatMonthLabel(prevMonthKey),
			currentTotal: curMonthTotal,
			previousTotal: prevMonthTotal,
			...calcDelta(curMonthTotal, prevMonthTotal)
		},
		quarter: {
			label: 'Quarter vs Last Quarter',
			currentLabel: `Q${curQ} ${curYear}`,
			previousLabel: `Q${prevQ} ${prevQYear}`,
			currentTotal: curQTotal,
			previousTotal: prevQTotal,
			...calcDelta(curQTotal, prevQTotal)
		},
		year: {
			label: 'Year vs Last Year',
			currentLabel: `${curYear}`,
			previousLabel: `${prevYear}`,
			currentTotal: curYearTotal,
			previousTotal: prevYearTotal,
			...calcDelta(curYearTotal, prevYearTotal)
		}
	};
}

export function computeQuarterlyComparison(
	expenses: Expense[],
	year = new Date().getFullYear()
): QuarterComparisonPoint[] {
	const current = [0, 0, 0, 0];
	const previous = [0, 0, 0, 0];

	for (const exp of expenses) {
		if (exp.deleted_at) continue;
		const y = Number(exp.expense_date.slice(0, 4));
		const qIdx = quarterFromDate(exp.expense_date) - 1;
		if (qIdx < 0 || qIdx > 3) continue;
		if (y === year) current[qIdx] += exp.amount;
		else if (y === year - 1) previous[qIdx] += exp.amount;
	}

	return [0, 1, 2, 3].map((idx) => {
		const cy = Math.round(current[idx] * 100) / 100;
		const py = Math.round(previous[idx] * 100) / 100;
		const deltaPct = py > 0 ? Math.round(((cy - py) / py) * 1000) / 10 : null;
		return {
			quarter: `Q${idx + 1}`,
			currentYear: cy,
			previousYear: py,
			deltaPct
		};
	});
}

// Groww-inspired harmonious fintech palette (#00D09C mint, #5367FF indigo, #E5A93C amber, #EB5B3C coral)
const FALLBACK_COLORS = ['#00b386', '#5367ff', '#e5a93c', '#04a3b5', '#eb5b3c', '#7c6cf0', '#2bbf9b', '#8892a6'];

export function computeCategoryBreakdown(
	expenses: Expense[],
	categories: Category[],
	monthKey?: string
): CategorySlice[] {
	const colorMap = new Map<string, { color: string; limit: number | null }>();
	for (const cat of categories) {
		colorMap.set(cat.name.toLowerCase(), { color: cat.color, limit: cat.monthly_limit });
	}

	const totals = new Map<string, { total: number; count: number }>();
	let grandTotal = 0;

	for (const exp of expenses) {
		if (exp.deleted_at) continue;
		if (monthKey && monthKeyFromDate(exp.expense_date) !== monthKey) continue;
		const current = totals.get(exp.category_name) ?? { total: 0, count: 0 };
		current.total = Math.round((current.total + exp.amount) * 100) / 100;
		current.count += 1;
		totals.set(exp.category_name, current);
		grandTotal += exp.amount;
	}

	return Array.from(totals.entries())
		.map(([name, stats], index) => {
			const meta = colorMap.get(name.toLowerCase());
			return {
				name,
				color: meta?.color ?? FALLBACK_COLORS[index % FALLBACK_COLORS.length],
				total: stats.total,
				count: stats.count,
				percentage: grandTotal > 0 ? Math.round((stats.total / grandTotal) * 1000) / 10 : 0,
				limit: meta?.limit ?? null
			};
		})
		.sort((a, b) => b.total - a.total);
}

export function computeContributorTotals(
	expenses: Expense[],
	familyMembers: FamilyMember[]
): ContributorTotal[] {
	const colorMap = new Map<string, string>();
	for (const fm of familyMembers) {
		colorMap.set(fm.display_name.toLowerCase(), fm.avatar_color);
	}

	const map = new Map<string, { total: number; count: number }>();
	let grandTotal = 0;

	for (const exp of expenses) {
		if (exp.deleted_at) continue;
		const name = exp.contributor_name?.trim() || 'Self';
		const current = map.get(name) ?? { total: 0, count: 0 };
		current.total = Math.round((current.total + exp.amount) * 100) / 100;
		current.count += 1;
		map.set(name, current);
		grandTotal += exp.amount;
	}

	return Array.from(map.entries())
		.map(([name, stats], idx) => ({
			name,
			color: colorMap.get(name.toLowerCase()) ?? FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
			total: stats.total,
			count: stats.count,
			percentage: grandTotal > 0 ? Math.round((stats.total / grandTotal) * 1000) / 10 : 0
		}))
		.sort((a, b) => b.total - a.total);
}

export function computeTopMerchants(expenses: Expense[], limit = 6): { merchant: string; total: number; count: number }[] {
	const map = new Map<string, { total: number; count: number }>();
	for (const exp of expenses) {
		if (exp.deleted_at) continue;
		const key = exp.merchant.trim() || exp.title;
		const current = map.get(key) ?? { total: 0, count: 0 };
		current.total = Math.round((current.total + exp.amount) * 100) / 100;
		current.count += 1;
		map.set(key, current);
	}
	return Array.from(map.entries())
		.map(([merchant, stats]) => ({ merchant, ...stats }))
		.sort((a, b) => b.total - a.total)
		.slice(0, limit);
}

export function computeWeekdayTotals(expenses: Expense[]): { day: string; total: number; count: number }[] {
	const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
	const totals = labels.map((day) => ({ day, total: 0, count: 0 }));

	for (const exp of expenses) {
		if (exp.deleted_at) continue;
		const d = new Date(`${exp.expense_date}T00:00:00`);
		if (Number.isNaN(d.getTime())) continue;
		const idx = d.getDay();
		totals[idx].total = Math.round((totals[idx].total + exp.amount) * 100) / 100;
		totals[idx].count += 1;
	}

	return totals;
}
