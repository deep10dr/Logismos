import { describe, expect, it } from 'vitest';
import {
	canonicalizeBackupPayload,
	expensesToSafeCsv,
	getSafeRedirectPath,
	sanitizeCsvCell,
	sha256Hex
} from './security';
import {
	computeCategoryBreakdown,
	computeContributorTotals,
	computePeriodComparisons,
	computeQuarterlyComparison,
	filterExpenses
} from './analytics';
import { withRetry } from './resilience';
import { calculateInvestmentReturn } from './returns';
import { expenseInputSchema, familyMemberInputSchema, monthlyIncomeSchema, signupSchema } from '$lib/validation';
import type { Category, Expense, FamilyMember } from '$lib/types';

function makeExpense(overrides: Partial<Expense> = {}): Expense {
	return {
		id: 'exp-test-1',
		user_id: 'user-1',
		category_id: 'cat-1',
		category_name: 'Groceries & Food',
		subcategory_id: null,
		subcategory_name: null,
		title: 'Vegetables',
		merchant: 'FreshMart',
		amount: 100,
		currency: 'INR',
		expense_date: '2026-12-10',
		payment_method: 'cash',
		status: 'cleared',
		contributor_id: 'fm-1',
		contributor_name: 'Priya',
		is_recurring: false,
		recurring_frequency: null,
		due_day: null,
		last_paid_period: null,
		paid_by_name: null,
		paid_at: null,
		visibility: 'family',
		entry_type: 'expense',
		interest_rate: null,
		tenure_months: null,
		compounding: null,
		expected_return: null,
		notes: '',
		tags: ['groceries'],
		idempotency_key: null,
		version: 1,
		created_at: '2026-12-10T10:00:00.000Z',
		updated_at: '2026-12-10T10:00:00.000Z',
		deleted_at: null,
		...overrides
	};
}

describe('Security helpers', () => {
	it('neutralizes spreadsheet formula injection in CSV cells', () => {
		expect(sanitizeCsvCell('=CMD|"/C calc"!A0')).toBe(`"'=CMD|""/C calc""!A0"`);
		expect(sanitizeCsvCell('+1+1')).toBe(`"'+1+1"`);
		expect(sanitizeCsvCell('-20')).toBe(`"'-20"`);
		expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe(`"'@SUM(A1:A2)"`);
		expect(sanitizeCsvCell('Safe text')).toBe(`"Safe text"`);
	});

	it('exports contributor & recurring fields safely in CSV', () => {
		const csv = expensesToSafeCsv([
			makeExpense({ contributor_name: 'Priya', is_recurring: true, recurring_frequency: 'monthly', notes: '=HYPERLINK("https://evil.example")' })
		]);
		const lines = csv.split('\n');
		expect(lines[0]).toContain('contributor_name');
		expect(lines[0]).toContain('is_recurring');
		expect(lines[1]).toContain('"Priya"');
		expect(lines[1]).toContain(`"'=HYPERLINK(""https://evil.example"")"`);
	});

	it('prevents open redirects in login next paths', () => {
		expect(getSafeRedirectPath('/expenses?sort=amount')).toBe('/expenses?sort=amount');
		expect(getSafeRedirectPath('//evil.com')).toBe('/dashboard');
		expect(getSafeRedirectPath('/\\evil.com')).toBe('/dashboard');
		expect(getSafeRedirectPath('https://evil.com/phish')).toBe('/dashboard');
		expect(getSafeRedirectPath(null)).toBe('/dashboard');
	});

	it('computes deterministic SHA-256 hashes for backup integrity', async () => {
		const canonical = canonicalizeBackupPayload({
			schema_version: 2,
			exported_at: '2026-12-26T00:00:00.000Z',
			profile: null,
			family_members: [],
			categories: [],
			expenses: [makeExpense()],
			audit_log: []
		});
		const h1 = await sha256Hex(canonical);
		const h2 = await sha256Hex(canonical);
		expect(h1).toBe(h2);
		expect(h1).toMatch(/^[a-f0-9]{64}$/);
	});
});

describe('Validation & Redundancy', () => {
	it('validates expense amounts, contributor, recurring & payment methods', () => {
		const ok = expenseInputSchema.safeParse({
			title: 'Home Rent',
			amount: '18500.456',
			expense_date: '2026-12-20',
			category_name: 'Home Rent & EMI',
			payment_method: 'credit_card',
			contributor_name: 'Alex',
			is_recurring: true,
			recurring_frequency: 'monthly',
			due_day: 5
		});
		expect(ok.success).toBe(true);
		if (ok.success) {
			expect(ok.data.amount).toBe(18500.46);
			expect(ok.data.contributor_name).toBe('Alex');
			expect(ok.data.is_recurring).toBe(true);
		}

		const bad = expenseInputSchema.safeParse({
			title: 'Negative',
			amount: -10,
			expense_date: '2026-12-20',
			category_name: 'Food'
		});
		expect(bad.success).toBe(false);
	});

	it('validates family member roles', () => {
		expect(
			familyMemberInputSchema.safeParse({
				display_name: 'Rohan',
				relation: 'Brother',
				email: '',
				role: 'member',
				avatar_color: '#0f766e'
			}).success
		).toBe(true);
		expect(
			familyMemberInputSchema.safeParse({
				display_name: 'X',
				relation: 'Friend',
				email: 'bad-email',
				role: 'superuser',
				avatar_color: '#0f766e'
			}).success
		).toBe(false);
	});

	it('enforces strong signup passwords', () => {
		const weak = signupSchema.safeParse({
			display_name: 'Test User',
			email: 'test@example.com',
			password: 'password',
			confirm_password: 'password'
		});
		expect(weak.success).toBe(false);
	});

	it('retries transient errors with exponential backoff', async () => {
		let attempts = 0;
		const result = await withRetry(
			async () => {
				attempts += 1;
				if (attempts < 3) {
					const err = new Error('temporary 503') as Error & { status: number };
					err.status = 503;
					throw err;
				}
				return 'ok';
			},
			{ retries: 3, baseDelayMs: 5, maxDelayMs: 10 }
		);
		expect(result).toBe('ok');
		expect(attempts).toBe(3);
	});
});

describe('Analytics, Contributors & Quarter Comparisons', () => {
	it('excludes soft-deleted expenses and filters by contributor and recurring', () => {
		const categories: Category[] = [
			{ id: 'cat-1', user_id: 'u', name: 'Groceries & Food', color: '#0f766e', icon: 'utensils', monthly_limit: 500, is_default: true, created_at: '' }
		];
		const list = [
			makeExpense({ id: 'a', amount: 100, contributor_name: 'Priya', is_recurring: false }),
			makeExpense({ id: 'b', amount: 500, deleted_at: '2026-12-11T00:00:00.000Z' }),
			makeExpense({ id: 'c', amount: 15000, contributor_name: 'Alex', is_recurring: true, recurring_frequency: 'monthly' })
		];
		const active = filterExpenses(list, {
			search: '',
			category: 'all',
			contributor: 'Priya',
			paymentMethod: 'all',
			status: 'all',
			recurring: 'one_time',
			dateFrom: '',
			dateTo: '',
			sortBy: 'date_desc'
		});
		expect(active.map((e) => e.id)).toEqual(['a']);

		const slices = computeCategoryBreakdown(list, categories);
		expect(slices[0].total).toBe(15100);
	});

	it('computes month, quarter, and year comparisons accurately', () => {
		const ref = new Date('2026-11-15T12:00:00Z');
		const list = [
			makeExpense({ id: 'm-cur', expense_date: '2026-11-05', amount: 1200 }),
			makeExpense({ id: 'm-prev', expense_date: '2026-10-05', amount: 1000 }),
			makeExpense({ id: 'q-prev', expense_date: '2026-08-10', amount: 2000 }),
			makeExpense({ id: 'y-prev', expense_date: '2025-11-05', amount: 3000 })
		];

		const comp = computePeriodComparisons(list, ref);
		expect(comp.month.currentTotal).toBe(1200);
		expect(comp.month.previousTotal).toBe(1000);
		expect(comp.month.deltaPct).toBe(20);
		expect(comp.quarter.currentTotal).toBe(2200);
		expect(comp.quarter.previousTotal).toBe(2000);
		expect(comp.year.currentTotal).toBe(4200);
		expect(comp.year.previousTotal).toBe(3000);
		expect(comp.year.deltaPct).toBe(40);

		const quarters = computeQuarterlyComparison(list, 2026);
		expect(quarters[3].currentYear).toBe(2200);
		expect(quarters[3].previousYear).toBe(3000);
	});

	it('aggregates contributor totals per family member', () => {
		const members: FamilyMember[] = [
			{ id: 'fm-1', owner_user_id: 'u', display_name: 'Priya', relation: 'Spouse', email: '', role: 'member', avatar_color: '#2563eb', created_at: '' },
			{ id: 'fm-2', owner_user_id: 'u', display_name: 'Alex', relation: 'Head', email: '', role: 'admin', avatar_color: '#0f766e', created_at: '' }
		];
		const totals = computeContributorTotals(
			[
				makeExpense({ id: '1', contributor_name: 'Priya', amount: 300 }),
				makeExpense({ id: '2', contributor_name: 'Alex', amount: 700 })
			],
			members
		);
		expect(totals[0].name).toBe('Alex');
		expect(totals[0].percentage).toBe(70);
		expect(totals[1].name).toBe('Priya');
		expect(totals[1].percentage).toBe(30);
	});
});

describe('Investment Returns & Personal Salary Validation', () => {
	it('calculates FD quarterly compound interest and maturity turnover', () => {
		const res = calculateInvestmentReturn({
			amount: 15000,
			compounding: 'quarterly',
			interestRate: 8,
			tenureMonths: 12
		});
		expect(res.configured).toBe(true);
		expect(res.totalContributed).toBe(15000);
		expect(res.maturityTurnover).toBeCloseTo(16236.48, 2);
		expect(res.interestOrGain).toBeCloseTo(1236.48, 2);
	});

	it('calculates Chit Fund total pool turnover and manual payout override', () => {
		const res = calculateInvestmentReturn({
			amount: 15000,
			compounding: 'chit_dividend',
			tenureMonths: 20,
			expectedReturn: 325000
		});
		expect(res.configured).toBe(true);
		expect(res.isChit).toBe(true);
		expect(res.totalContributed).toBe(300000);
		expect(res.maturityTurnover).toBe(325000);
		expect(res.interestOrGain).toBe(25000);
	});

	it('returns unconfigured state when no rate, tenure, or override is provided', () => {
		const res = calculateInvestmentReturn({ amount: 15000, compounding: 'quarterly' });
		expect(res.configured).toBe(false);
		expect(res.maturityTurnover).toBe(15000);
	});

	it('validates monthly income input', () => {
		expect(
			monthlyIncomeSchema.safeParse({ period: '2026-12', salary_amount: '75000', other_income: '5000', currency: 'INR' }).success
		).toBe(true);
		expect(
			monthlyIncomeSchema.safeParse({ period: '2026-13', salary_amount: 1000, currency: 'INR' }).success
		).toBe(false);
	});

	it('filters expenses by subcategory and searches subcategory names', () => {
		const list = [
			makeExpense({ id: 's1', category_name: 'Utilities', subcategory_name: 'Electricity', title: 'Monthly Bill' }),
			makeExpense({ id: 's2', category_name: 'Utilities', subcategory_name: 'Water', title: 'Tanker' })
		];
		const filtered = filterExpenses(list, {
			search: 'electricity',
			category: 'Utilities',
			subcategory: 'Electricity',
			contributor: 'all',
			paymentMethod: 'all',
			status: 'all',
			recurring: 'all',
			dateFrom: '',
			dateTo: '',
			sortBy: 'date_desc'
		});
		expect(filtered.map((e) => e.id)).toEqual(['s1']);
	});
});
