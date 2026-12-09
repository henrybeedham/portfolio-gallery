<script lang="ts">
	import { Switch } from '#lib/components/ui/switch/index.js';

	interface Props {
		name?: string;
		label: string;
		description?: string;
		checked?: boolean;
		disabled?: boolean;
		onchange?: (checked: boolean) => void;
	}

	let {
		name,
		label,
		description,
		checked = $bindable(false),
		disabled = false,
		onchange
	}: Props = $props();

	const id = $props.id();
</script>

<!--
	An on/off setting: an Apple-style switch (toggles.md, components/ui/switch) beside its label. With
	a name it submits "on" when on, like a checkbox.
-->
<div class="flex items-start gap-3.5" class:opacity-50={disabled}>
	<Switch
		{id}
		{name}
		bind:checked
		{disabled}
		onCheckedChange={(value) => onchange?.(value)}
		aria-describedby={description ? `${id}-description` : undefined}
		class="-mt-[3px]"
	/>
	<span class="grid gap-[0.15rem]">
		<label for={id} class="cursor-pointer text-[0.92rem]" class:cursor-not-allowed={disabled}>
			{label}
		</label>
		{#if description}
			<span id="{id}-description" class="text-[0.8rem] leading-[1.45] text-subtle">
				{description}
			</span>
		{/if}
	</span>
</div>
