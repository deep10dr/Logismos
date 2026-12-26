import { redirect, type Handle } from '@sveltejs/kit';
import { createServerSupabase, isServerSupabaseConfigured } from '$lib/supabase/server';

const PROTECTED_PREFIXES = ['/welcome', '/dashboard', '/expenses', '/analytics', '/analytics-studio', '/family', '/profile', '/history', '/recovery', '/settings'];

export const handle: Handle = async ({ event, resolve }) => {
	const configured = isServerSupabaseConfigured();
	event.locals.isSupabaseConfigured = configured;
	event.locals.supabase = configured ? createServerSupabase(event.cookies) : null;

	event.locals.safeGetSession = async () => {
		if (!event.locals.supabase) {
			return { session: null, user: null };
		}

		// Always validate the JWT with Supabase Auth server via getUser() rather than trusting getSession() alone.
		const {
			data: { user },
			error: userError
		} = await event.locals.supabase.auth.getUser();

		if (userError || !user) {
			return { session: null, user: null };
		}

		const {
			data: { session }
		} = await event.locals.supabase.auth.getSession();

		return { session, user };
	};

	const { session, user } = await event.locals.safeGetSession();
	event.locals.session = session;
	event.locals.user = user;

	// Enforce server-side route protection on all protected routes:
	// - Whenever live Supabase Auth is configured
	// - Always in production (blocks unauthenticated access even if env vars are missing)
	const isProduction = process.env.NODE_ENV === 'production';
	const isProtected = PROTECTED_PREFIXES.some((prefix) => event.url.pathname.startsWith(prefix));
	if ((configured || isProduction) && isProtected && !user) {
		const next = encodeURIComponent(`${event.url.pathname}${event.url.search}`);
		throw redirect(303, `/login?next=${next}`);
	}

	const response = await resolve(event, {
		filterSerializedResponseHeaders(name) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});

	// Hardened HTTP security headers
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
	response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');

	if (process.env.NODE_ENV === 'production') {
		response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
	}

	return response;
};
