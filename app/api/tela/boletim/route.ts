import { apiError, apiSuccess } from '@/lib/api/responses'
import { resolveEnvironmentalReadScope } from '@/lib/api/environmental-read-scope'
import { lerAcoesTela, lerAlertasTela, lerAreaTela, lerClimaTela, lerEstacoesTela, lerFocosTela, lerFormosoTela, lerImoveisTela, lerLinhasDosRios, lerNuvensTela, lerRiosTela, lerUnidadesTela, lerVizinhosTela } from '@/lib/repositories/telaRepository'
import { buscarPrevisao } from '@/lib/tela/previsao'
import { type AcaoTela, alertaDoMes, type DadosTela, EstacaoClima, NuvensTela, PrevisaoTela, UnidadeTela } from '@/lib/tela/boletim'
import type { FormosoTela, LinhaDeRio, TelemetriaRio } from '@/lib/tela/rios'
import type { MargensTela } from '@/lib/tela/margens'
import margensDeBonito from '@/lib/tela/dados/margens.json'

// GET /api/tela/boletim?regiao_id=N — tudo o que a tela (TV) mostra, numa resposta só: só a área do município da região. A TV monta as frases e as cenas
// com a mesma regra pura (lib/tela/boletim.ts), para o "há 3 dias" andar com o relógio entre uma busca e outra.
// A previsão (Open-Meteo) é de fora: se falhar, o resto vai assim mesmo. As estações de tempo (Weather Underground) e as nuvens do
// satélite NÃO são buscadas aqui: as funções do Supabase (tela-clima-sync, tela-nuvens-sync, migration 0018) deixam prontas no
// banco, no ritmo que cabe na cota, e a rota só lê. Nenhuma TV e nenhum servidor gastam a cota do Weather Underground.
export async function GET(request: Request) {
  if (!new URL(request.url).searchParams.has('regiao_id')) return apiError('Informe a região.', 400)
  const scope = await resolveEnvironmentalReadScope(request)
  if (scope.response) return scope.response
  const regiaoId = scope.regionFilter as number

  try {
    const regiao = await lerAreaTela(regiaoId)
    if (!regiao) return apiError('Região não encontrada.', 404)

    let [focos, imoveis, alertas, estacoes, previsao, clima, nuvens, vizinhos, unidades, rios, linhasDosRios, acoes, formoso] = await Promise.all([
      lerFocosTela(regiaoId),
      // os imóveis completam as cenas dos focos e do desmatamento: com erro, elas mostram o que aconteceu sem eles e o resto vai
      lerImoveisTela(regiaoId).catch((error): { imoveis: []; focosDesde: null; desmatamentoDesde: null } => {
        console.error('Imóveis com focos e alertas indisponíveis:', error)
        return { imoveis: [], focosDesde: null, desmatamentoDesde: null }
      }),
      lerAlertasTela(regiaoId),
      lerEstacoesTela(regiaoId, regiao.organizationId),
      buscarPrevisao(regiao.centro[0], regiao.centro[1]).catch((error): PrevisaoTela | null => {
        console.error('Previsão do tempo indisponível:', error)
        return null
      }),
      // o tempo é parte da cena da chuva, não da TV: com erro, a cena usa a estimativa do modelo e o resto vai
      lerClimaTela(regiaoId).catch((error): EstacaoClima[] => {
        console.error('Estações de tempo indisponíveis:', error)
        return []
      }),
      lerNuvensTela(regiaoId).catch((error): NuvensTela | null => {
        console.error('Nuvens do satélite indisponíveis:', error)
        return null
      }),
      // o entorno é só contexto: sem a tabela (migration 0016) ou com erro, o mapa fica sem os vizinhos e o resto vai
      lerVizinhosTela(regiaoId).catch((error): null => {
        console.error('Municípios vizinhos indisponíveis:', error)
        return null
      }),
      // as unidades de conservação também são fundo: sem a camada (migration 0017) ou com erro, o mapa fica sem elas
      lerUnidadesTela(regiaoId).catch((error): UnidadeTela[] => {
        console.error('Unidades de conservação indisponíveis:', error)
        return []
      }),
      // o nível dos rios é parte da cena dos rios: sem a tabela (migration 0021) ou com erro, a cena fica só com as coletas
      lerRiosTela().catch((error): TelemetriaRio[] => {
        console.error('Nível dos rios indisponível:', error)
        return []
      }),
      // as linhas dos rios só acendem o rio da vez: sem a camada (migration 0020), a cena aproxima o ponto sem acender a linha
      lerLinhasDosRios(regiaoId).catch((error): LinhaDeRio[] => {
        console.error('Linhas dos rios indisponíveis:', error)
        return []
      }),
      // as ações para o secretário têm as cenas delas: sem a tabela (migration 0023) ou com erro, a volta fica sem elas e o resto vai
      lerAcoesTela(regiaoId).catch((error): AcaoTela[] => {
        console.error('Ações da tela indisponíveis:', error)
        return []
      }),
      // o Formoso dia a dia completa o ponto do balneário: com erro, ele fica com a última coleta, como antes
      lerFormosoTela(regiao.organizationId).catch((error): FormosoTela | null => {
        console.error('Formoso dia a dia indisponível:', error)
        return null
      }),
    ])

    // Só fora de produção (pedido: "em ambiente de teste coloca um aí só pra ver, que não funcione em produção"): sem alerta de
    // desmatamento no mês, o mais recente entra como se fosse de 3 dias atrás, com os imóveis que ele pega, para ver a cena montada.
    // A tela diz que é exemplo. Em produção (inclusive nas prévias da Vercel, que rodam como produção) nada disso acontece.
    let alertasDeExemplo: string[] | undefined
    const hoje = new Date()
    if (process.env.NODE_ENV !== 'production' && alertas.length > 0 && !alertas.some((a) => alertaDoMes(a, hoje))) {
      const maisNovo = alertas.reduce((m, a) => (a.data > m.data ? a : m))
      const data = new Date(hoje.getTime() - 3 * 86_400_000).toISOString().slice(0, 10)
      alertas = alertas.map((a) => (a === maisNovo ? { ...a, data } : a))
      imoveis = await lerImoveisTela(regiaoId, [Number(maisNovo.id)]).catch(() => imoveis)
      alertasDeExemplo = [maisNovo.id]
    }

    const dados: DadosTela = {
      regiao: { id: regiao.id, nome: regiao.nome, uf: regiao.uf, brasaoUrl: regiao.brasaoUrl, bbox: regiao.bbox, centro: regiao.centro, contorno: regiao.contorno, vizinhos, unidades },
      focos,
      imoveis: imoveis.imoveis,
      focosDesde: imoveis.focosDesde,
      alertas,
      desmatamentoDesde: imoveis.desmatamentoDesde,
      alertasDeExemplo,
      estacoes,
      rios,
      formoso,
      linhasDosRios,
      clima,
      previsao,
      nuvens,
      acoes,
      // as margens sem mata são calculadas uma vez, no banco local (scripts/calcular-margens.py), e só para Bonito
      margens: regiao.nome.trim().toLowerCase() === 'bonito' ? (margensDeBonito as unknown as MargensTela) : null,
      geradoEm: new Date().toISOString(),
    }
    return apiSuccess(dados)
  } catch (error) {
    console.error('Erro ao montar o boletim da tela:', error)
    return apiError('Não foi possível montar o boletim.', 500)
  }
}
