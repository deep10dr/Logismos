<script lang="ts">
	import {
		Utensils,
		Home,
		Car,
		Zap,
		ShoppingBag,
		HeartPulse,
		Repeat,
		Ticket,
		Tag,
		Briefcase,
		Plane,
		GraduationCap
	} from 'lucide-svelte';

	interface Props {
		icon?: string;
		color?: string;
		size?: 'sm' | 'md';
	}
	let { icon = 'tag', color = '#00b386', size = 'md' }: Props = $props();

	const boxClass = $derived(size === 'sm' ? 'h-8 w-8 rounded-lg' : 'h-9 w-9 rounded-lg');
	const iconClass = $derived(size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4');
</script>

<span
	class="inline-flex shrink-0 items-center justify-center {boxClass}"
	style="background-color: {color}1F; color: {color}; border: 1px solid {color}33;"
	aria-hidden="true"
>
	{#if icon === 'utensils'}
		<Utensils class={iconClass} />
	{:else if icon === 'home'}
		<Home class={iconClass} />
	{:else if icon === 'car'}
		<Car class={iconClass} />
	{:else if icon === 'zap'}
		<Zap class={iconClass} />
	{:else if icon === 'shopping-bag'}
		<ShoppingBag class={iconClass} />
	{:else if icon === 'heart-pulse'}
		<HeartPulse class={iconClass} />
	{:else if icon === 'repeat'}
		<Repeat class={iconClass} />
	{:else if icon === 'ticket'}
		<Ticket class={iconClass} />
	{:else if icon === 'briefcase'}
		<Briefcase class={iconClass} />
	{:else if icon === 'plane'}
		<Plane class={iconClass} />
	{:else if icon === 'graduation-cap'}
		<GraduationCap class={iconClass} />
	{:else}
		<Tag class={iconClass} />
	{/if}
</span>
