<script lang="ts">
	import { EggOff, Flame, FishOff, Leaf, MilkOff, NutOff, Vegan, WheatOff } from '@lucide/svelte';
	import { toDietIcon, type DietIconKey } from '#lib/shared/camp/icons.ts';

	/** A diet group's icon, decorative: the group's name always sits beside it. */
	let { icon, size = 16 }: { icon: string; size?: number } = $props();

	const icons = {
		leaf: Leaf,
		vegan: Vegan,
		'wheat-off': WheatOff,
		'milk-off': MilkOff,
		'egg-off': EggOff,
		'nut-off': NutOff,
		'fish-off': FishOff,
		flame: Flame
	} satisfies Record<DietIconKey, unknown>;

	const Icon = $derived(icons[toDietIcon(icon)]);
</script>

<Icon {size} aria-hidden="true" class="inline-block shrink-0 align-text-bottom text-clay" />
