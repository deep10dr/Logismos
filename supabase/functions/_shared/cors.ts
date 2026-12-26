const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGIN') ?? 'http://localhost:5173')
	.split(',')
	.map((origin) => origin.trim())
	.filter(Boolean);

export function getCorsHeaders(req: Request): HeadersInit {
	const requestOrigin = req.headers.get('Origin') ?? '';
	const allowOrigin = ALLOWED_ORIGINS.includes(requestOrigin)
		? requestOrigin
		: ALLOWED_ORIGINS[0] ?? 'http://localhost:5173';

	return {
		'Access-Control-Allow-Origin': allowOrigin,
		'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, idempotency-key',
		'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
		'Vary': 'Origin',
		'X-Content-Type-Options': 'nosniff',
		'Cache-Control': 'no-store'
	};
}

export function jsonResponse(body: unknown, status: number, req: Request, extraHeaders?: HeadersInit): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			...getCorsHeaders(req),
			'Content-Type': 'application/json; charset=utf-8',
			...extraHeaders
		}
	});
}
