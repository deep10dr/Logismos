import { loadEnvFile } from 'node:process';
import { createServerClient } from '@supabase/ssr';
import type { Cookies } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';

let envLoaded = false;
function ensureEnvLoaded() {
	if (envLoaded) return;
	envLoaded = true;
	if (!process.env.PUBLIC_SUPABASE_URL || !process.env.PUBLIC_SUPABASE_ANON_KEY) {
		try {
			loadEnvFile('.env');
		} catch {
			// In production hosting, env vars are injected directly by the platform.
		}
	}
}

export function getServerSupabaseConfig(): { url: string; anonKey: string } {
	ensureEnvLoaded();
	return {
		url: process.env.PUBLIC_SUPABASE_URL?.trim() ?? '',
		anonKey: process.env.PUBLIC_SUPABASE_ANON_KEY?.trim() ?? ''
	};
}

export function isServerSupabaseConfigured(): boolean {
	const { url, anonKey } = getServerSupabaseConfig();
	return Boolean(url && anonKey && /^https?:\/\//.test(url));
}

export function createServerSupabase(cookies: Cookies): SupabaseClient | null {
	const { url, anonKey } = getServerSupabaseConfig();
	if (!url || !anonKey || !/^https?:\/\//.test(url)) return null;

	return createServerClient(url, anonKey, {
		cookies: {
			getAll() {
				return cookies.getAll();
			},
			setAll(cookiesToSet) {
				cookiesToSet.forEach(({ name, value, options }) => {
					cookies.set(name, value, {
						...options,
						path: '/',
						httpOnly: false,
						sameSite: 'lax',
						secure: process.env.NODE_ENV === 'production'
					});
				});
			}
		}
	});
}
