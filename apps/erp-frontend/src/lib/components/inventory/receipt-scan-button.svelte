<script module lang="ts">
	export type ScannedReceipt = {
		image: string;
		reference: string;
		receiptTotal: number | null;
		items: Array<{ rawName: string; productId: string | null; quantity: number; unitCost: number }>;
	};
</script>

<script lang="ts">
	import CameraIcon from "@lucide/svelte/icons/camera";
	import Loader2Icon from "@lucide/svelte/icons/loader-2";
	import { Button } from "$lib/components/ui/button/index.js";

	// Reads the invoice photo and hands the rows over to the purchase form, where they are reviewed.
	let { onscan, onerror }: { onscan: (receipt: ScannedReceipt) => void; onerror: (message: string) => void } = $props();

	let fileInput = $state<HTMLInputElement | null>(null);
	let reading = $state(false);

	/** JPEG at a readable size: phone photos are too heavy to send as they are. */
	async function compress(file: File, maxDim = 2400): Promise<string> {
		const url = URL.createObjectURL(file);
		const img = new Image();
		img.src = url;
		try {
			await img.decode();
		} catch {
			throw new Error("No se pudo abrir la foto. Probá sacarla de nuevo.");
		} finally {
			URL.revokeObjectURL(url);
		}
		const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
		const canvas = document.createElement("canvas");
		canvas.width = Math.round(img.width * scale);
		canvas.height = Math.round(img.height * scale);
		canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
		return canvas.toDataURL("image/jpeg", 0.9);
	}

	async function read(file: File | undefined) {
		if (!file) return;
		reading = true;
		onerror("");
		try {
			const image = await compress(file);
			const res = await fetch("/api/inventory/scan-receipt", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ imageBase64: image, mimeType: "image/jpeg" })
			});
			const json = await res.json().catch(() => ({}));
			if (!res.ok || json.error) throw new Error(json.error || "No se pudo leer la foto. Probá de nuevo.");
			if (!json.items?.length) throw new Error("No encontramos productos en la foto. Probá con más luz y la factura entera.");
			onscan({ image, reference: json.reference, receiptTotal: json.receiptTotal, items: json.items });
		} catch (err) {
			onerror(err instanceof TypeError ? "No hay conexión. Revisá internet y probá de nuevo." : (err as Error).message);
		} finally {
			reading = false;
			if (fileInput) fileInput.value = "";
		}
	}
</script>

<input
	type="file"
	accept="image/*"
	class="hidden"
	aria-label="Foto de la factura"
	bind:this={fileInput}
	onchange={(e) => read(e.currentTarget.files?.[0])}
/>
<Button type="button" variant="outline" class="h-11" disabled={reading} onclick={() => fileInput?.click()}>
	{#if reading}
		<Loader2Icon class="mr-2 size-4 animate-spin" /> Leyendo la factura...
	{:else}
		<CameraIcon class="mr-2 size-4" /> Foto de la factura
	{/if}
</Button>
