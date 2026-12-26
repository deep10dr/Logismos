import { createClient, type SupabaseClient, type User } from 'jsr:@supabase/supabase-js@2';

export interface AuthContext {
	supabase: SupabaseClient;
	user: User;
}

export async function requireUser(req: Request): Promise<AuthContext | null> {
	const authHeader = req.headers.get('Authorization');
	if (!authHeader || !authHeader.startsWith('Bearer ')) {
		return null;
	}

	const supabaseUrl = Deno.env.get('SUPABASE_URL');
	const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
	if (!supabaseUrl || !supabaseAnonKey) {
		throw new Error('Supabase environment variables are not configured');
	}

	// User-scoped client ensures Postgres RLS is always enforced for every query.
	const supabase = createClient(supabaseUrl, supabaseAnonKey, {
		global: { headers: { Authorization: authHeader } },
		auth: { persistSession: false, autoRefreshToken: false }
	});

	const {
		data: { user },
		error
	} = await supabase.auth.getUser();

	if (error || !user) {
		return null;
	}

	return { supabase, user };
}
