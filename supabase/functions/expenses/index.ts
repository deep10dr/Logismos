import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';

const VALID_METHODS = new Set(['credit_card', 'debit_card', 'cash', 'upi', 'bank_transfer', 'wallet', 'other', 'card']);
const VALID_VISIBILITIES = new Set(['family', 'guest_summary', 'admin_only']);
const VALID_FREQUENCIES = new Set(['weekly', 'monthly', 'quarterly', 'yearly']);
const VALID_STATUSES = new Set(['cleared', 'pending', 'reimbursable']);
const VALID_CURRENCIES = new Set(['USD', 'EUR', 'GBP', 'INR', 'JPY', 'CAD', 'AUD', 'SGD']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validateExpensePayload(raw: Record<string, unknown>, isPatch: boolean): string | null {
	if (!isPatch || 'title' in raw) {
		if (typeof raw.title !== 'string' || raw.title.trim().length < 1 || raw.title.trim().length > 120) {
			return 'title must be a string between 1 and 120 characters';
		}
	}
	if (!isPatch || 'amount' in raw) {
		const amount = Number(raw.amount);
		if (!Number.isFinite(amount) || amount <= 0 || amount > 99999999.99) {
			return 'amount must be a positive number up to 99,999,999.99';
		}
	}
	if (!isPatch || 'expense_date' in raw) {
		if (typeof raw.expense_date !== 'string' || !DATE_RE.test(raw.expense_date)) {
			return 'expense_date must use YYYY-MM-DD format';
		}
	}
	if ('payment_method' in raw && !VALID_METHODS.has(String(raw.payment_method))) {
		return 'Invalid payment_method';
	}
	if ('visibility' in raw && !VALID_VISIBILITIES.has(String(raw.visibility))) {
		return 'Invalid visibility';
	}
	if ('recurring_frequency' in raw && raw.recurring_frequency !== null && !VALID_FREQUENCIES.has(String(raw.recurring_frequency))) {
		return 'Invalid recurring_frequency';
	}
	if ('status' in raw && !VALID_STATUSES.has(String(raw.status))) {
		return 'Invalid status';
	}
	if ('currency' in raw && !VALID_CURRENCIES.has(String(raw.currency))) {
		return 'Unsupported currency';
	}
	if ('notes' in raw && (typeof raw.notes !== 'string' || raw.notes.length > 1000)) {
		return 'notes must be 1000 characters or fewer';
	}
	if ('merchant' in raw && (typeof raw.merchant !== 'string' || raw.merchant.length > 80)) {
		return 'merchant must be 80 characters or fewer';
	}
	if ('category_name' in raw) {
		if (typeof raw.category_name !== 'string' || raw.category_name.trim().length < 1 || raw.category_name.trim().length > 40) {
			return 'category_name must be between 1 and 40 characters';
		}
	}
	return null;
}

Deno.serve(async (req: Request) => {
	if (req.method === 'OPTIONS') {
		return new Response('ok', { headers: getCorsHeaders(req) });
	}

	const auth = await requireUser(req);
	if (!auth) {
		return jsonResponse({ error: 'Unauthorized' }, 401, req);
	}

	const { supabase, user } = auth;
	const url = new URL(req.url);
	const id = url.searchParams.get('id');
	const includeDeleted = url.searchParams.get('include_deleted') === 'true';
	const permanent = url.searchParams.get('permanent') === 'true';
	const action = url.searchParams.get('action');

	try {
		// GET /expenses — list active or trash expenses
		if (req.method === 'GET') {
			let query = supabase
				.from('expenses')
				.select('*')
				.eq('user_id', user.id)
				.order('expense_date', { ascending: false })
				.order('created_at', { ascending: false });

			if (!includeDeleted) {
				query = query.is('deleted_at', null);
			}

			const { data, error } = await query;
			if (error) return jsonResponse({ error: error.message }, 400, req);
			return jsonResponse({ data }, 200, req);
		}

		// POST /expenses — idempotent create
		if (req.method === 'POST') {
			const body = (await req.json()) as Record<string, unknown>;
			const validationError = validateExpensePayload(body, false);
			if (validationError) return jsonResponse({ error: validationError }, 400, req);

			const idempotencyKey = req.headers.get('idempotency-key') ?? (typeof body.idempotency_key === 'string' ? body.idempotency_key : null);
			if (idempotencyKey && !UUID_RE.test(idempotencyKey)) {
				return jsonResponse({ error: 'idempotency_key must be a valid UUID' }, 400, req);
			}

			if (idempotencyKey) {
				const { data: existing } = await supabase
					.from('expenses')
					.select('*')
					.eq('user_id', user.id)
					.eq('idempotency_key', idempotencyKey)
					.maybeSingle();

				if (existing) {
					return jsonResponse({ data: existing, deduplicated: true }, 200, req);
				}
			}

			const payload = {
				user_id: user.id,
				category_id: typeof body.category_id === 'string' && UUID_RE.test(body.category_id) ? body.category_id : null,
				category_name: typeof body.category_name === 'string' ? body.category_name.trim() : 'Uncategorized',
				title: String(body.title).trim(),
				merchant: typeof body.merchant === 'string' ? body.merchant.trim() : '',
				amount: Number(Number(body.amount).toFixed(2)),
				currency: typeof body.currency === 'string' ? body.currency : 'USD',
				expense_date: String(body.expense_date),
				payment_method: typeof body.payment_method === 'string' ? body.payment_method : 'debit_card',
				status: typeof body.status === 'string' ? body.status : 'cleared',
				contributor_id: typeof body.contributor_id === 'string' && UUID_RE.test(body.contributor_id) ? body.contributor_id : null,
				contributor_name: typeof body.contributor_name === 'string' && body.contributor_name.trim() ? body.contributor_name.trim().slice(0, 80) : 'Self',
				is_recurring: Boolean(body.is_recurring),
				recurring_frequency: body.is_recurring && typeof body.recurring_frequency === 'string' && VALID_FREQUENCIES.has(body.recurring_frequency) ? body.recurring_frequency : null,
				due_day: body.is_recurring && Number.isInteger(Number(body.due_day)) && Number(body.due_day) >= 1 && Number(body.due_day) <= 31 ? Number(body.due_day) : null,
				visibility: typeof body.visibility === 'string' && VALID_VISIBILITIES.has(body.visibility) ? body.visibility : 'family',
				notes: typeof body.notes === 'string' ? body.notes.trim() : '',
				tags: Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 10) : [],
				idempotency_key: idempotencyKey
			};

			const { data, error } = await supabase.from('expenses').insert(payload).select('*').single();
			if (error) return jsonResponse({ error: error.message }, 400, req);
			return jsonResponse({ data }, 201, req);
		}

		// PATCH /expenses?id=<uuid>[&action=restore] — optimistic concurrency update / restore
		if (req.method === 'PATCH') {
			if (!id || !UUID_RE.test(id)) {
				return jsonResponse({ error: 'Valid expense id query parameter is required' }, 400, req);
			}

			if (action === 'restore') {
				const { data, error } = await supabase
					.from('expenses')
					.update({ deleted_at: null })
					.eq('id', id)
					.eq('user_id', user.id)
					.select('*')
					.maybeSingle();

				if (error) return jsonResponse({ error: error.message }, 400, req);
				if (!data) return jsonResponse({ error: 'Expense not found' }, 404, req);
				return jsonResponse({ data }, 200, req);
			}

			const body = (await req.json()) as Record<string, unknown>;
			const validationError = validateExpensePayload(body, true);
			if (validationError) return jsonResponse({ error: validationError }, 400, req);

			const expectedVersion = body.version !== undefined ? Number(body.version) : null;
			const updateFields: Record<string, unknown> = {};
			for (const field of ['title', 'merchant', 'amount', 'currency', 'expense_date', 'payment_method', 'status', 'contributor_id', 'contributor_name', 'is_recurring', 'recurring_frequency', 'due_day', 'last_paid_period', 'paid_by_name', 'paid_at', 'visibility', 'notes', 'category_name', 'category_id', 'tags']) {
				if (field in body) {
					updateFields[field] = body[field];
				}
			}

			let query = supabase.from('expenses').update(updateFields).eq('id', id).eq('user_id', user.id);
			if (expectedVersion !== null && Number.isInteger(expectedVersion)) {
				query = query.eq('version', expectedVersion);
			}

			const { data, error } = await query.select('*').maybeSingle();
			if (error) return jsonResponse({ error: error.message }, 400, req);
			if (!data) {
				return jsonResponse(
					{ error: 'Conflict: expense was modified elsewhere or does not exist. Reload and try again.' },
					409,
					req
				);
			}
			return jsonResponse({ data }, 200, req);
		}

		// DELETE /expenses?id=<uuid>[&permanent=true] — soft delete by default
		if (req.method === 'DELETE') {
			if (!id || !UUID_RE.test(id)) {
				return jsonResponse({ error: 'Valid expense id query parameter is required' }, 400, req);
			}

			if (permanent) {
				const { error } = await supabase.from('expenses').delete().eq('id', id).eq('user_id', user.id);
				if (error) return jsonResponse({ error: error.message }, 400, req);
				return jsonResponse({ deleted: true, permanent: true }, 200, req);
			}

			const { data, error } = await supabase
				.from('expenses')
				.update({ deleted_at: new Date().toISOString() })
				.eq('id', id)
				.eq('user_id', user.id)
				.select('*')
				.maybeSingle();

			if (error) return jsonResponse({ error: error.message }, 400, req);
			if (!data) return jsonResponse({ error: 'Expense not found' }, 404, req);
			return jsonResponse({ data, permanent: false }, 200, req);
		}

		return jsonResponse({ error: 'Method not allowed' }, 405, req);
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Unexpected server error';
		return jsonResponse({ error: message }, 500, req);
	}
});
