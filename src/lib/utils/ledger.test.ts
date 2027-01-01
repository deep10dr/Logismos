import { describe, expect, it } from 'vitest';
import type { BudgetTarget, Category, DayMemo, Expense } from '$lib/types';
import {
	buildCalendarMonthGrid,
	buildMonthlyRollup,
	computeBudgetOverview,
	groupExpensesByDay,
	groupExpensesByWeek
} from './ledger';
import { daysInMonth, shiftMonthKey } from './format';

function makeExpense(overrides: Partial<Expense>): Expense {
	return {
		id: 'exp-1',
		user_id: 'u-1',
		category_id: 'cat-1',
		category_name: 'Groceries',
		subcategory_id: null,
		subcategory_name: null,
		title: 'Milk & Bread',
		merchant: 'Supermarket',
		amount: 500,
		currency: 'INR',
		expense_date: '2027-01-05',
		payment_method: 'upi',
		status: 'cleared',
		contributor_id: null,
		contributor_name: 'Deepak',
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
		tags: [],
		idempotency_key: null,
		version: 1,
		created_at: '2027-01-05T10:00:00Z',
		updated_at: '2027-01-05T10:00:00Z',
		deleted_at: null,
		...overrides
	};
}

const sampleCategory: Category = {
	id: 'cat-1',
	user_id: 'u-1',
	name: 'Groceries',
	color: '#00b386',
	icon: 'utensils',
	monthly_limit: 5000,
	is_default: true,
	created_at: '2026-12-01T00:00:00Z'
};

describe('Money Manager ledger helpers', () => {
	it('shifts months across year boundaries and counts days accurately', () => {
		expect(shiftMonthKey('2027-01', -1)).toBe('2026-12');
		expect(shiftMonthKey('2026-12', 1)).toBe('2027-01');
		expect(daysInMonth('2024-02')).toBe(29);
		expect(daysInMonth('2027-01')).toBe(31);
	});

	it('groups daily transactions and includes memo-only dates', () => {
		const expenses = [
			makeExpense({ id: '1', expense_date: '2027-01-05', amount: 200 }),
			makeExpense({ id: '2', expense_date: '2027-01-05', amount: 1000, entry_type: 'investment' })
		];
		const memos: DayMemo[] = [
			{
				id: 'm1',
				user_id: 'u-1',
				memo_date: '2027-01-02',
				visibility: 'family',
				note: 'Guest coming for dinner',
				created_at: '2027-01-02T09:00:00Z',
				updated_at: '2027-01-02T09:00:00Z'
			}
		];
		const groups = groupExpensesByDay(expenses, memos);
		expect(groups).toHaveLength(2);
		expect(groups[0].date).toBe('2027-01-05');
		expect(groups[0].expenseTotal).toBe(200);
		expect(groups[0].investmentTotal).toBe(1000);
		expect(groups[1].date).toBe('2027-01-02');
		expect(groups[1].count).toBe(0);
		expect(groups[1].memos).toHaveLength(1);
	});

	it('builds a complete calendar month grid aligned Sun–Sat', () => {
		const cells = buildCalendarMonthGrid('2027-01', [makeExpense({ expense_date: '2027-01-01', amount: 2000 })], []);
		expect(cells.length % 7).toBe(0);
		const jan1 = cells.find((c) => c.date === '2027-01-01');
		expect(jan1?.inCurrentMonth).toBe(true);
		expect(jan1?.expenseTotal).toBe(2000);
		expect(jan1?.count).toBe(1);
	});

	it('splits a month into Sun–Sat clamped weeks', () => {
		const weeks = groupExpensesByWeek('2027-01', [
			makeExpense({ id: '1', expense_date: '2027-01-01', amount: 500 }),
			makeExpense({ id: '2', expense_date: '2027-01-31', amount: 1500 })
		]);
		expect(weeks[0].dateFrom).toBe('2027-01-01');
		expect(weeks[0].total).toBe(500);
		expect(weeks[weeks.length - 1].dateTo).toBe('2027-01-31');
		expect(weeks[weeks.length - 1].total).toBe(1500);
	});

	it('computes monthly rollup and budget pacing accurately', () => {
		const expenses = [
			makeExpense({ id: '1', expense_date: '2027-01-05', amount: 3000 }),
			makeExpense({ id: '2', expense_date: '2027-01-10', amount: 1000 })
		];
		const targets: BudgetTarget[] = [
			{
				id: 'bt-1',
				user_id: 'u-1',
				period: '2027-01',
				visibility: 'family',
				category_id: 'cat-1',
				amount: 3500,
				notes: 'Tight cap',
				created_at: '2027-01-01T00:00:00Z',
				updated_at: '2027-01-01T00:00:00Z'
			}
		];
		const overview = computeBudgetOverview({
			period: '2027-01',
			scope: 'family',
			expenses,
			categories: [sampleCategory],
			budgetTargets: targets,
			fallbackOverallBudget: 10000,
			today: '2027-01-15'
		});
		expect(overview.totalLimit).toBe(10000);
		expect(overview.remaining).toBe(6000);
		expect(overview.remainingDays).toBe(17); // Jan 15..31 inclusive
		expect(overview.safeDailyAllowance).toBeCloseTo(352.94, 2);
		expect(overview.categories[0].source).toBe('override');
		expect(overview.categories[0].status).toBe('over');

		const rollup = buildMonthlyRollup(2027, expenses, [], [], 10000, 'family');
		expect(rollup).toHaveLength(12);
		expect(rollup[0].expenseTotal).toBe(4000);
		expect(rollup[0].net).toBe(6000);
	});
});
