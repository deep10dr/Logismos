import type { LayoutServerLoad } from './$types';
import { getServerSupabaseConfig } from '$lib/supabase/server';

export const load: LayoutServerLoad = async ({ locals }) => {
	const { url, anonKey } = getServerSupabaseConfig();
	return {
		isSupabaseConfigured: locals.isSupabaseConfigured,
		supabaseConfig: locals.isSupabaseConfigured ? { url, anonKey } : null,
		user: locals.user
			? {
					id: locals.user.id,
					email: locals.user.email ?? null
				}
			: null
	};
};
