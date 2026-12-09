<script lang="ts">
	import { copyrightText } from '#lib/utils.js';
	import { Button } from '#lib/components/ui/button/index.js';

	let {
		copyright,
		title,
		isAdmin = false
	}: { copyright: string; title: string; isAdmin?: boolean } = $props();
</script>

<footer class="footer">
	<div class="inner container">
		<p>{copyrightText(copyright, title)}</p>
		<Button href={isAdmin ? '/admin' : '/admin/login'} variant="link" class="text-[0.6875rem]">
			{isAdmin ? 'Dashboard' : 'Admin'}
		</Button>
	</div>
</footer>

<style>
	.footer {
		border-top: 1px solid var(--border);
		margin-top: clamp(4rem, 10vw, 8rem);
	}

	.inner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding-block: 2.25rem;
		font-size: 0.8rem;
		color: var(--text-muted);
	}
</style>
