// A calibração da previsão do turvamento do Formoso (lib/tela/turvamento.ts): relê a planilha do Balneário Municipal inteira (a
// mesma que o formoso-sync lê, pública) e conta, em cada faixa da chuva que pesa, quantas medidas deram água turva. Os números
// vão para FAIXAS em lib/tela/turvamento.ts. Diz também quanto a regra acerta, olhando para trás com a chuva que de fato caiu.
//
//   npx tsx scripts/calibrar-turvamento.ts
//
// Não grava nada: só lê a planilha e escreve o resultado no terminal.

import { PRIMEIRO_ANO_FORMOSO, abaDoAno, leiturasDaAba, type LeituraFormoso } from "../supabase/functions/_shared/planilha-formoso"
import { DIAS_QUE_CONTAM, FAIXAS, TURVA_M, chuvaQuePesa, faixaDaChuva, vezes } from "../lib/tela/turvamento"

const DIA_MS = 86_400_000
const diaAntes = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) - n * DIA_MS).toISOString().slice(0, 10)

async function main() {
  const leituras: LeituraFormoso[] = []
  for (let ano = PRIMEIRO_ANO_FORMOSO; ano <= new Date().getFullYear(); ano++) {
    const res = await fetch(abaDoAno(ano))
    if (!res.ok) throw new Error(`planilha ${ano}: ${res.status}`)
    leituras.push(...leiturasDaAba(await res.text(), ano))
  }
  // a mesma limpeza da tela (lerFormosoTela): transparência fora de (0, 10] m é erro de digitação
  const porDia = new Map(leituras.map((l) => [l.data, l]))
  const transparencia = (l: LeituraFormoso | undefined) => (l?.secchi_vertical != null && l.secchi_vertical > 0 && l.secchi_vertical <= 10 ? l.secchi_vertical : null)
  const chuva = (l: LeituraFormoso | undefined) => (l?.pluviometria != null && l.pluviometria >= 0 ? l.pluviometria : null)

  const contas = FAIXAS.map(() => ({ turvas: 0, medidas: 0 }))
  let pegos = 0, turvos = 0, alarmes = 0, alarmesCertos = 0
  const dias = [...porDia.keys()].sort()
  for (const d of dias) {
    const s = transparencia(porDia.get(d))
    const chuvas = Array.from({ length: DIAS_QUE_CONTAM }, (_, i) => chuva(porDia.get(diaAntes(d, i))))
    // só a medida com a chuva de todos os dias que contam anotada entra na conta
    if (s == null || chuvas.some((c) => c == null)) continue
    const faixa = faixaDaChuva(chuvaQuePesa(chuvas))
    const i = FAIXAS.indexOf(faixa)
    const turva = s < TURVA_M
    contas[i].medidas++
    if (turva) contas[i].turvas++
    // a regra da tela: alto, ou ontem já turva (o médio no mínimo); o alarme é o médio ou o alto
    const ontem = transparencia(porDia.get(diaAntes(d, 1)))
    const alarme = faixa.risco !== "baixo" || (ontem != null && ontem < TURVA_M)
    if (turva) turvos++
    if (turva && alarme) pegos++
    if (alarme) alarmes++
    if (alarme && turva) alarmesCertos++
  }
  console.log(`planilha: ${dias[0]} a ${dias[dias.length - 1]}, ${dias.length} dias\n`)
  console.log("FAIXAS (cole em lib/tela/turvamento.ts):")
  FAIXAS.forEach((f, i) => {
    const c = contas[i]
    console.log(`  { ate: ${f.ate === Infinity ? "Infinity" : f.ate}, risco: "${f.risco}", turvas: ${c.turvas}, medidas: ${c.medidas} },   // turvou ${vezes(c.turvas, c.medidas)} (${((100 * c.turvas) / Math.max(1, c.medidas)).toFixed(0)}%)`)
  })
  console.log(`\nolhando para trás: ${pegos} de ${turvos} dias turvos tiveram aviso (médio ou alto); ${alarmesCertos} de ${alarmes} avisos foram de água turva`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
