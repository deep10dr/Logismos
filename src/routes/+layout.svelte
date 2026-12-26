<script lang="ts">
	import '../app.css';
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { workspace } from '$lib/stores/workspace.svelte';
	import ToastHost from '$lib/components/ToastHost.svelte';
	import ExpenseModal from '$lib/components/ExpenseModal.svelte';
	import ExpenseDetailDrawer from '$lib/components/ExpenseDetailDrawer.svelte';

	interface Props {
		data: {
			isSupabaseConfigured: boolean;
			supabaseConfig: { url: string; anonKey: string } | null;
			user: { id: string; email: string | null } | null;
		};
		children: Snippet;
	}

	let { data, children }: Props = $props();

	onMount(() => {
		void workspace.init(data.user, data.supabaseConfig);
	});
</script>

<svelte:head>
	<title>Logismos — Expense Monitor</title>
</svelte:head>

{@render children()}

<ExpenseModal />
<ExpenseDetailDrawer />
<ToastHost />
