<script lang="ts">
	import '../app.css';
	let { children } = $props();

	const numberInput = (target: EventTarget | null) =>
		target instanceof HTMLInputElement && target.type === 'number' ? target : null;
</script>

<!--
	App-wide number input behavior:
	- focus selects the current value, so typing replaces a default (typing 5 over 1 gives 5, not 15);
	  deferred so a mouse click does not clear the selection right after focus.
	- the mouse wheel over a focused number input no longer changes its value by accident.
-->
<svelte:document
	onfocusin={(e) => {
		const el = numberInput(e.target);
		if (el) setTimeout(() => document.activeElement === el && el.select());
	}}
	onwheel={(e) => {
		const el = numberInput(e.target);
		if (el && el === document.activeElement) el.blur();
	}}
/>

{@render children()}
