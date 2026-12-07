/**
 * Testes para app/api/map/layers/route.ts — task 2.4
 *
 * Verifica que a rota:
 * - Retorna 401 quando não autenticado
 * - Retorna 401 quando usuário não tem sessão
 * - Chama getAllLayers com o tenantId correto quando autenticado
 */

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }));
jest.mock("@/db", () => ({ db: { execute: jest.fn().mockResolvedValue({ rows: [] }), select: jest.fn() } }));
jest.mock("@/lib/api/require-region", () => ({ getAccessibleRegionIdsForUser: jest.fn().mockResolvedValue([11]) }));
jest.mock("@/lib/service/layerService", () => ({
  getAllLayers: jest.fn().mockResolvedValue([]),
  resolveRecorte: jest.fn(),
}));

import { db } from "@/db";
import { createClient } from "@/lib/supabase/server";
import * as layerService from "@/lib/service/layerService";
import { GET } from "../route";
import { NextRequest } from "next/server";

const TENANT = "real-1111-1111-1111-111111111111";

function makeRequest(params: Record<string, string> = {}) {
  const url = new URL("http://localhost/api/map/layers");
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  return new NextRequest(url);
}

function mockUser(user: any) {
  (db.execute as jest.Mock).mockResolvedValue({ rows: user?.app_metadata?.tenant_id ? [{ tenant_id: user.app_metadata.tenant_id }] : [] });
  (createClient as jest.Mock).mockResolvedValue({
    auth: {
      getUser: jest.fn().mockResolvedValue({ data: { user }, error: null }),
    },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("GET /api/map/layers", () => {
  it("retorna 401 quando não autenticado", async () => {
    mockUser(null);

    const res = await GET(makeRequest());

    expect(res.status).toBe(401);
    expect(layerService.getAllLayers).not.toHaveBeenCalled();
  });

  it("chama getAllLayers com o tenant do JWT", async () => {
    mockUser({ id: "u1", email: "a@b.com", app_metadata: { tenant_id: TENANT } });

    await GET(makeRequest());

    expect(layerService.getAllLayers).toHaveBeenCalled();
    const [tenantId] = (layerService.getAllLayers as jest.Mock).mock.calls[0];
    expect(tenantId).toBe(TENANT);
  });

  it("retorna 403 quando usuário sem tenant resolvível (ADR 0010: sem fallback SEED)", async () => {
    mockUser({ id: "u1", email: "a@b.com", app_metadata: {} });

    const res = await GET(makeRequest());

    expect(res.status).toBe(403);
    expect(layerService.getAllLayers).not.toHaveBeenCalled();
  });

  it("passa startDate e endDate para getAllLayers", async () => {
    mockUser({ id: "u1", email: "a@b.com", app_metadata: { tenant_id: TENANT } });

    await GET(makeRequest({ startDate: "2024-01-01", endDate: "2024-12-31" }));

    const [, startDate, endDate] = (layerService.getAllLayers as jest.Mock).mock.calls[0];
    expect(startDate).toBeInstanceOf(Date);
    expect(endDate).toBeInstanceOf(Date);
  });

  describe("recorte (filtro Onde)", () => {
    beforeEach(() => mockUser({ id: "u1", email: "a@b.com", app_metadata: { tenant_id: TENANT } }));

    it("sem recorte, não filtra", async () => {
      await GET(makeRequest());
      expect(layerService.resolveRecorte).not.toHaveBeenCalled();
      expect((layerService.getAllLayers as jest.Mock).mock.calls[0][7]).toBeUndefined();
    });

    it("recorte válido da organização: passa o id da camada-recorte", async () => {
      (layerService.resolveRecorte as jest.Mock).mockResolvedValue({ id: 42, name: "Bacia do Rio da Prata" });
      await GET(makeRequest({ recorte: "bacia-rio-da-prata" }));
      expect(layerService.resolveRecorte).toHaveBeenCalledWith("bacia-rio-da-prata", TENANT);
      expect((layerService.getAllLayers as jest.Mock).mock.calls[0][7]).toBe(42);
    });

    it("recorte que não existe para a pessoa: 400, e não mostra a região toda calado", async () => {
      (layerService.resolveRecorte as jest.Mock).mockResolvedValue(null);
      const res = await GET(makeRequest({ recorte: "de-outra-org" }));
      expect(res.status).toBe(400);
      expect(layerService.getAllLayers).not.toHaveBeenCalled();
    });

    it("valor que não é nome de camada: 400 antes de qualquer consulta", async () => {
      const res = await GET(makeRequest({ recorte: "x'; drop" }));
      expect(res.status).toBe(400);
      expect(layerService.resolveRecorte).not.toHaveBeenCalled();
    });
  });
});
