import type { AuditLogEntry, Category, Expense, FamilyMember, UserProfile, UserRole } from '$lib/types';

function daysAgo(days: number): string {
	const d = new Date();
	d.setDate(d.getDate() - days);
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

function dateInYearMonth(year: number, month: number, day: number): string {
	const m = String(month).padStart(2, '0');
	const d = String(Math.min(day, 28)).padStart(2, '0');
	return `${year}-${m}-${d}`;
}

function isoDaysAgo(days: number): string {
	const d = new Date();
	d.setDate(d.getDate() - days);
	return d.toISOString();
}

export const DEMO_USER_ID = '00000000-0000-4000-8000-000000000001';

export function createSeedProfile(
	email = 'alex.rivera@logismos.app',
	name = 'Alex Rivera',
	role: UserRole = 'admin'
): UserProfile {
	const now = new Date().toISOString();
	return {
		id: DEMO_USER_ID,
		email,
		display_name: name,
		role,
		currency: 'INR',
		monthly_budget: 75000,
		retention_days: 30,
		theme: 'dark',
		created_at: isoDaysAgo(400),
		updated_at: now
	};
}

export function createSeedFamilyMembers(ownerId = DEMO_USER_ID): FamilyMember[] {
	const base = isoDaysAgo(400);
	return [
		{ id: 'fm-alex', owner_user_id: ownerId, display_name: 'Alex Rivera', relation: 'Head / Self', email: 'alex.rivera@logismos.app', role: 'admin', avatar_color: '#00b386', created_at: base },
		{ id: 'fm-priya', owner_user_id: ownerId, display_name: 'Priya Rivera', relation: 'Spouse', email: 'priya.rivera@logismos.app', role: 'member', avatar_color: '#5367ff', created_at: base },
		{ id: 'fm-rohan', owner_user_id: ownerId, display_name: 'Rohan Rivera', relation: 'Brother', email: 'rohan.rivera@logismos.app', role: 'member', avatar_color: '#e5a93c', created_at: base },
		{ id: 'fm-meera', owner_user_id: ownerId, display_name: 'Meera (Guest)', relation: 'Parent / Guest', email: 'meera.guest@logismos.app', role: 'guest', avatar_color: '#7c6cf0', created_at: base }
	];
}

export function createSeedCategories(userId = DEMO_USER_ID): Category[] {
	const baseTime = isoDaysAgo(400);
	return [
		{ id: 'cat-rent', user_id: userId, name: 'Home Rent & EMI', color: '#5367ff', icon: 'home', monthly_limit: 32000, is_default: true, created_at: baseTime },
		{ id: 'cat-school', user_id: userId, name: 'School & Education', color: '#7c6cf0', icon: 'graduation-cap', monthly_limit: 12000, is_default: true, created_at: baseTime },
		{ id: 'cat-food', user_id: userId, name: 'Groceries & Food', color: '#00b386', icon: 'utensils', monthly_limit: 14000, is_default: true, created_at: baseTime },
		{ id: 'cat-utilities', user_id: userId, name: 'Electricity & Bills', color: '#04a3b5', icon: 'zap', monthly_limit: 6500, is_default: true, created_at: baseTime },
		{ id: 'cat-transport', user_id: userId, name: 'Fuel & Transport', color: '#e5a93c', icon: 'car', monthly_limit: 5500, is_default: true, created_at: baseTime },
		{ id: 'cat-health', user_id: userId, name: 'Health & Medical', color: '#2bbf9b', icon: 'heart-pulse', monthly_limit: 4000, is_default: true, created_at: baseTime },
		{ id: 'cat-shopping', user_id: userId, name: 'Household Shopping', color: '#eb5b3c', icon: 'shopping-bag', monthly_limit: 6000, is_default: true, created_at: baseTime },
		{ id: 'cat-fun', user_id: userId, name: 'Family Outings', color: '#8892a6', icon: 'ticket', monthly_limit: 4000, is_default: true, created_at: baseTime }
	];
}

export function createSeedExpenses(userId = DEMO_USER_ID): Expense[] {
	const curYear = new Date().getFullYear();
	const prevYear = curYear - 1;
	const curPeriod = `${curYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
	const now = new Date().toISOString();

	const rawItems: Array<
		Omit<Expense, 'last_paid_period' | 'paid_by_name' | 'paid_at' | 'entry_type' | 'interest_rate' | 'tenure_months' | 'compounding' | 'expected_return' | 'subcategory_id' | 'subcategory_name'> & {
			last_paid_period?: string | null;
			paid_by_name?: string | null;
			paid_at?: string | null;
			entry_type?: Expense['entry_type'];
			interest_rate?: number | null;
			tenure_months?: number | null;
			compounding?: Expense['compounding'];
			expected_return?: number | null;
			subcategory_id?: string | null;
			subcategory_name?: string | null;
		}
	> = [
		// Current Month (rich household mix: recurring, contributors, credit/debit/cash/UPI, visibility roles)
		{ id: 'exp-01', user_id: userId, category_id: 'cat-rent', category_name: 'Home Rent & EMI', title: 'Monthly Home Rent', merchant: 'Greenwood Residency', amount: 18500, currency: 'INR', expense_date: daysAgo(1), payment_method: 'bank_transfer', status: 'cleared', contributor_id: 'fm-alex', contributor_name: 'Alex Rivera', is_recurring: true, recurring_frequency: 'monthly', due_day: 5, last_paid_period: curPeriod, paid_by_name: 'Alex Rivera', paid_at: isoDaysAgo(1), visibility: 'guest_summary', notes: 'Regular monthly rent', tags: ['fixed', 'home'], idempotency_key: null, version: 1, created_at: isoDaysAgo(1), updated_at: isoDaysAgo(1), deleted_at: null },
		{ id: 'exp-02', user_id: userId, category_id: 'cat-rent', category_name: 'Home Rent & EMI', title: 'Home Appliance EMI', merchant: 'HDFC Bank EMI', amount: 9800, currency: 'INR', expense_date: daysAgo(2), payment_method: 'credit_card', status: 'cleared', contributor_id: 'fm-alex', contributor_name: 'Alex Rivera', is_recurring: true, recurring_frequency: 'monthly', due_day: 10, last_paid_period: curPeriod, paid_by_name: 'Alex Rivera', paid_at: isoDaysAgo(2), visibility: 'admin_only', notes: 'Private finance installment', tags: ['emi', 'fixed'], idempotency_key: null, version: 1, created_at: isoDaysAgo(2), updated_at: isoDaysAgo(2), deleted_at: null },
		{ id: 'exp-03', user_id: userId, category_id: 'cat-school', category_name: 'School & Education', title: 'School Tuition Fee', merchant: 'National Public School', amount: 8500, currency: 'INR', expense_date: daysAgo(4), payment_method: 'debit_card', status: 'pending', contributor_id: 'fm-priya', contributor_name: 'Priya Rivera', is_recurring: true, recurring_frequency: 'monthly', due_day: 12, last_paid_period: null, paid_by_name: null, paid_at: null, visibility: 'family', notes: 'Monthly school fee paid by Priya', tags: ['school', 'recurring'], idempotency_key: null, version: 1, created_at: isoDaysAgo(4), updated_at: isoDaysAgo(4), deleted_at: null },
		{ id: 'exp-04', user_id: userId, category_id: 'cat-food', category_name: 'Groceries & Food', title: 'Monthly Ration & Vegetables', merchant: 'FreshMart & Local Market', amount: 6450, currency: 'INR', expense_date: daysAgo(5), payment_method: 'cash', status: 'cleared', contributor_id: 'fm-priya', contributor_name: 'Priya Rivera', is_recurring: false, recurring_frequency: null, due_day: null, visibility: 'guest_summary', notes: 'Paid with hand cash at vegetable market', tags: ['groceries'], idempotency_key: null, version: 1, created_at: isoDaysAgo(5), updated_at: isoDaysAgo(5), deleted_at: null },
		{ id: 'exp-05', user_id: userId, category_id: 'cat-utilities', category_name: 'Electricity & Bills', title: 'Electricity & Water Bill', merchant: 'BESCOM Utility', amount: 3420, currency: 'INR', expense_date: daysAgo(6), payment_method: 'upi', status: 'pending', contributor_id: 'fm-rohan', contributor_name: 'Rohan Rivera', is_recurring: true, recurring_frequency: 'monthly', due_day: 15, last_paid_period: null, paid_by_name: null, paid_at: null, visibility: 'guest_summary', notes: 'Paid via UPI by Rohan', tags: ['bill', 'recurring'], idempotency_key: null, version: 1, created_at: isoDaysAgo(6), updated_at: isoDaysAgo(6), deleted_at: null },
		{ id: 'exp-06', user_id: userId, category_id: 'cat-utilities', category_name: 'Electricity & Bills', title: 'Broadband Fiber Bill', merchant: 'ACT Fibernet', amount: 1199, currency: 'INR', expense_date: daysAgo(8), payment_method: 'debit_card', status: 'cleared', contributor_id: 'fm-rohan', contributor_name: 'Rohan Rivera', is_recurring: true, recurring_frequency: 'monthly', due_day: 18, last_paid_period: curPeriod, paid_by_name: 'Rohan Rivera', paid_at: isoDaysAgo(8), visibility: 'family', notes: 'High-speed home Wi-Fi', tags: ['bill', 'wifi'], idempotency_key: null, version: 1, created_at: isoDaysAgo(8), updated_at: isoDaysAgo(8), deleted_at: null },
		{ id: 'exp-07', user_id: userId, category_id: 'cat-transport', category_name: 'Fuel & Transport', title: 'Petrol Refill', merchant: 'IndianOil Station', amount: 3200, currency: 'INR', expense_date: daysAgo(9), payment_method: 'credit_card', status: 'cleared', contributor_id: 'fm-alex', contributor_name: 'Alex Rivera', is_recurring: false, recurring_frequency: null, due_day: null, visibility: 'family', notes: 'Full tank commute fuel', tags: ['fuel'], idempotency_key: null, version: 1, created_at: isoDaysAgo(9), updated_at: isoDaysAgo(9), deleted_at: null },
		{ id: 'exp-08', user_id: userId, category_id: 'cat-health', category_name: 'Health & Medical', title: 'Pharmacy & Vitamins', merchant: 'Apollo Pharmacy', amount: 1650, currency: 'INR', expense_date: daysAgo(11), payment_method: 'cash', status: 'cleared', contributor_id: 'fm-meera', contributor_name: 'Meera (Guest)', is_recurring: false, recurring_frequency: null, due_day: null, visibility: 'guest_summary', notes: 'Hand cash contribution', tags: ['medical'], idempotency_key: null, version: 1, created_at: isoDaysAgo(11), updated_at: isoDaysAgo(11), deleted_at: null },
		{ id: 'exp-09', user_id: userId, category_id: 'cat-fun', category_name: 'Family Outings', title: 'Weekend Family Dinner', merchant: 'Spice Garden', amount: 2850, currency: 'INR', expense_date: daysAgo(13), payment_method: 'credit_card', status: 'cleared', contributor_id: 'fm-priya', contributor_name: 'Priya Rivera', is_recurring: false, recurring_frequency: null, due_day: null, visibility: 'guest_summary', notes: 'Sunday family dinner', tags: ['family'], idempotency_key: null, version: 1, created_at: isoDaysAgo(13), updated_at: isoDaysAgo(13), deleted_at: null },
		{ id: 'exp-10', user_id: userId, category_id: 'cat-shopping', category_name: 'Household Shopping', title: 'Insurance Renewal', merchant: 'Star Health', amount: 7400, currency: 'INR', expense_date: daysAgo(15), payment_method: 'bank_transfer', status: 'cleared', contributor_id: 'fm-alex', contributor_name: 'Alex Rivera', is_recurring: true, recurring_frequency: 'quarterly', due_day: 1, visibility: 'admin_only', notes: 'Admin-only confidential policy renewal', tags: ['insurance'], idempotency_key: null, version: 1, created_at: isoDaysAgo(15), updated_at: isoDaysAgo(15), deleted_at: null },

		// Earlier quarters of CURRENT YEAR (so Q1–Q4 & YoY comparison charts are rich!)
		{ id: 'exp-q1-c', user_id: userId, category_id: 'cat-rent', category_name: 'Home Rent & EMI', title: 'Q1 Home Rent & Bills', merchant: 'Greenwood Residency', amount: 52000, currency: 'INR', expense_date: dateInYearMonth(curYear, 2, 10), payment_method: 'bank_transfer', status: 'cleared', contributor_id: 'fm-alex', contributor_name: 'Alex Rivera', is_recurring: true, recurring_frequency: 'monthly', due_day: 5, visibility: 'guest_summary', notes: 'Q1 consolidated household', tags: ['q1'], idempotency_key: null, version: 1, created_at: isoDaysAgo(250), updated_at: isoDaysAgo(250), deleted_at: null },
		{ id: 'exp-q2-c', user_id: userId, category_id: 'cat-school', category_name: 'School & Education', title: 'Q2 School Fee & Supplies', merchant: 'National Public School', amount: 58400, currency: 'INR', expense_date: dateInYearMonth(curYear, 5, 14), payment_method: 'debit_card', status: 'cleared', contributor_id: 'fm-priya', contributor_name: 'Priya Rivera', is_recurring: true, recurring_frequency: 'quarterly', due_day: 10, visibility: 'family', notes: 'Q2 term & household bills', tags: ['q2'], idempotency_key: null, version: 1, created_at: isoDaysAgo(180), updated_at: isoDaysAgo(180), deleted_at: null },
		{ id: 'exp-q3-c', user_id: userId, category_id: 'cat-food', category_name: 'Groceries & Food', title: 'Q3 Household & Festival Spend', merchant: 'Family Expenses', amount: 64200, currency: 'INR', expense_date: dateInYearMonth(curYear, 8, 19), payment_method: 'credit_card', status: 'cleared', contributor_id: 'fm-rohan', contributor_name: 'Rohan Rivera', is_recurring: false, recurring_frequency: null, due_day: null, visibility: 'family', notes: 'Higher festive & grocery spend', tags: ['q3'], idempotency_key: null, version: 1, created_at: isoDaysAgo(95), updated_at: isoDaysAgo(95), deleted_at: null },
		{ id: 'exp-q4-prev-m', user_id: userId, category_id: 'cat-rent', category_name: 'Home Rent & EMI', title: 'Previous Month Household Bills', merchant: 'Greenwood Residency', amount: 51400, currency: 'INR', expense_date: daysAgo(34), payment_method: 'bank_transfer', status: 'cleared', contributor_id: 'fm-alex', contributor_name: 'Alex Rivera', is_recurring: true, recurring_frequency: 'monthly', due_day: 5, visibility: 'family', notes: 'Last month rent + bills + school', tags: ['monthly'], idempotency_key: null, version: 1, created_at: isoDaysAgo(34), updated_at: isoDaysAgo(34), deleted_at: null },

		// PREVIOUS YEAR Q1–Q4 (for Year vs Year & Quarter vs Quarter comparisons!)
		{ id: 'exp-py-q1', user_id: userId, category_id: 'cat-rent', category_name: 'Home Rent & EMI', title: 'Previous Year Q1 Household', merchant: 'Greenwood Residency', amount: 46500, currency: 'INR', expense_date: dateInYearMonth(prevYear, 2, 12), payment_method: 'bank_transfer', status: 'cleared', contributor_id: 'fm-alex', contributor_name: 'Alex Rivera', is_recurring: true, recurring_frequency: 'monthly', due_day: 5, visibility: 'guest_summary', notes: 'Last year Q1 baseline', tags: ['prev-year'], idempotency_key: null, version: 1, created_at: now, updated_at: now, deleted_at: null },
		{ id: 'exp-py-q2', user_id: userId, category_id: 'cat-school', category_name: 'School & Education', title: 'Previous Year Q2 School & Home', merchant: 'National Public School', amount: 51200, currency: 'INR', expense_date: dateInYearMonth(prevYear, 5, 12), payment_method: 'debit_card', status: 'cleared', contributor_id: 'fm-priya', contributor_name: 'Priya Rivera', is_recurring: true, recurring_frequency: 'quarterly', due_day: 10, visibility: 'family', notes: 'Last year Q2 baseline', tags: ['prev-year'], idempotency_key: null, version: 1, created_at: now, updated_at: now, deleted_at: null },
		{ id: 'exp-py-q3', user_id: userId, category_id: 'cat-food', category_name: 'Groceries & Food', title: 'Previous Year Q3 Household', merchant: 'Family Expenses', amount: 55800, currency: 'INR', expense_date: dateInYearMonth(prevYear, 8, 12), payment_method: 'cash', status: 'cleared', contributor_id: 'fm-rohan', contributor_name: 'Rohan Rivera', is_recurring: false, recurring_frequency: null, due_day: null, visibility: 'family', notes: 'Last year Q3 baseline', tags: ['prev-year'], idempotency_key: null, version: 1, created_at: now, updated_at: now, deleted_at: null },
		{ id: 'exp-py-q4', user_id: userId, category_id: 'cat-utilities', category_name: 'Electricity & Bills', title: 'Previous Year Q4 Bills & Rent', merchant: 'Greenwood Residency', amount: 61900, currency: 'INR', expense_date: dateInYearMonth(prevYear, 11, 15), payment_method: 'credit_card', status: 'cleared', contributor_id: 'fm-alex', contributor_name: 'Alex Rivera', is_recurring: true, recurring_frequency: 'monthly', due_day: 5, visibility: 'guest_summary', notes: 'Last year Q4 baseline', tags: ['prev-year'], idempotency_key: null, version: 1, created_at: now, updated_at: now, deleted_at: null },

		// Soft-deleted sample in Trash
		{ id: 'exp-trash-01', user_id: userId, category_id: 'cat-utilities', category_name: 'Electricity & Bills', title: 'Duplicate Internet Charge', merchant: 'ACT Fibernet', amount: 1199, currency: 'INR', expense_date: daysAgo(7), payment_method: 'upi', status: 'cleared', contributor_id: 'fm-rohan', contributor_name: 'Rohan Rivera', is_recurring: false, recurring_frequency: null, due_day: null, visibility: 'family', notes: 'Moved to trash — verify refund', tags: ['duplicate'], idempotency_key: null, version: 2, created_at: isoDaysAgo(7), updated_at: isoDaysAgo(2), deleted_at: isoDaysAgo(2) }
	];

	return rawItems.map((item) => ({
		...item,
		last_paid_period: item.last_paid_period ?? null,
		paid_by_name: item.paid_by_name ?? null,
		paid_at: item.paid_at ?? null,
		entry_type: item.entry_type ?? 'expense',
		interest_rate: item.interest_rate ?? null,
		tenure_months: item.tenure_months ?? null,
		compounding: item.compounding ?? null,
		expected_return: item.expected_return ?? null,
		subcategory_id: item.subcategory_id ?? null,
		subcategory_name: item.subcategory_name ?? null
	}));
}

export function createSeedAuditLog(expenses: Expense[], userId = DEMO_USER_ID): AuditLogEntry[] {
	const entries: AuditLogEntry[] = [];
	let seq = 1;
	for (const exp of expenses.slice(0, 6)) {
		entries.push({
			id: seq++,
			user_id: userId,
			expense_id: exp.id,
			action: 'CREATE',
			old_data: null,
			new_data: { title: exp.title, amount: exp.amount, category_name: exp.category_name, contributor_name: exp.contributor_name },
			actor_id: userId,
			created_at: exp.created_at
		});
	}
	const trashItem = expenses.find((e) => e.id === 'exp-trash-01');
	if (trashItem) {
		entries.push({
			id: seq++,
			user_id: userId,
			expense_id: trashItem.id,
			action: 'SOFT_DELETE',
			old_data: { deleted_at: null, title: trashItem.title },
			new_data: { deleted_at: trashItem.deleted_at, title: trashItem.title },
			actor_id: userId,
			created_at: trashItem.deleted_at ?? new Date().toISOString()
		});
	}
	return entries.sort((a, b) => b.created_at.localeCompare(a.created_at));
}
