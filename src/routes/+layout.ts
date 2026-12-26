import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async ({ data }) => {
	return {
		isSupabaseConfigured: data.isSupabaseConfigured,
		supabaseConfig: data.supabaseConfig,
		user: data.user
	};
};
