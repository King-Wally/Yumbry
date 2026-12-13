<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { Salad, Users } from '@lucide/svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Card from '#lib/components/ui/Card.svelte';
	import CardHeader from '#lib/components/ui/CardHeader.svelte';
	import PageHeader from '#lib/components/ui/PageHeader.svelte';
	import ReorderableListEditor from '#lib/components/ui/ReorderableListEditor.svelte';
	import { DEFAULT_DIET_ICON, DIET_ICONS, type DietIconKey } from '#lib/shared/camp/icons.ts';
	import type { CampSettingsFormValues } from '#lib/shared/camp/settings.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const input =
		'min-h-11 rounded-md border border-stone-300 px-3 py-2 text-base focus:border-clay focus:outline-none';

	const iconLabels: Record<DietIconKey, () => string> = {
		leaf: m.camp_icon_leaf,
		vegan: m.camp_icon_vegan,
		'wheat-off': m.camp_icon_wheat_off,
		'milk-off': m.camp_icon_milk_off,
		'egg-off': m.camp_icon_egg_off,
		'nut-off': m.camp_icon_nut_off,
		'fish-off': m.camp_icon_fish_off,
		flame: m.camp_icon_flame
	};

	let nextKey = 0;
	const keyed = <T extends object>(item: T) => ({ ...item, key: nextKey++ });

	function savedValues(): CampSettingsFormValues {
		return {
			headcount: data.settings.headcount === null ? '' : String(data.settings.headcount),
			groups: data.settings.dietGroups.map((group) => ({
				id: String(group.id),
				name: group.name,
				count: String(group.count),
				icon: group.icon
			}))
		};
	}

	// After a refused submit made before hydration, start from what was submitted.
	const start = untrack(() => form?.values ?? savedValues());
	let headcount = $state(start.headcount);
	let groups = $state(start.groups.map(keyed));
	let saving = $state(false);
</script>

<div class="mx-auto max-w-settings">
	<PageHeader backHref="/planner" title={m.camp_settings_title()} class="mb-4" />

	<form
		method="POST"
		action="?/save"
		class="flex flex-col gap-6"
		use:enhance={() => {
			saving = true;
			return async ({ result, update }) => {
				saving = false;
				await update({ reset: false });
				// New groups now have ids; without them the next save would recreate them. Rows keep
				// their keys, so they don't animate in again.
				if (result.type === 'success') {
					const saved = savedValues();
					headcount = saved.headcount;
					groups = saved.groups.map((group, i) => ({ ...group, key: groups[i]?.key ?? nextKey++ }));
				}
			};
		}}
	>
		<Card>
			<CardHeader
				title={m.camp_settings_headcount_title()}
				description={m.camp_settings_headcount_description()}
			>
				{#snippet icon()}<Users size={20} strokeWidth={2} />{/snippet}
			</CardHeader>
			<label class="block text-sm font-medium text-stone-700">
				{m.camp_settings_headcount_label()}
				<input
					type="text"
					inputmode="numeric"
					name="headcount"
					required
					bind:value={headcount}
					defaultValue={untrack(() => headcount)}
					class="{input} mt-1.5 block w-32"
				/>
			</label>
		</Card>

		<Card>
			<CardHeader
				title={m.camp_settings_groups_title()}
				description={m.camp_settings_groups_description()}
			>
				{#snippet icon()}<Salad size={20} strokeWidth={2} />{/snippet}
			</CardHeader>
			<ReorderableListEditor
				bind:items={groups}
				label={m.camp_settings_groups_label()}
				addLabel={m.camp_settings_groups_add()}
				dragHandleLabel={m.camp_settings_groups_drag_handle()}
				removeLabel={(i) => m.camp_settings_groups_remove({ number: i + 1 })}
				createItem={() => keyed({ id: '', name: '', count: '', icon: DEFAULT_DIET_ICON })}
			>
				{#snippet row(group, index)}
					<div class="flex flex-1 flex-wrap gap-2">
						<input type="hidden" name="group_id" value={group.id} />
						<input
							type="text"
							name="group_name"
							bind:value={group.name}
							defaultValue={untrack(() => group.name)}
							aria-label={m.camp_settings_group_name({ number: index + 1 })}
							placeholder={m.camp_settings_group_name_placeholder()}
							class="{input} min-w-0 flex-1 basis-40"
						/>
						<select
							name="group_icon"
							bind:value={group.icon}
							aria-label={m.camp_settings_group_icon({ number: index + 1 })}
							class={input}
						>
							{#each DIET_ICONS as key (key)}
								<option value={key} selected={key === group.icon}>{iconLabels[key]()}</option>
							{/each}
						</select>
						<input
							type="text"
							inputmode="numeric"
							name="group_count"
							bind:value={group.count}
							defaultValue={untrack(() => group.count)}
							aria-label={m.camp_settings_group_count({ number: index + 1 })}
							placeholder={m.camp_settings_group_count_placeholder()}
							class="{input} w-24"
						/>
					</div>
				{/snippet}
			</ReorderableListEditor>
		</Card>

		<div class="flex flex-wrap items-center gap-4">
			<Button type="submit" loading={saving} loadingLabel={m.camp_settings_saving()}>
				{m.camp_settings_save()}
			</Button>
			{#if form?.error}
				<p role="alert" class="text-[13px] text-red-600">{form.error}</p>
			{:else if form?.saved}
				<p class="text-[13px] text-green-700">{m.camp_settings_saved()}</p>
			{/if}
		</div>
	</form>
</div>
