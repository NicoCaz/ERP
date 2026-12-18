<script module lang="ts">
	import type { SubmitFunction } from "@sveltejs/kit";

	export class FormConfirmation {
		submitting = $state(false);
		description = $state("");
		private resolve?: (accepted: boolean) => void;

		answer = (accepted: boolean) => {
			this.description = "";
			this.resolve?.(accepted);
			this.resolve = undefined;
		};

		submit(message: string | ((data: FormData) => string), restore?: () => void): SubmitFunction {
			return async ({ formData, cancel }) => {
				if (this.submitting) return cancel();
				this.submitting = true;
				this.description = typeof message === "string" ? message : message(formData);
				if (this.description && !(await new Promise<boolean>((resolve) => (this.resolve = resolve)))) {
					restore?.();
					this.submitting = false;
					return cancel();
				}
				return async ({ result, update }) => {
					try {
						await update({ reset: !restore });
						if (result.type === "failure") restore?.();
					} finally {
						this.submitting = false;
					}
				};
			};
		}
	}
</script>

<script lang="ts">
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { Button } from "$lib/components/ui/button/index.js";

	let {
		open, title, description, confirmLabel = "Confirmar", cancelLabel = "Cancelar",
		variant = "destructive", loading = false, onconfirm, oncancel
	}: {
		open: boolean;
		title: string;
		description: string;
		confirmLabel?: string;
		cancelLabel?: string;
		variant?: "default" | "destructive";
		loading?: boolean;
		onconfirm: () => void;
		oncancel: () => void;
	} = $props();
</script>

<Dialog.Root {open} onOpenChange={(next) => { if (!next && !loading) oncancel(); }}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description>{description}</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button type="button" variant="outline" disabled={loading} onclick={oncancel}>{cancelLabel}</Button>
			<Button type="button" {variant} disabled={loading} onclick={onconfirm}>{confirmLabel}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
