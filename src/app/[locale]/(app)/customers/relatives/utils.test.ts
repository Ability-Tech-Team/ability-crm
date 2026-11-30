import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/lib/projectScope', () => ({ scopedProjectId: () => undefined }));

import { buildRelativesSearch, nextStatus, relationValue } from './utils';

describe('customers/relatives utils', () => {
  it('sends the trimmed search and the chosen project only', () => {
    expect(buildRelativesSearch({ search: '  Ali  ', project_id: '7' })).toEqual({
      search: 'Ali',
      project_id: 7,
    });
    expect(buildRelativesSearch({ search: '   ', project_id: '' })).toEqual({});
    expect(buildRelativesSearch({})).toEqual({});
  });

  it('reads a blank relation as missing', () => {
    expect(relationValue('  son ')).toBe('son');
    expect(relationValue('   ')).toBeNull();
    expect(relationValue(undefined)).toBeNull();
  });

  it('switches an active relative off and an inactive one back on', () => {
    expect(nextStatus({ is_active: 1 })).toBe(0);
    expect(nextStatus({ is_active: 0 })).toBe(1);
  });
});
