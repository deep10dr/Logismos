import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';

Deno.serve((req: Request) => {
	if (req.method === 'OPTIONS') {
		return new Response('ok', { headers: getCorsHeaders(req) });
	}

	return jsonResponse(
		{
			status: 'ok',
			service: 'logismos-expense-monitor',
			timestamp: new Date().toISOString()
		},
		200,
		req
	);
});
