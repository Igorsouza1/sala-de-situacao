jest.mock('@/lib/api/scope', () => ({ resolveScope: jest.fn() }));
jest.mock('@/lib/api/open-region', () => ({ readOpenRegionId: jest.fn() }));
jest.mock('@/lib/repositories/regionListRepository', () => ({ listAccessibleRegions: jest.fn() }));
jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => { throw new Error('NOT_FOUND'); }),
  redirect: jest.fn(() => { throw new Error('REDIRECT'); }),
}));
jest.mock('@/app/protected/client-page', () => ({ __esModule: true, default: () => null }));

import Page from './page';
import { resolveScope } from '@/lib/api/scope';
import { notFound, redirect } from 'next/navigation';
import { readOpenRegionId } from '@/lib/api/open-region';
import { listAccessibleRegions } from '@/lib/repositories/regionListRepository';

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(resolveScope).mockResolvedValue({
    user: { id: 'user-a' }, tenantId: 'org-a', regiaoId: 11, response: null,
  } as never);
  jest.mocked(readOpenRegionId).mockResolvedValue(null);
  jest.mocked(listAccessibleRegions).mockResolvedValue([{ id: 11 }, { id: 12 }] as never);
});

it('blocks a user who changes the URL to an unassigned region', async () => {
  jest.mocked(resolveScope).mockResolvedValue({
    user: null, tenantId: null, regiaoId: null, response: new Response(null, { status: 403 }),
  });
  await expect(Page({ searchParams: Promise.resolve({ regiao_id: '22' }) })).rejects.toThrow('NOT_FOUND');
  expect(resolveScope).toHaveBeenCalledWith({ regiaoId: 22 });
  expect(notFound).toHaveBeenCalled();
});

it('does not render the map when the account has no regional grants', async () => {
  jest.mocked(resolveScope).mockResolvedValue({
    user: null, tenantId: null, regiaoId: null, response: new Response(null, { status: 403 }),
  });
  await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow('NOT_FOUND');
  expect(resolveScope).toHaveBeenCalledWith({ regiaoId: null });
});

it('does not render a malformed or duplicate region ID', async () => {
  for (const raw of ['11oops', ['11', '22'], '0', '9007199254740992']) {
    await expect(Page({ searchParams: Promise.resolve({ regiao_id: raw }) })).rejects.toThrow('NOT_FOUND');
  }
  expect(resolveScope).not.toHaveBeenCalled();
});

it('renders an authorized region', async () => {
  const selected = await Page({ searchParams: Promise.resolve({ regiao_id: '11' }) });
  expect(resolveScope).toHaveBeenCalledWith({ regiaoId: 11 });
  expect(selected.props.children.props.regiaoId).toBe(11);
});

// Sem região no endereço o mapa pedia os dados sem região, e a dona da Organização (papel sem região fixa) recebia 400 em tudo.
describe('without a region in the URL', () => {
  it('opens the region of the role', async () => {
    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow('REDIRECT');
    expect(resolveScope).toHaveBeenCalledWith({ regiaoId: null });
    expect(redirect).toHaveBeenCalledWith('/protected?regiao_id=11');
  });

  it('opens the first region of an owner, whose role has no region', async () => {
    jest.mocked(resolveScope).mockResolvedValue({
      user: { id: 'owner' }, tenantId: 'org-a', regiaoId: null, response: null,
    } as never);
    jest.mocked(listAccessibleRegions).mockResolvedValue([{ id: 7 }, { id: 9 }] as never);
    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow('REDIRECT');
    expect(redirect).toHaveBeenCalledWith('/protected?regiao_id=7');
  });

  it('goes back to the region opened last, when the person can still see it', async () => {
    jest.mocked(readOpenRegionId).mockResolvedValue(12);
    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow('REDIRECT');
    expect(redirect).toHaveBeenCalledWith('/protected?regiao_id=12');

    jest.mocked(readOpenRegionId).mockResolvedValue(99);
    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow('REDIRECT');
    expect(redirect).toHaveBeenLastCalledWith('/protected?regiao_id=11');
  });

  it('keeps the other parameters of the address', async () => {
    await expect(Page({ searchParams: Promise.resolve({ camada: 'acoes' }) })).rejects.toThrow('REDIRECT');
    expect(redirect).toHaveBeenCalledWith('/protected?camada=acoes&regiao_id=11');
  });

  it('renders the map as before when there is no region to open', async () => {
    jest.mocked(resolveScope).mockResolvedValue({
      user: { id: 'owner' }, tenantId: 'org-a', regiaoId: null, response: null,
    } as never);
    jest.mocked(listAccessibleRegions).mockResolvedValue([]);
    const page = await Page({ searchParams: Promise.resolve({}) });
    expect(page.props.children.props.regiaoId).toBeUndefined();
  });
});

it('sends an unauthenticated visitor to sign-in', async () => {
  jest.mocked(resolveScope).mockResolvedValue({
    user: null, tenantId: null, regiaoId: null, response: new Response(null, { status: 401 }),
  });
  await expect(Page({ searchParams: Promise.resolve({ regiao_id: '11' }) })).rejects.toThrow('REDIRECT');
  expect(redirect).toHaveBeenCalledWith('/sign-in');
});
