import { apiError, apiSuccess } from '@/lib/api/responses'
import { resolveEnvironmentalReadScope } from '@/lib/api/environmental-read-scope'
import { lerAlertasTela, lerAreaTela, lerEstacoesTela, lerFocosTela, lerUnidadesTela, lerVizinhosTela } from '@/lib/repositories/telaRepository'
import { buscarPrevisao } from '@/lib/tela/previsao'
import { buscarClima } from '@/lib/tela/clima'
import type { DadosTela, EstacaoClima, PrevisaoTela, UnidadeTela } from '@/lib/tela/boletim'

// GET /api/tela/boletim?regiao_id=N — tudo o que a tela (TV) mostra, numa resposta só: só a área do município da região. A TV monta as frases e as cenas
// com a mesma regra pura (lib/tela/boletim.ts), para o "há 3 dias" andar com o relógio entre uma busca e outra.
// A previsão (Open-Meteo) e as estações de tempo (Weather Underground) são de fora: se falharem, o resto vai assim mesmo.
export async function GET(request: Request) {
  if (!new URL(request.url).searchParams.has('regiao_id')) return apiError('Informe a região.', 400)
  const scope = await resolveEnvironmentalReadScope(request)
  if (scope.response) return scope.response
  const regiaoId = scope.regionFilter as number

  try {
    const regiao = await lerAreaTela(regiaoId)
    if (!regiao) return apiError('Região não encontrada.', 404)

    const [focos, alertas, estacoes, previsao, clima, vizinhos, unidades] = await Promise.all([
      lerFocosTela(regiaoId),
      lerAlertasTela(regiaoId),
      lerEstacoesTela(regiaoId, regiao.organizationId),
      buscarPrevisao(regiao.centro[0], regiao.centro[1]).catch((error): PrevisaoTela | null => {
        console.error('Previsão do tempo indisponível:', error)
        return null
      }),
      buscarClima(regiao.centro, regiao.contorno, `regiao-${regiao.id}`).catch((error): EstacaoClima[] => {
        console.error('Estações do Weather Underground indisponíveis:', error)
        return []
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
      geradoEm: new Date().toISOString(),
    }
    return apiSuccess(dados)
  } catch (error) {
    console.error('Erro ao montar o boletim da tela:', error)
    return apiError('Não foi possível montar o boletim.', 500)
  }
}
