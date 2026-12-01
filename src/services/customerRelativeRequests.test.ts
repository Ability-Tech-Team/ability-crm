import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it } from 'vitest';
import { setApiAddresses } from '@/src/lib/apiConfig';
import api from '@/src/lib/http';
import { useProjectScopeStore } from '@/src/store/useProjectScopeStore';
import {
  acceptOwnerRelativeRequest,
  rejectOwnerRelativeRequest,
  revertAcceptOwnerRelativeRequest,
} from './customerRelativeRequests';

const done = {
  result: { message: 'OK', request_id: 7 },
  success: true,
  statusCode: 201,
};

function recordPosts(): InternalAxiosRequestConfig[] {
  setApiAddresses({ baseUrl: 'http://172.20.1.141:9999' });
  const seen: InternalAxiosRequestConfig[] = [];
  const adapter: AxiosAdapter = async (config) => {
    seen.push(config);
    return { data: done, status: 201, statusText: '', headers: {}, config };
  };
  api.defaults.adapter = adapter;
  return seen;
}

const body = (config: InternalAxiosRequestConfig | undefined) =>
  JSON.parse(String(config?.data)) as Record<string, unknown>;

afterEach(() => {
  api.defaults.adapter = undefined;
  useProjectScopeStore.setState({ projectId: null, projects: [] });
});

describe('rejectOwnerRelativeRequest', () => {
  it('sends the trimmed reason, which the owner sees', async () => {
    const seen = recordPosts();
    await rejectOwnerRelativeRequest(7, '  Not a relative of the owner  ');
    expect(seen[0]?.method).toBe('post');
    expect(seen[0]?.url).toBe('/customers/owner-relative-requests/7/reject');
    expect(body(seen[0])).toEqual({ reason: 'Not a relative of the owner' });
  });
});

describe('the project of a relative request action', () => {
  it("names the request's own project, not the header's, for the Super Admin", async () => {
    useProjectScopeStore.setState({
      projectId: 5,
      projects: [
        { id: 5, name: 'North', active: true },
        { id: 9, name: 'South', active: true },
      ],
    });
    const seen = recordPosts();
    await acceptOwnerRelativeRequest(7, 9);
    await rejectOwnerRelativeRequest(7, 'No', 9);
    await revertAcceptOwnerRelativeRequest(7, 9);
    expect(seen.map(body)).toEqual([
      { project_id: 9 },
      { reason: 'No', project_id: 9 },
      { project_id: 9 },
    ]);
  });

  it('falls back to the header project when the request has none', async () => {
    useProjectScopeStore.setState({
      projectId: 5,
      projects: [{ id: 5, name: 'North', active: true }],
    });
    const seen = recordPosts();
    await acceptOwnerRelativeRequest(7, null);
    expect(body(seen[0])).toEqual({ project_id: 5 });
  });

  it('sends no project for anyone else', async () => {
    const seen = recordPosts();
    await acceptOwnerRelativeRequest(7);
    expect(body(seen[0])).toEqual({});
  });
});
