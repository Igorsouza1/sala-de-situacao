import { apiError, apiSuccess } from '@/lib/api/responses'
import { resolveEnvironmentalReadScope } from '@/lib/api/environmental-read-scope'
import { lerAlertasTela, lerAreaTela, lerClimaTela, lerEstacoesTela, lerFocosTela, lerNuvensTela, lerUnidadesTela, lerVizinhosTela } from '@/lib/repositories/telaRepository'
import { buscarPrevisao } from '@/lib/tela/previsao'
import type { DadosTela, EstacaoClima, NuvensTela, PrevisaoTela, UnidadeTela } from '@/lib/tela/boletim'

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

    const [focos, alertas, estacoes, previsao, clima, nuvens, vizinhos, unidades] = await Promise.all([
      lerFocosTela(regiaoId),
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
    ])

    const dados: DadosTela = {
      regiao: { id: regiao.id, nome: regiao.nome, uf: regiao.uf, brasaoUrl: regiao.brasaoUrl, bbox: regiao.bbox, centro: regiao.centro, contorno: regiao.contorno, vizinhos, unidades },
      focos,
      alertas,
      estacoes,
      clima,
      previsao,
      nuvens,
      geradoEm: new Date().toISOString(),
    }
    return apiSuccess(dados)
  } catch (error) {
    console.error('Erro ao montar o boletim da tela:', error)
    return apiError('Não foi possível montar o boletim.', 500)
  }
}
