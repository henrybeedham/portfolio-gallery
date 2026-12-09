<script lang="ts">
	import { Toaster as Sonner, type ToasterProps as SonnerProps } from 'svelte-sonner';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import InfoIcon from '@lucide/svelte/icons/info';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import LoaderIcon from '@lucide/svelte/icons/loader';

	let { ...restProps }: SonnerProps = $props();
</script>

<!-- Toasts float over everything, so they're Liquid Glass; errors take the danger colour. -->
<Sonner
	class="toaster group"
	style="--width: min(380px, calc(100vw - 2rem))"
	position="bottom-right"
	offset="1rem"
	mobileOffset="1rem"
	toastOptions={{
		unstyled: true,
		classes: {
			toast:
				'flex w-full items-center gap-3 rounded-[calc(var(--radius)*1.5)] border border-[var(--glass-edge)] bg-[var(--glass-fill)] py-[0.7rem] pr-[0.7rem] pl-4 text-[0.86rem] text-foreground shadow-[var(--glass-shine),0_14px_40px_rgba(0,0,0,0.18)] backdrop-blur-[24px] backdrop-saturate-150',
			error: 'border-destructive/45! text-destructive!',
			title: 'flex-1 font-normal',
			description: 'text-subtle',
			icon: 'flex shrink-0 [&_svg]:size-4',
			closeButton:
				'order-last grid min-h-8 min-w-8 place-items-center rounded-sm border-0 bg-transparent text-current opacity-70 hover:opacity-100'
		}
	}}
	{...restProps}
>
	{#snippet loadingIcon()}
		<LoaderIcon class="size-4 animate-spin" strokeWidth={1.5} />
	{/snippet}
	{#snippet successIcon()}
		<CircleCheckIcon class="size-4" strokeWidth={1.5} />
	{/snippet}
	{#snippet errorIcon()}
		<TriangleAlertIcon class="size-4" strokeWidth={1.5} />
	{/snippet}
	{#snippet infoIcon()}
		<InfoIcon class="size-4" strokeWidth={1.5} />
	{/snippet}
	{#snippet warningIcon()}
		<TriangleAlertIcon class="size-4" strokeWidth={1.5} />
	{/snippet}
</Sonner>
