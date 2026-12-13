import { describe, expect, it } from 'vitest';
import {
	campSettingsFromFormData,
	parseCampSettings,
	type CampSettingsFormGroup
} from '#lib/shared/camp/settings.ts';

const veggie: CampSettingsFormGroup = { id: '3', name: 'Vegetarians', count: '6', icon: 'leaf' };
const glutenFree: CampSettingsFormGroup = { id: '', name: 'Gluten-free', count: '2', icon: '' };

describe('parseCampSettings', () => {
	it('reads the headcount and groups, keeping ids of saved groups', () => {
		expect(parseCampSettings({ headcount: '80', groups: [veggie, glutenFree] })).toEqual({
			input: {
				headcount: 80,
				groups: [
					{ id: 3, name: 'Vegetarians', count: 6, icon: 'leaf' },
					{ id: null, name: 'Gluten-free', count: 2, icon: 'leaf' }
				]
			}
		});
	});

	it('treats an id too large for the database as a new group', () => {
		const forged = { ...veggie, id: '99999999999' };
		expect(parseCampSettings({ headcount: '80', groups: [forged] })).toEqual({
			input: { headcount: 80, groups: [{ id: null, name: 'Vegetarians', count: 6, icon: 'leaf' }] }
		});
	});

	it('refuses group counts adding up to more than the headcount', () => {
		expect(parseCampSettings({ headcount: '7', groups: [veggie, glutenFree] })).toEqual({
			error: 'counts_exceed_headcount'
		});
	});

	it('accepts group counts adding up to exactly the headcount', () => {
		expect(parseCampSettings({ headcount: '8', groups: [veggie, glutenFree] })).toHaveProperty(
			'input'
		);
	});

	it('refuses duplicate names, whatever their case', () => {
		expect(
			parseCampSettings({
				headcount: '80',
				groups: [veggie, { ...glutenFree, name: 'vegetarians' }]
			})
		).toEqual({ error: 'duplicate_name' });
	});

	it('drops rows without a name', () => {
		const blank = { id: '', name: '  ', count: '', icon: '' };
		expect(parseCampSettings({ headcount: '80', groups: [blank] })).toEqual({
			input: { headcount: 80, groups: [] }
		});
	});

	it('refuses a missing or non-integer headcount and count', () => {
		expect(parseCampSettings({ headcount: '', groups: [] })).toEqual({
			error: 'headcount_invalid'
		});
		expect(parseCampSettings({ headcount: '0', groups: [] })).toEqual({
			error: 'headcount_invalid'
		});
		expect(parseCampSettings({ headcount: '8.5', groups: [] })).toEqual({
			error: 'headcount_invalid'
		});
		expect(parseCampSettings({ headcount: '80', groups: [{ ...veggie, count: '' }] })).toEqual({
			error: 'count_invalid'
		});
	});
});

describe('campSettingsFromFormData', () => {
	it('zips the repeated group fields into rows', () => {
		const data = new FormData();
		data.set('headcount', '80');
		for (const [key, value] of [
			['group_id', '3'],
			['group_name', 'Vegetarians'],
			['group_count', '6'],
			['group_icon', 'leaf'],
			['group_id', ''],
			['group_name', 'Gluten-free'],
			['group_count', '2'],
			['group_icon', '']
		]) {
			data.append(key, value);
		}
		expect(campSettingsFromFormData(data)).toEqual({
			headcount: '80',
			groups: [veggie, glutenFree]
		});
	});
});
