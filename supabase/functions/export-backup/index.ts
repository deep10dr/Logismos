import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';

function sanitizeCsvCell(value: unknown): string {
	const str = value === null || value === undefined ? '' : String(value);
	// Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
	const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
	return `"${safe.replaceAll('"', '""')}"`;
}

async function sha256Hex(input: string): Promise<string> {
	const bytes = new TextEncoder().encode(input);
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

Deno.serve(async (req: Request) => {
	if (req.method === 'OPTIONS') {
		return new Response('ok', { headers: getCorsHeaders(req) });
	}

	if (req.method !== 'GET') {
		return jsonResponse({ error: 'Method not allowed' }, 405, req);
	}

	const auth = await requireUser(req);
	if (!auth) {
		return jsonResponse({ error: 'Unauthorized' }, 401, req);
	}

	const { supabase } = auth;
	const url = new URL(req.url);
	const format = (url.searchParams.get('format') ?? 'json').toLowerCase();

	try {
		const { data: snapshot, error } = await supabase.rpc('export_user_snapshot');
		if (error) {
			return jsonResponse({ error: error.message }, 400, req);
		}

		if (format === 'csv') {
			const expenses = Array.isArray((snapshot as { expenses?: unknown[] })?.expenses)
				? (snapshot as { expenses: Record<string, unknown>[] }).expenses
				: [];

			const headers = ['id', 'expense_date', 'title', 'merchant', 'category_name', 'amount', 'currency', 'payment_method', 'status', 'notes', 'deleted_at'];
			const rows = expenses.map((row) => headers.map((h) => sanitizeCsvCell(row[h])).join(','));
			const csv = [headers.join(','), ...rows].join('\n');
			const checksum = await sha256Hex(csv);

			return new Response(csv, {
				status: 200,
				headers: {
					...getCorsHeaders(req),
					'Content-Type': 'text/csv; charset=utf-8',
					'Content-Disposition': 'attachment; filename="logismos-expenses.csv"',
					'X-Backup-SHA256': checksum
				}
			});
		}

		const serialized = JSON.stringify(snapshot, null, 2);
		const checksum = await sha256Hex(serialized);
		return new Response(serialized, {
			status: 200,
			headers: {
				...getCorsHeaders(req),
				'Content-Type': 'application/json; charset=utf-8',
				'Content-Disposition': 'attachment; filename="logismos-backup.json"',
				'X-Backup-SHA256': checksum
			}
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Backup export failed';
		return jsonResponse({ error: message }, 500, req);
	}
});
