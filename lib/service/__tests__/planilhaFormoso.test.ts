import { leiturasDaAba } from "@/supabase/functions/_shared/planilha-formoso"

// a aba de 2025 tem uma coluna vazia antes dos pontos; a de 2026, não
const ABA_2025 = `"","Pontos de Monitoramento ","Data","Turbidez Disco de Secchi Vertical M","Nível da agua CM ","Pluviometria ","Observação"
"","BALNEÁRIO MUNICIPAL","31/12/2025","3,4","1,11","2,5",""`
const ABA_2026 = `"Pontos de Monitoramento ","Data","Turbidez Disco de Secchi Vertical M","Nível da agua CM ","Pluviometria ","Observação",""
"BALNEÁRIO MUNICIPAL","30/11/2026","1,1","1,4","5","interditado",""
"BALNEÁRIO MUNICIPAL","04/12/2026","","","","",""`

describe("a planilha do Formoso", () => {
  it("acha a data em cada linha, mesmo com a coluna a mais de 2025", () => {
    expect(leiturasDaAba(ABA_2025, 2025)).toEqual([
      { data: "2025-12-31", mes: "dezembro", local: "Balneário Municipal", secchi_vertical: 3.4, nivel_agua: 1.11, pluviometria: 2.5, observacao: null },
    ])
  })

  it("deixa de fora o dia ainda sem medida e guarda a observação", () => {
    expect(leiturasDaAba(ABA_2026, 2026)).toEqual([
      { data: "2026-11-30", mes: "novembro", local: "Balneário Municipal", secchi_vertical: 1.1, nivel_agua: 1.4, pluviometria: 5, observacao: "interditado" },
    ])
  })

  it("aba que não existe: o Google devolve outra, e as linhas de outro ano não entram", () => {
    expect(leiturasDaAba(ABA_2026, 2021)).toEqual([])
    expect(leiturasDaAba("<html>login</html>", 2026)).toEqual([])
  })

  it("célula fora do que a coluna guarda vira vazia, para não travar o ano", () => {
    const aba = `"Pontos","Data","Secchi","Nível","Pluviometria","Obs"\n"BALNEÁRIO MUNICIPAL","02/01/2026","3,2","1,1","1500",""`
    expect(leiturasDaAba(aba, 2026)[0]).toMatchObject({ secchi_vertical: 3.2, pluviometria: null })
  })
})
