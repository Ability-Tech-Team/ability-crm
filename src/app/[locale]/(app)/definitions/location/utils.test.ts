import { describe, expect, it } from 'vitest';
import type { LocationDropdownOption } from '@/src/types/dropdowns';
import { buildLocationPayload, getLocationInitialValues } from './utils';

const values = {
  en_name: 'Tower A',
  ar_name: 'برج أ',
  location_type_id: '4',
  location_code: '',
  is_active: '1',
  sub_project_id: '12',
};

describe('location payload', () => {
  it('names the sub-project for a root only', () => {
    expect(buildLocationPayload(values, { isRoot: true })).toEqual({
      en_name: 'Tower A',
      ar_name: 'برج أ',
      location_type_id: 4,
      is_active: 1,
      sub_project_id: 12,
    });
    // A sub-location is in its parent's sub-project.
    expect(buildLocationPayload(values)).not.toHaveProperty('sub_project_id');
    // Left empty, the API places a new root in the default sub-project.
    expect(
      buildLocationPayload({ ...values, sub_project_id: '' }, { isRoot: true }),
    ).not.toHaveProperty('sub_project_id');
  });

  it('starts a new root in the sub-project the list shows, an edited one in its own', () => {
    expect(getLocationInitialValues(null, '12').sub_project_id).toBe('12');
    const root = {
      id: 1,
      name: 'Tower A',
      parent_location_id: null,
      sub_project_id: 15,
      children: [],
    } as LocationDropdownOption;
    expect(getLocationInitialValues(root, '12').sub_project_id).toBe('15');
    // Stored before locations had a sub-project: the default one's, left empty.
    expect(
      getLocationInitialValues({ ...root, sub_project_id: null }).sub_project_id,
    ).toBe('');
  });
});
