import type { CompoundingType, Expense } from '$lib/types';

export interface InvestmentReturnSummary {
	configured: boolean;
	isChit: boolean;
	principal: number;
	totalContributed: number;
	interestOrGain: number;
	maturityTurnover: number;
	effectiveYieldPct: number | null;
}

export const COMPOUNDING_LABELS: Record<CompoundingType, string> = {
	quarterly: 'FD — Quarterly Compounding',
	monthly: 'FD — Monthly Compounding',
	yearly: 'FD — Yearly Compounding',
	simple: 'Simple Interest',
	chit_dividend: 'Chit Fund / Monthly Pool'
};

function round2(value: number): number {
	return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateInvestmentReturn(params: {
	amount: number;
	compounding?: CompoundingType | null;
	interestRate?: number | null;
	tenureMonths?: number | null;
	expectedReturn?: number | null;
}): InvestmentReturnSummary {
	const principal = Math.max(0, Number(params.amount) || 0);
	const mode: CompoundingType = params.compounding ?? 'quarterly';
	const isChit = mode === 'chit_dividend';
	const rate = params.interestRate !== null && params.interestRate !== undefined ? Number(params.interestRate) : null;
	const months = params.tenureMonths !== null && params.tenureMonths !== undefined ? Number(params.tenureMonths) : null;
	const override =
		params.expectedReturn !== null && params.expectedReturn !== undefined ? Number(params.expectedReturn) : null;

	const totalContributed = isChit && months && months > 0 ? round2(principal * months) : round2(principal);

	// Explicit expected maturity/payout override always wins
	if (override !== null && Number.isFinite(override) && override >= 0) {
		const interestOrGain = round2(override - totalContributed);
		const effectiveYieldPct = totalContributed > 0 ? round2((interestOrGain / totalContributed) * 100) : null;
		return {
			configured: true,
			isChit,
			principal: round2(principal),
			totalContributed,
			interestOrGain,
			maturityTurnover: round2(override),
			effectiveYieldPct
		};
	}

	// Calculate from annual rate & tenure
	if (rate !== null && months !== null && months > 0 && rate >= 0) {
		const years = months / 12;
		let maturity = totalContributed;
		if (isChit) {
			// Midpoint approximation for equal monthly installments into a chit pool
			const estDividend = totalContributed * (rate / 100) * (years / 2);
			maturity = totalContributed + estDividend;
		} else if (mode === 'simple') {
			maturity = principal * (1 + (rate / 100) * years);
		} else {
			const n = mode === 'monthly' ? 12 : mode === 'quarterly' ? 4 : 1;
			maturity = principal * Math.pow(1 + rate / (100 * n), n * years);
		}
		const interestOrGain = round2(maturity - totalContributed);
		const effectiveYieldPct = totalContributed > 0 ? round2((interestOrGain / totalContributed) * 100) : null;
		return {
			configured: true,
			isChit,
			principal: round2(principal),
			totalContributed,
			interestOrGain,
			maturityTurnover: round2(maturity),
			effectiveYieldPct
		};
	}

	// Chit fund with tenure only (shows total pool/turnover even before dividend is known)
	if (isChit && months !== null && months > 0) {
		return {
			configured: true,
			isChit: true,
			principal: round2(principal),
			totalContributed,
			interestOrGain: 0,
			maturityTurnover: totalContributed,
			effectiveYieldPct: 0
		};
	}

	return {
		configured: false,
		isChit,
		principal: round2(principal),
		totalContributed: round2(principal),
		interestOrGain: 0,
		maturityTurnover: round2(principal),
		effectiveYieldPct: null
	};
}

export function getExpenseReturnSummary(expense: Expense): InvestmentReturnSummary | null {
	if (expense.entry_type !== 'investment') return null;
	return calculateInvestmentReturn({
		amount: expense.amount,
		compounding: expense.compounding,
		interestRate: expense.interest_rate,
		tenureMonths: expense.tenure_months,
		expectedReturn: expense.expected_return
	});
}
