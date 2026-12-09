<script lang="ts">
	import { Badge, type BadgeVariant } from '#lib/components/ui/badge/index.js';
	import type { BookingStatus, InvoiceState, PaymentState } from '#lib/types.js';

	type State = PaymentState | InvoiceState | BookingStatus;

	let { state, href }: { state: State; href?: string } = $props();

	const labels: Record<State, string> = {
		paid: 'Paid',
		'part-paid': 'Part paid',
		unpaid: 'Unpaid',
		overdue: 'Overdue',
		draft: 'Draft',
		'not-invoiced': 'Not invoiced',
		confirmed: 'Confirmed',
		tentative: 'Tentative',
		cancelled: 'Cancelled'
	};

	const tone: Partial<Record<State, BadgeVariant>> = {
		paid: 'success',
		confirmed: 'success',
		'part-paid': 'warning',
		tentative: 'warning',
		overdue: 'destructive',
		cancelled: 'destructive'
	};
</script>

<Badge {href} variant={tone[state] ?? 'outline'}>{labels[state]}</Badge>
