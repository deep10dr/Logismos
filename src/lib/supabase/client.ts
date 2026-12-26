import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;
let configuredUrl = '';
let configuredAnonKey = '';

export function configureBrowserSupabase(url?: string | null, anonKey?: string | null) {
	const nextUrl = url?.trim() ?? '';
	const nextKey = anonKey?.trim() ?? '';
	if (nextUrl !== configuredUrl || nextKey !== configuredAnonKey) {
		configuredUrl = nextUrl;
		configuredAnonKey = nextKey;
		cachedClient = null;
	}
}

export function isSupabaseConfigured(): boolean {
	return Boolean(configuredUrl && configuredAnonKey && /^https?:\/\//.test(configuredUrl));
}

export function getBrowserSupabase(): SupabaseClient | null {
	if (!isSupabaseConfigured()) return null;
	if (!cachedClient) {
		cachedClient = createBrowserClient(configuredUrl, configuredAnonKey);
	}
	return cachedClient;
}
