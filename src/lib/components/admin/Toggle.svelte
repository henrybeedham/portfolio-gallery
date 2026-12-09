<script lang="ts">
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
</script>

<label class="toggle" class:disabled>
	<input type="checkbox" {name} bind:checked {disabled} onchange={() => onchange?.(checked)} />
	<span class="track" aria-hidden="true"><span class="thumb"></span></span>
	<span class="text">
		<span class="toggle-label">{label}</span>
		{#if description}<span class="description">{description}</span>{/if}
	</span>
</label>

<style>
	.toggle {
		display: flex;
		align-items: flex-start;
		gap: 0.85rem;
		cursor: pointer;
	}

	.toggle.disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	input {
		position: absolute;
		opacity: 0;
		width: 1px;
		height: 1px;
	}

	/*
	 * An Apple-style switch (toggles.md): a capsule that fills with colour when on, and a round white
	 * knob that slides across, stretching a little while it's pressed. Always a capsule, whatever the
	 * corner rounding, like spinners and avatars. On is the theme's highlight, or its green success
	 * colour in monochrome themes, whose ink would leave the white knob nearly invisible in dark mode.
	 */
	.track {
		--on: var(--highlight, var(--success));
		position: relative;
		flex: none;
		width: 51px;
		height: 31px;
		/* Centre the 31px switch on the label's first line. */
		margin-top: -3px;
		border-radius: 31px;
		background: color-mix(in srgb, var(--text) 16%, transparent);
		transition: background-color 0.3s var(--ease);
	}

	.thumb {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 27px;
		height: 27px;
		border-radius: 27px;
		background: #fff;
		box-shadow:
			0 0 0 0.5px rgba(0, 0, 0, 0.06),
			0 3px 8px rgba(0, 0, 0, 0.15),
			0 1px 1px rgba(0, 0, 0, 0.16);
		transition:
			transform 0.3s var(--ease),
			width 0.2s var(--ease);
	}

	.toggle:not(.disabled):active .thumb {
		width: 33px;
	}

	input:checked + .track {
		background: var(--on);
	}

	input:checked + .track .thumb {
		transform: translateX(20px);
	}

	.toggle:not(.disabled):active input:checked + .track .thumb {
		transform: translateX(14px);
	}

	input:focus-visible + .track {
		outline: 2px solid var(--on);
		outline-offset: 2px;
	}

	@media (prefers-contrast: more) {
		.track {
			box-shadow: inset 0 0 0 1px var(--border-strong);
		}
	}

	.text {
		display: grid;
		gap: 0.15rem;
	}

	.toggle-label {
		font-size: 0.92rem;
	}

	.description {
		font-size: 0.8rem;
		color: var(--text-subtle);
		line-height: 1.45;
	}
</style>
