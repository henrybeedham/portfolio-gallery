<!--
	A switch for each part of the app that can be turned off, in its group (features.ts). Used on
	Settings → Features and in the setup wizard; each switch submits "on" under the feature's name.
-->
<script lang="ts">
	import Toggle from './Toggle.svelte';
	import { FEATURE_INFO, type Features } from '#lib/features.js';

	let { features = $bindable() }: { features: Features } = $props();

	const groups = [
		{ id: 'work', label: 'Work' },
		{ id: 'apps', label: 'Apps' }
	] as const;
</script>

<div class="grid gap-8">
	{#each groups as group (group.id)}
		<fieldset class="grid gap-5">
			<legend class="mb-3 label-caps text-muted-foreground">{group.label}</legend>
			{#each FEATURE_INFO.filter((info) => info.group === group.id) as info (info.id)}
				<Toggle
					name={info.id}
					label={info.label}
					description={info.description}
					bind:checked={features[info.id]}
				/>
			{/each}
		</fieldset>
	{/each}
</div>
