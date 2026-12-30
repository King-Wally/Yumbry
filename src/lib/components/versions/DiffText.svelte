<script lang="ts">
	import type { Segment } from '#lib/shared/recipe/diff.ts';

	interface Props {
		segments: Segment[];
		/** The highlight's background; the version history's is bright on purpose. */
		markClass?: string;
	}

	let { segments, markClass = 'bg-yellow-300' }: Props = $props();
</script>

{#each segments as segment, index (index)}{#if segment.changed}<mark
			class={['rounded-[3px] text-inherit', markClass]}
		>
			{segment.text}
		</mark>{:else}<span>{segment.text}</span>{/if}{/each}
