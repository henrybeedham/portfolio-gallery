<script lang="ts">
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { feedback } from './feedback.svelte.js';

	// The last request stays shown while the dialog animates closed.
	let shown = $state(feedback.confirmation);
	$effect(() => {
		if (feedback.confirmation) shown = feedback.confirmation;
	});
</script>

<Toaster />

<AlertDialog.Root
	bind:open={
		() => feedback.confirmation !== null,
		(open) => {
			if (!open) feedback.confirmation?.resolve(false);
		}
	}
>
	<AlertDialog.Content>
		{#if shown}
			<AlertDialog.Header>
				<AlertDialog.Title>{shown.title}</AlertDialog.Title>
				<AlertDialog.Description>{shown.message}</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel size="sm" variant="secondary">Cancel</AlertDialog.Cancel>
				<AlertDialog.Action
					size="sm"
					variant={shown.danger ? 'destructive' : 'default'}
					onclick={() => feedback.confirmation?.resolve(true)}
				>
					{shown.confirmLabel}
				</AlertDialog.Action>
			</AlertDialog.Footer>
		{/if}
	</AlertDialog.Content>
</AlertDialog.Root>
