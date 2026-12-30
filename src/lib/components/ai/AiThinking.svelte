<script lang="ts">
	/** What the AI is busy with, shimmering, with three dots. Put it in a `role="status"` element that
	 * stays while the text changes. Styled by `.ai-thinking` in layout.css. */
	let { text }: { text: string } = $props();
</script>

<!-- Keyed, so each text fades in. -->
{#key text}
	<span class="ai-thinking">
		<span class="ai-thinking-text">{text}</span>
		<span class="ai-thinking-dots" aria-hidden="true">
			<span class="ai-thinking-dot"></span>
			<span class="ai-thinking-dot"></span>
			<span class="ai-thinking-dot"></span>
		</span>
	</span>
{/key}
