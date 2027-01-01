import type { BudgetTarget, Category, DayMemo, Expense, MonthlyIncome, WorkspaceScope } from '$lib/types';
import { daysInMonth, formatMonthLabel, monthKeyFromDate, todayIsoDate } from './format';

export interface DayGroup {
	date: string; // YYYY-MM-DD
	total: number;
	expenseTotal: number;
	investmentTotal: number;
	count: number;
	items: Expense[];
	memos: DayMemo[];
}

export interface CalendarDayCell {
	date: string; // YYYY-MM-DD
	dayNum: number;
	inCurrentMonth: boolean;
	isToday: boolean;
	isWeekend: boolean;
	total: number;
	expenseTotal: number;
	investmentTotal: number;
	count: number;
	hasRecurring: boolean;
	memos: DayMemo[];
}

export interface WeekGroup {
	weekNumber: number;
	label: string;
	dateFrom: string;
	dateTo: string;
	total: number;
	expenseTotal: number;
	investmentTotal: number;
	count: number;
	items: Expense[];
}

export interface MonthRollupRow {
	monthKey: string;
	label: string;
	expenseTotal: number;
	investmentTotal: number;
	totalOutflow: number;
	incomeOrBudget: number | null;
	net: number | null;
	count: number;
}

export interface CategoryBudgetProgress {
	categoryId: string;
	categoryName: string;
	color: string;
	icon: string;
	spent: number;
	limit: number | null;
	source: 'override' | 'default' | 'none';
	pct: number;
	remaining: number | null;
	status: 'on_track' | 'caution' | 'over' | 'unset';
	count: number;
	notes: string;
}

export interface BudgetOverview {
	period: string;
	totalLimit: number;
	limitSource: 'override' | 'default' | 'none';
	totalSpent: number;
	expenseOnlySpent: number;
	investmentSpent: number;
	remaining: number;
	pctUsed: number;
	elapsedFraction: number; // 0..1 based on today within month
	elapsedDays: number;
	totalDays: number;
	remainingDays: number;
	safeDailyAllowance: number;
	avgDailySpend: number;
	pacingStatus: 'on_track' | 'caution' | 'over' | 'unset';
	categories: CategoryBudgetProgress[];
}

function round2(n: number): number {
	return Math.round(n * 100) / 100;
}

export function groupExpensesByDay(expenses: Expense[], memos: DayMemo[] = []): DayGroup[] {
	const memoMap = new Map<string, DayMemo[]>();
	for (const m of memos) {
		const list = memoMap.get(m.memo_date) ?? [];
		list.push(m);
		memoMap.set(m.memo_date, list);
	}

	const map = new Map<string, DayGroup>();
	for (const exp of expenses) {
		if (exp.deleted_at) continue;
		const existing = map.get(exp.expense_date) ?? {
			date: exp.expense_date,
			total: 0,
			expenseTotal: 0,
			investmentTotal: 0,
			count: 0,
			items: [],
			memos: memoMap.get(exp.expense_date) ?? []
		};
		existing.items.push(exp);
		existing.count += 1;
		existing.total = round2(existing.total + exp.amount);
		if (exp.entry_type === 'investment') {
			existing.investmentTotal = round2(existing.investmentTotal + exp.amount);
		} else {
			existing.expenseTotal = round2(existing.expenseTotal + exp.amount);
		}
		map.set(exp.expense_date, existing);
	}

	// Include days that have a memo even if there are no transactions
	for (const [date, dayMemos] of memoMap.entries()) {
		if (!map.has(date)) {
			map.set(date, {
				date,
				total: 0,
				expenseTotal: 0,
				investmentTotal: 0,
				count: 0,
				items: [],
				memos: dayMemos
			});
		}
	}

	return Array.from(map.values())
		.map((g) => ({
			...g,
			items: g.items.sort((a, b) => b.created_at.localeCompare(a.created_at))
		}))
		.sort((a, b) => b.date.localeCompare(a.date));
}

export function buildCalendarMonthGrid(
	monthKey: string,
	expenses: Expense[],
	memos: DayMemo[]
): CalendarDayCell[] {
	const [y, m] = monthKey.split('-').map(Number);
	const firstDay = new Date(y, (m || 1) - 1, 1);
	const startOffset = firstDay.getDay(); // 0 = Sun .. 6 = Sat
	const numDays = daysInMonth(monthKey);
	const totalCells = Math.ceil((startOffset + numDays) / 7) * 7;
	const today = todayIsoDate();

	const expByDate = new Map<
		string,
		{ total: number; expenseTotal: number; investmentTotal: number; count: number; hasRecurring: boolean }
	>();
	for (const exp of expenses) {
		if (exp.deleted_at) continue;
		const bucket = expByDate.get(exp.expense_date) ?? {
			total: 0,
			expenseTotal: 0,
			investmentTotal: 0,
			count: 0,
			hasRecurring: false
		};
		bucket.total = round2(bucket.total + exp.amount);
		if (exp.entry_type === 'investment') {
			bucket.investmentTotal = round2(bucket.investmentTotal + exp.amount);
		} else {
			bucket.expenseTotal = round2(bucket.expenseTotal + exp.amount);
		}
		bucket.count += 1;
		if (exp.is_recurring) bucket.hasRecurring = true;
		expByDate.set(exp.expense_date, bucket);
	}

	const memoByDate = new Map<string, DayMemo[]>();
	for (const memo of memos) {
		const list = memoByDate.get(memo.memo_date) ?? [];
		list.push(memo);
		memoByDate.set(memo.memo_date, list);
	}

	const cells: CalendarDayCell[] = [];
	for (let i = 0; i < totalCells; i += 1) {
		const cellDate = new Date(y, (m || 1) - 1, 1 - startOffset + i);
		const iso = `${cellDate.getFullYear()}-${String(cellDate.getMonth() + 1).padStart(2, '0')}-${String(cellDate.getDate()).padStart(2, '0')}`;
		const stats = expByDate.get(iso);
		const dayOfWeek = cellDate.getDay();
		cells.push({
			date: iso,
			dayNum: cellDate.getDate(),
			inCurrentMonth: cellDate.getMonth() === (m || 1) - 1 && cellDate.getFullYear() === y,
			isToday: iso === today,
			isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
			total: stats?.total ?? 0,
			expenseTotal: stats?.expenseTotal ?? 0,
			investmentTotal: stats?.investmentTotal ?? 0,
			count: stats?.count ?? 0,
			hasRecurring: stats?.hasRecurring ?? false,
			memos: memoByDate.get(iso) ?? []
		});
	}

	return cells;
}

export function groupExpensesByWeek(monthKey: string, expenses: Expense[]): WeekGroup[] {
	const [y, m] = monthKey.split('-').map(Number);
	const numDays = daysInMonth(monthKey);
	const monthItems = expenses.filter((e) => !e.deleted_at && monthKeyFromDate(e.expense_date) === monthKey);

	// Calendar weeks inside the month (Sun–Sat windows clamped to 1..numDays)
	const weeks: WeekGroup[] = [];
	let startDay = 1;
	let weekNumber = 1;

	while (startDay <= numDays) {
		const startDate = new Date(y, (m || 1) - 1, startDay);
		const daysUntilSaturday = 6 - startDate.getDay();
		const endDay = Math.min(numDays, startDay + daysUntilSaturday);
		const dateFrom = `${monthKey}-${String(startDay).padStart(2, '0')}`;
		const dateTo = `${monthKey}-${String(endDay).padStart(2, '0')}`;
		const items = monthItems
			.filter((e) => e.expense_date >= dateFrom && e.expense_date <= dateTo)
			.sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at));

		let total = 0;
		let expenseTotal = 0;
		let investmentTotal = 0;
		for (const item of items) {
			total = round2(total + item.amount);
			if (item.entry_type === 'investment') investmentTotal = round2(investmentTotal + item.amount);
			else expenseTotal = round2(expenseTotal + item.amount);
		}

		weeks.push({
			weekNumber,
			label: `Week ${weekNumber}`,
			dateFrom,
			dateTo,
			total,
			expenseTotal,
			investmentTotal,
			count: items.length,
			items
		});

		startDay = endDay + 1;
		weekNumber += 1;
	}

	return weeks;
}

export function buildMonthlyRollup(
	year: number,
	expenses: Expense[],
	monthlyIncomes: MonthlyIncome[],
	budgetTargets: BudgetTarget[],
	fallbackFamilyBudget: number,
	scope: WorkspaceScope
): MonthRollupRow[] {
	const incomeMap = new Map<string, number>();
	for (const inc of monthlyIncomes) {
		incomeMap.set(inc.period, round2(inc.salary_amount + inc.other_income));
	}

	const overallBudgetMap = new Map<string, number>();
	for (const t of budgetTargets) {
		if (t.category_id === null && t.visibility === scope) {
			overallBudgetMap.set(t.period, t.amount);
		}
	}

	const rows: MonthRollupRow[] = [];
	for (let monthIdx = 1; monthIdx <= 12; monthIdx += 1) {
		const monthKey = `${year}-${String(monthIdx).padStart(2, '0')}`;
		let expenseTotal = 0;
		let investmentTotal = 0;
		let count = 0;
		for (const exp of expenses) {
			if (exp.deleted_at) continue;
			if (monthKeyFromDate(exp.expense_date) !== monthKey) continue;
			count += 1;
			if (exp.entry_type === 'investment') investmentTotal = round2(investmentTotal + exp.amount);
			else expenseTotal = round2(expenseTotal + exp.amount);
		}
		const totalOutflow = round2(expenseTotal + investmentTotal);

		let incomeOrBudget: number | null = null;
		if (scope === 'personal') {
			incomeOrBudget = incomeMap.get(monthKey) ?? (overallBudgetMap.get(monthKey) ?? null);
		} else {
			incomeOrBudget = overallBudgetMap.get(monthKey) ?? (fallbackFamilyBudget > 0 ? fallbackFamilyBudget : null);
		}

		rows.push({
			monthKey,
			label: formatMonthLabel(monthKey),
			expenseTotal,
			investmentTotal,
			totalOutflow,
			incomeOrBudget,
			net: incomeOrBudget !== null ? round2(incomeOrBudget - totalOutflow) : null,
			count
		});
	}

	return rows;
}

export function computeBudgetOverview(params: {
	period: string;
	scope: WorkspaceScope;
	expenses: Expense[];
	categories: Category[];
	budgetTargets: BudgetTarget[];
	fallbackOverallBudget: number;
	today?: string;
}): BudgetOverview {
	const { period, scope, expenses, categories, budgetTargets, fallbackOverallBudget } = params;
	const today = params.today ?? todayIsoDate();
	const currentMonth = today.slice(0, 7);
	const totalDays = daysInMonth(period);

	let elapsedDays: number;
	let remainingDays: number;
	if (period < currentMonth) {
		elapsedDays = totalDays;
		remainingDays = 0;
	} else if (period > currentMonth) {
		elapsedDays = 0;
		remainingDays = totalDays;
	} else {
		const dayOfMonth = Number(today.slice(8, 10)) || 1;
		elapsedDays = Math.min(totalDays, Math.max(1, dayOfMonth));
		remainingDays = Math.max(1, totalDays - dayOfMonth + 1);
	}
	const elapsedFraction = totalDays > 0 ? elapsedDays / totalDays : 0;

	const periodTargets = budgetTargets.filter((t) => t.period === period && t.visibility === scope);
	const overallTarget = periodTargets.find((t) => t.category_id === null);
	const catTargetMap = new Map<string, BudgetTarget>();
	for (const t of periodTargets) {
		if (t.category_id) catTargetMap.set(t.category_id, t);
	}

	const monthExpenses = expenses.filter((e) => !e.deleted_at && monthKeyFromDate(e.expense_date) === period);
	let totalSpent = 0;
	let expenseOnlySpent = 0;
	let investmentSpent = 0;
	const spentByCat = new Map<string, { spent: number; count: number }>();

	for (const exp of monthExpenses) {
		totalSpent = round2(totalSpent + exp.amount);
		if (exp.entry_type === 'investment') investmentSpent = round2(investmentSpent + exp.amount);
		else expenseOnlySpent = round2(expenseOnlySpent + exp.amount);

		const key = exp.category_name.trim().toLowerCase();
		const cur = spentByCat.get(key) ?? { spent: 0, count: 0 };
		cur.spent = round2(cur.spent + exp.amount);
		cur.count += 1;
		spentByCat.set(key, cur);
	}

	const catProgress: CategoryBudgetProgress[] = categories
		.map((cat) => {
			const override = catTargetMap.get(cat.id);
			const defaultLimit = scope === 'family' ? cat.monthly_limit : null;
			const limit = override ? override.amount : defaultLimit;
			const source: 'override' | 'default' | 'none' = override
				? 'override'
				: defaultLimit !== null
					? 'default'
					: 'none';
			const spend = spentByCat.get(cat.name.trim().toLowerCase()) ?? { spent: 0, count: 0 };
			const pct = limit && limit > 0 ? round2((spend.spent / limit) * 100) : 0;
			const remaining = limit !== null ? round2(limit - spend.spent) : null;

			let status: CategoryBudgetProgress['status'] = 'unset';
			if (limit !== null && limit > 0) {
				if (spend.spent > limit) status = 'over';
				else if (period === currentMonth && pct > elapsedFraction * 100 + 8) status = 'caution';
				else if (pct >= 85) status = 'caution';
				else status = 'on_track';
			}

			return {
				categoryId: cat.id,
				categoryName: cat.name,
				color: cat.color,
				icon: cat.icon,
				spent: spend.spent,
				limit,
				source,
				pct,
				remaining,
				status,
				count: spend.count,
				notes: override?.notes ?? ''
			};
		})
		.sort((a, b) => {
			// Over-budget first, then highest spent, then budgeted items
			const rank = (s: CategoryBudgetProgress['status']) =>
				s === 'over' ? 0 : s === 'caution' ? 1 : s === 'on_track' ? 2 : 3;
			return rank(a.status) - rank(b.status) || b.spent - a.spent || (b.limit ?? 0) - (a.limit ?? 0);
		});

	const categoryLimitsSum = round2(
		catProgress.reduce((sum, row) => sum + (row.limit ?? 0), 0)
	);

	let totalLimit = 0;
	let limitSource: 'override' | 'default' | 'none' = 'none';
	if (overallTarget) {
		totalLimit = overallTarget.amount;
		limitSource = 'override';
	} else if (scope === 'family' && fallbackOverallBudget > 0) {
		totalLimit = fallbackOverallBudget;
		limitSource = 'default';
	} else if (categoryLimitsSum > 0) {
		totalLimit = categoryLimitsSum;
		limitSource = 'default';
	}

	const remaining = round2(totalLimit - totalSpent);
	const pctUsed = totalLimit > 0 ? round2((totalSpent / totalLimit) * 100) : 0;
	const safeDailyAllowance = remaining > 0 && remainingDays > 0 ? round2(remaining / remainingDays) : 0;
	const avgDailySpend = elapsedDays > 0 ? round2(totalSpent / elapsedDays) : 0;

	let pacingStatus: BudgetOverview['pacingStatus'] = 'unset';
	if (totalLimit > 0) {
		if (totalSpent > totalLimit) pacingStatus = 'over';
		else if (period === currentMonth && pctUsed > elapsedFraction * 100 + 8) pacingStatus = 'caution';
		else if (pctUsed >= 90) pacingStatus = 'caution';
		else pacingStatus = 'on_track';
	}

	return {
		period,
		totalLimit,
		limitSource,
		totalSpent,
		expenseOnlySpent,
		investmentSpent,
		remaining,
		pctUsed,
		elapsedFraction,
		elapsedDays,
		totalDays,
		remainingDays,
		safeDailyAllowance,
		avgDailySpend,
		pacingStatus,
		categories: catProgress
	};
}
