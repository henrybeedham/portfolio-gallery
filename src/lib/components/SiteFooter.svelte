<script lang="ts">
	import { copyrightText } from '#lib/utils.js';
	import { Button } from '#lib/components/ui/button/index.js';

	let {
		copyright,
		title,
		isAdmin = false
	}: { copyright: string; title: string; isAdmin?: boolean } = $props();
</script>

<footer class="mt-[clamp(4rem,10vw,8rem)] border-t">
	<div
		class="container flex flex-wrap items-center justify-between gap-4 py-9 text-[0.8rem] text-muted-foreground"
	>
		<p>{copyrightText(copyright, title)}</p>
		<Button href={isAdmin ? '/admin' : '/admin/login'} variant="link" class="text-[0.6875rem]">
			{isAdmin ? 'Dashboard' : 'Admin'}
		</Button>
	</div>
</footer>
