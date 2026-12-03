const upsert = jest.fn(async (rows: unknown[]) => ({ inserted: rows.length, updated: 0 }))
jest.mock("../../repositories/balnearioRepository", () => ({ upsertBalnearioDataBatch: (rows: unknown[]) => upsert(rows) }))

import { syncBalnearioFromSheet } from "../sheetSyncService"

// a aba de 2025 tem uma coluna vazia antes dos pontos; a de 2026, não
const ABA: Record<string, string> = {
  "2025": `"","Pontos de Monitoramento ","Data","Turbidez Disco de Secchi Vertical M","Nível da agua CM ","Pluviometria ","Observação"
"","BALNEÁRIO MUNICIPAL","31/12/2025","3,4","1,11","2,5",""`,
  "2026": `"Pontos de Monitoramento ","Data","Turbidez Disco de Secchi Vertical M","Nível da agua CM ","Pluviometria ","Observação",""
"BALNEÁRIO MUNICIPAL","30/11/2026","1,1","1,4","5","interditado",""
"BALNEÁRIO MUNICIPAL","04/12/2026","","","","",""`,
}

beforeEach(() => {
  upsert.mockClear()
  process.env.BALNEARIO_TENANT_ID = "org-a"
  jest.useFakeTimers().setSystemTime(new Date("2026-12-03T12:00:00Z"))
  global.fetch = jest.fn(async (url: string) => {
    const ano = new URL(url).searchParams.get("sheet")!
    return { ok: true, text: async () => ABA[ano] ?? "<html>" }
  }) as unknown as typeof fetch
})
afterEach(() => jest.useRealTimers())

test("lê as duas abas, mesmo com a coluna a mais de 2025, e deixa de fora o dia ainda sem medida", async () => {
  expect(await syncBalnearioFromSheet()).toEqual({ inserted: 2, updated: 0 })
  expect(upsert.mock.calls[0][0]).toEqual([
    expect.objectContaining({ data: "2025-12-31", secchiVertical: "3.4", nivelAgua: "1.11", pluviometria: "2.5", observacao: null, turbidez: null, tenantId: "org-a" }),
    expect.objectContaining({ data: "2026-11-30", secchiVertical: "1.1", nivelAgua: "1.4", pluviometria: "5", observacao: "interditado" }),
  ])
})
