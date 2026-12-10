<!--
	Settings → Sign-in: changes the admin username and password. It sits inside the settings form,
	so its inputs have no name and its button is type="button".
-->
<script lang="ts">
	import { api, feedback } from './feedback.svelte.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	let { username: initial }: { username: string } = $props();

	let username = $state('');
	let current = $state('');
	let password = $state('');
	let confirm = $state('');
	let busy = $state(false);
	$effect.pre(() => {
		username = initial;
	});

	async function save() {
		if (password !== confirm) {
			feedback.toast('The new passwords don’t match.', 'error');
			return;
		}
		busy = true;
		try {
			await api('/admin/api/account', { action: 'change', current, username, password });
			current = password = confirm = '';
			feedback.toast('Sign-in details changed. Other devices have been signed out.');
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = false;
		}
	}
</script>

<div class="grid gap-5">
	<div class="grid grid-cols-2 gap-5 max-[640px]:grid-cols-1">
		<Field.Field>
			<Field.Label for="account-username">Username</Field.Label>
			<Input id="account-username" autocomplete="username" bind:value={username} />
		</Field.Field>
		<Field.Field>
			<Field.Label for="account-current">Current password</Field.Label>
			<Input
				id="account-current"
				type="password"
				autocomplete="current-password"
				bind:value={current}
			/>
		</Field.Field>
		<Field.Field>
			<Field.Label for="account-password">New password</Field.Label>
			<Input
				id="account-password"
				type="password"
				autocomplete="new-password"
				bind:value={password}
			/>
			<Field.Description>At least 10 characters.</Field.Description>
		</Field.Field>
		<Field.Field>
			<Field.Label for="account-confirm">New password again</Field.Label>
			<Input
				id="account-confirm"
				type="password"
				autocomplete="new-password"
				bind:value={confirm}
			/>
		</Field.Field>
	</div>
	<div class="flex justify-end">
		<Button onclick={save} disabled={busy || !current || !password}>
			{#if busy}<span class="spinner"></span>{/if} Change Password
		</Button>
	</div>
</div>
