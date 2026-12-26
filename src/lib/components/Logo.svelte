<script lang="ts">
	interface Props {
		size?: number;
		showText?: boolean;
		subtitle?: string;
	}
	let { size = 32, showText = true, subtitle }: Props = $props();
</script>

<div class="inline-flex items-center gap-2.5 select-none">
	<svg
		width={size}
		height={size}
		viewBox="0 0 36 36"
		fill="none"
		xmlns="http://www.w3.org/2000/svg"
		aria-hidden="true"
		class="shrink-0"
	>
		<defs>
			<linearGradient id="groww_grad" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
				<stop stop-color="#00D09C" />
				<stop offset="1" stop-color="#5367FF" />
			</linearGradient>
		</defs>
		<rect width="36" height="36" rx="9" fill="url(#groww_grad)" />
		<path
			d="M11 11.5V23.5C11 24.3284 11.6716 25 12.5 25H24.5"
			stroke="#ffffff"
			stroke-width="2.4"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
		<path d="M15.5 20.5V17" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-opacity="0.6" />
		<path d="M19.8 20.5V14" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-opacity="0.85" />
		<path d="M24.1 20.5V11" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" />
	</svg>
	{#if showText}
		<div class="flex flex-col leading-tight">
			<span class="text-[15px] font-semibold tracking-tight text-[var(--fg)]">Logismos</span>
			{#if subtitle}
				<span class="text-[11px] font-medium text-[var(--fg-subtle)]">{subtitle}</span>
			{/if}
		</div>
	{/if}
</div>
