import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, cookies }) => {
	if (locals.supabase) {
		await locals.supabase.auth.signOut();
	}
	// Explicitly clear any legacy HttpOnly Supabase auth cookies so the browser can re-issue readable SSR cookies on next login.
	for (const cookie of cookies.getAll()) {
		if (cookie.name.startsWith('sb-')) {
			cookies.delete(cookie.name, { path: '/' });
		}
	}
	return json({ ok: true });
};
