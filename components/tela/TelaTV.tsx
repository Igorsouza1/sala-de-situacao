"use client"

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { format } from "date-fns"
import { ptBR } from "date-fns/locale"
import { Skeleton } from "@/components/ui/skeleton"
import { TOM_COR } from "@/components/situacao/estado"
import { CloudRain } from "lucide-react"
import {
  acoesDaCena,
  alertaDoMes,
  coordenada,
  alertasPorImovel,
  diaDaAcao,
  focosPorImovel,
  desatualizado,
  intensidadeCalor,
  intensidadeChuva,
  montarBoletim,
  nomeDoImovel,
  type AcaoTela,
  type Cena,
  type CenaId,
  type DadosTela,
  type EstacaoClima,
  type PassoCena,
} from "@/lib/tela/boletim"
import { comandoDaTecla } from "@/lib/tela/controle"
import { ESPACO_NUVENS_MIN, fraseDoSatelite, tendencia, type ClasseChuva } from "@/lib/tela/nuvens"
import { chuva24hNaEstacao, pontosDosRios, type PontoDeRio } from "@/lib/tela/rios"
import { previsaoDoTurvamento } from "@/lib/tela/turvamento"
import { MapaTela, OPACIDADE_MARGEM, OPACIDADE_UNIDADES, type AssuntoImovel, type ImovelMapa, type MargemMapa, type Marca, type NuvensMapa } from "./mapa-tela"
import { nomeCurtoDaMargem, oQueAFazendaMostra, pontoDaMargem } from "@/lib/tela/margens"
import { GraficoNoMapa, LARGURA_GRAFICO, graficoDoRio } from "./grafico-do-rio"
import { CorpoDaCena, ETAPA_MS, ICONE_CENA, type FaseChuva, type SateliteDaCena } from "./cenas"
import { MISTURA_LEVE, corDoClima } from "./cor-clima"
import { NUVEM_VELHA_MS, nuvensDoBoletim, useQuadroDaAnimacao, type Nuvens } from "./use-nuvens"

// A tela (TV que fica ligada sozinha na sala de quem acompanha o município). Ninguém toca nela: abre com a visão geral, passa as
// cenas que têm novidade e volta ao começo. É o Prisma, não um cartaz: o mapa é a tela, e por cima dele as mesmas peças do mapa
// principal (o painel da Situação, o dock), no tamanho do produto. A TV amplia tudo junto (ESCALA), para ler a
// três metros sem desmontar as proporções. A regra das frases e da ordem é pura e testada (lib/tela/boletim.ts).

/** a tela é desenhada para esta altura e ampliada até a altura da TV: 1080 px fica 1,64 vez maior */
const ALTURA_DESENHO = 660
const MARGEM = 16
/** a barra da esquerda: sólida, de cima a baixo; o mapa fica com o resto */
const LARGURA_PAINEL = 400
/**
 * a barra inteira (letras, espaços, cartões) um pouco menor que o resto da tela (pedido: "a sidebar pode ser um pouco menor, as
 * fontes de maneira geral diminuir"): encolhe junto, na proporção, sem mexer em cada tamanho (C38)
 */
const ESCALA_PAINEL = 0.9
/** a largura que a barra ocupa na tela, em pixels do desenho */
const LARGURA_VISTA = LARGURA_PAINEL * ESCALA_PAINEL
/** o passador das cenas: 40% menor que o dock do mapa principal (era 56); é sinal de onde estamos, não conteúdo */
const ALTURA_DOCK = 34

/** até onde o mapa aproxima um imóvel: o pequeno ainda aparece inteiro e grande, sem chegar ao ladrilho borrado do satélite */
const ZOOM_IMOVEL = 15

/**
 * a foto da ação, no mapa, à esquerda do ponto (pedido: "as fotos são muito importantes"): o lado maior dela, em pixels do desenho.
 * O mapa reserva a largura do lado maior mais o respiro, e enquadra o ponto no espaço que sobra à direita da foto
 */
const FOTO_LADO = 420
const FOTO_RESPIRO = 32

/** de quanto em quanto a TV busca o boletim de novo */
const BUSCA_MS = 10 * 60_000
/** depois de uma falha, tenta de novo mais cedo */
const NOVA_TENTATIVA_MS = 60_000
/** a TV fica ligada dias: recarrega a página de tempos em tempos, sempre na abertura, para pegar versão nova e soltar memória */
const RECARREGAR_MS = 6 * 3600_000
/** a pausa esquecida não deixa a sala parada numa cena: a tela volta a andar sozinha depois disso (fora do modo de teste) */
const PAUSA_MAX_MS = 10 * 60_000

type Carga =
  | { estado: "carregando" }
  | { estado: "erro" }
  | { estado: "pronto"; dados: DadosTela }

const GUARDADO_BOLETIM = "tela-boletim"

function useBoletim(regiaoId: number): Carga {
  const [carga, setCarga] = useState<Carga>({ estado: "carregando" })
  useEffect(() => {
    let vivo = true
    let espera: ReturnType<typeof setTimeout>
    // o último boletim fica guardado na TV: depois de recarregar (a cada 6 horas), a tela volta na hora com ele enquanto o novo
    // chega, em vez de ficar minutos em "Preparando o boletim". Só se ainda vale (desatualizado): o velho não aparece como de agora
    const guardado = `${GUARDADO_BOLETIM}:${regiaoId}`
    try {
      const dados = JSON.parse(localStorage.getItem(guardado) ?? "null") as DadosTela | null
      if (dados?.geradoEm && !desatualizado(dados.geradoEm)) setCarga({ estado: "pronto", dados })
    } catch {
      // guardado estragado ou sem espaço: espera o boletim novo, como antes
    }
    const buscar = async () => {
      try {
        const r = await fetch(`/api/tela/boletim?regiao_id=${regiaoId}`, { cache: "no-store" })
        const json = await r.json()
        if (!r.ok || !json?.success) throw new Error(String(r.status))
        if (!vivo) return
        setCarga({ estado: "pronto", dados: json.data as DadosTela })
        try {
          localStorage.setItem(guardado, JSON.stringify(json.data))
        } catch {
          // sem espaço: a próxima recarga só espera, como antes
        }
        espera = setTimeout(buscar, BUSCA_MS)
      } catch {
        if (!vivo) return
        // sem conexão: fica com o último boletim (a tela diz de quando ele é) e tenta de novo em um minuto
        setCarga((c) => (c.estado === "pronto" ? c : { estado: "erro" }))
        espera = setTimeout(buscar, NOVA_TENTATIVA_MS)
      }
    }
    buscar()
    return () => {
      vivo = false
      clearTimeout(espera)
    }
  }, [regiaoId])
  return carga
}

/** o relógio da tela: anda de 15 em 15 segundos (a hora na tela não mostra segundos) */
function useAgora(): Date {
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 15_000)
    return () => clearInterval(t)
  }, [])
  return agora
}

/**
 * A margem segura da TV, em % de cada lado. A TV amplia a imagem e esconde uma faixa das bordas (overscan); na de 55" da sala, ela
 * cortava o brasão e a marca, encostados na borda esquerda. O mapa vai de ponta a ponta (perder a beira do satélite não faz falta);
 * o painel, o passador, a legenda e os logos ficam dentro da área segura. Ajustada olhando a TV: a barra 3% mais para a esquerda
 * (fica 1%, mais a folga de dentro dela) e a legenda levemente mais para a direita (3%).
 * Ajusta pelo endereço, sem publicar de novo: `?margem=0` numa TV em "tela inteira" (Just Scan), `?margem=5` põe 5% em todos os lados.
 */
const MARGEM_SEGURA_PADRAO = { esquerda: 1, direita: 3, vertical: 4 }

function margemSegura(): typeof MARGEM_SEGURA_PADRAO {
  const busca = new URLSearchParams(window.location.search)
  const pedida = Number(busca.get("margem"))
  if (!busca.has("margem") || !Number.isFinite(pedida)) return MARGEM_SEGURA_PADRAO
  const m = Math.min(10, Math.max(0, pedida))
  return { esquerda: m, direita: m, vertical: m }
}

interface Medida {
  /** quanto a tela inteira é ampliada para a TV */
  escala: number
  /** a margem segura, em pixels do desenho */
  seguro: { esquerda: number; direita: number; y: number }
}

/**
 * A escala conta só a área segura: ela tem sempre ALTURA_DESENHO de altura, então o painel cabe igual com ou sem margem, e o que se
 * vê na TV fica do mesmo tamanho (a TV amplia a imagem na mesma proporção em que a margem a encolhe).
 */
function useMedida(): Medida {
  const [medida, setMedida] = useState<Medida>({ escala: 1, seguro: { esquerda: 0, direita: 0, y: 0 } })
  useEffect(() => {
    const m = margemSegura()
    const medir = () => {
      const v = m.vertical / 100
      // também encolhe: o navegador da TV pode dizer que a tela tem menos de ALTURA_DESENHO de altura (a Samsung de 55" mede a tela
      // em pixels maiores), e com a escala presa em 1 o desenho passava da tela e ficava cortado, como se estivesse com zoom
      const escala = (window.innerHeight * (1 - 2 * v)) / ALTURA_DESENHO
      const x = (pct: number) => (pct / 100) * window.innerWidth / escala
      setMedida({ escala, seguro: { esquerda: x(m.esquerda), direita: x(m.direita), y: (v * window.innerHeight) / escala } })
    }
    medir()
    window.addEventListener("resize", medir)
    return () => window.removeEventListener("resize", medir)
  }, [])
  return medida
}

/**
 * O modo de teste (`/tela?teste`), para quem desenvolve não esperar o ciclo inteiro a cada mudança (pedido: "ao invés de esperar
 * tudo carregar toda hora, forçar a parada num ponto que queremos e continuar de onde parou"):
 * - `?teste&cena=rios&passo=2` abre direto nessa cena e nesse passo (na cena da chuva, o passo é a etapa: 0 por hora, 1 o dia,
 *   2 as nuvens); `&parar` já abre parado.
 * - Sem `cena`, volta para onde estava antes de recarregar (fica guardado na aba), parado ou não.
 * - O teclado e o controle remoto valem como na TV (lib/tela/controle.ts); a pausa do teste não volta a andar sozinha.
 * - O mapa fica em `window.__mapaTela`, para olhar pelo console.
 * A TV de verdade abre sem `?teste`; nela o controle remoto do Fire TV e o teclado também passam, voltam e pausam.
 */
const CENAS: CenaId[] = ["abertura", "tempo", "focos", "desmatamento", "rios", "margens", "acoes"]
const GUARDADO_TESTE = "tela-teste"

interface PedidoTeste {
  cena: CenaId | null
  passo: number
  parado: boolean
}

function lerTeste(): PedidoTeste | null {
  const busca = new URLSearchParams(window.location.search)
  if (!busca.has("teste")) return null
  const cena = busca.get("cena") as CenaId | null
  if (cena && CENAS.includes(cena)) {
    return { cena, passo: Math.max(0, Number(busca.get("passo")) || 0), parado: busca.has("parar") }
  }
  try {
    const guardado = JSON.parse(sessionStorage.getItem(GUARDADO_TESTE) ?? "null") as PedidoTeste | null
    if (guardado?.cena && CENAS.includes(guardado.cena)) return { ...guardado, parado: guardado.parado || busca.has("parar") }
  } catch {
    // guardado estragado: começa do começo
  }
  return { cena: null, passo: 0, parado: busca.has("parar") }
}

export function TelaTV({ regiaoId }: { regiaoId: number }) {
  const carga = useBoletim(regiaoId)
  const agora = useAgora()
  const { escala, seguro } = useMedida()
  const minuto = Math.floor(agora.getTime() / 60_000)
  const dados = carga.estado === "pronto" ? carga.dados : null
  // a regra roda de novo a cada minuto: "há 3 dias" e "amanhã" andam com o relógio entre uma busca e outra
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const boletim = useMemo(() => (dados ? montarBoletim(dados, new Date()) : null), [dados, minuto])
  const [indice, setIndice] = useState(0)
  const inicio = useRef(Date.now())

  // o modo de teste: lido do endereço no navegador (o servidor não tem endereço com `?teste`)
  const [teste, setTeste] = useState(false)
  const [parado, setParado] = useState(false)
  const pedido = useRef<PedidoTeste | null>(null)

  // o relógio da parte que está no ar (a cena, o passo ou a etapa): quanto dela já passou, sem contar o tempo parado. Continuar
  // segue de onde parou, e o que enche na tela (o dock, os trilhos) para e segue junto
  const relogio = useRef({ chave: "", desde: 0, antes: 0 })
  const paradoAgora = useRef(false)
  const falta = (ms: number) => Math.max(0, ms - (relogio.current.antes + (Date.now() - relogio.current.desde)))
  const pausar = (p: boolean) => {
    if (p === paradoAgora.current) return
    const r = relogio.current
    if (p) r.antes += Date.now() - r.desde
    else r.desde = Date.now()
    paradoAgora.current = p
    setParado(p)
  }

  useEffect(() => {
    const p = lerTeste()
    if (!p) return
    setTeste(true)
    pausar(p.parado)
    pedido.current = p
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const cenas = boletim?.cenas ?? []
  const atual = cenas[Math.min(indice, Math.max(cenas.length - 1, 0))] ?? null
  const total = cenas.length
  const idAtual = atual?.id ?? null

  // o passo de começo de uma cena: 0, ou o que o modo de teste pediu (na chuva, a etapa)
  const comecar = useRef<{ passo: number; etapa: number } | null>(null)

  // a cena que anda por partes (os focos: a visão do mês, depois um imóvel de cada vez). Cada passo conta o tempo dele a partir
  // de quando começou; o boletim refeito a cada minuto não recomeça a contagem (depende só de qual cena e qual passo estão no ar)
  const passos = atual?.passos ?? null
  const [passo, setPasso] = useState(0)
  const temposDosPassos = passos?.map((p) => p.segundos).join(",") ?? ""
  const tempos = useMemo(() => (temposDosPassos ? temposDosPassos.split(",").map(Number) : []), [temposDosPassos])
  useEffect(() => {
    setPasso(comecar.current?.passo ?? 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idAtual, indice])
  useEffect(() => {
    if (parado || tempos.length < 2 || passo >= tempos.length - 1) return
    const t = setTimeout(() => setPasso((p) => p + 1), falta(tempos[passo] * 1000))
    return () => clearTimeout(t)
  }, [passo, parado, tempos, idAtual, indice])
  const passoAtual: PassoCena | null = passos ? passos[Math.min(passo, passos.length - 1)] : null

  // a cena das ações: a lista fazenda por fazenda, na ordem dos passos, e a ação da vez (com a foto ao lado do ponto)
  const naCenaDasAcoes = idAtual === "acoes"
  const acoesDaVolta = useMemo(() => dados?.acoes ?? [], [dados])
  const acoesDaCenaAtual = useMemo(() => acoesDaCena(acoesDaVolta), [acoesDaVolta])
  const acaoDaVez = naCenaDasAcoes ? acoesDaCenaAtual.find((a) => String(a.id) === passoAtual?.imovel) ?? null : null
  const comFoto = acaoDaVez?.fotoUrl != null

  // o mesmo enquadramento não faz o mapa voar de novo
  const enquadrarDaVez = passoAtual?.enquadrar ?? atual?.enquadrar ?? null
  const chaveEnquadrar = enquadrarDaVez?.join(",") ?? ""
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const enquadrar = useMemo(() => enquadrarDaVez, [chaveEnquadrar])

  const velho = dados ? desatualizado(dados.geradoEm, agora) : false

  // as nuvens do satélite: vêm prontas no boletim (o Supabase desenha), aparecem só na cena da chuva, com as duas horas passando
  const nuvens = useMemo(() => nuvensDoBoletim(dados?.nuvens, dados != null), [dados])
  const naChuva = atual?.id === "tempo"
  const ultimaNuvem = nuvens.quadros[nuvens.quadros.length - 1] ?? null
  // a imagem que não é mais de agora não aparece como se fosse (a função parou, ou a NASA atrasou)
  const nuvemDeAgora = ultimaNuvem != null && agora.getTime() - ultimaNuvem.quando.getTime() <= NUVEM_VELHA_MS
  // na cena da chuva, uma coisa de cada vez no mapa: a chuva das 24 horas, depois as nuvens (sem imagem de agora, as estações
  // ficam até o fim; sem estação, o modelo do tempo fica com a primeira vez)
  const [etapa, setEtapa] = useState(0)
  useEffect(() => {
    setEtapa(naChuva ? comecar.current?.etapa ?? 0 : 0)
    // o pedido do modo de teste vale uma vez: as próximas cenas começam do começo
    comecar.current = null
  }, [naChuva, indice])
  useEffect(() => {
    if (parado || !naChuva || etapa >= 1) return
    const t = setTimeout(() => setEtapa((e) => e + 1), falta(ETAPA_MS.dia))
    return () => clearTimeout(t)
  }, [etapa, parado, naChuva, indice])

  // a parte nova começa o relógio do zero (antes dos timers, que leem ele depois do render)
  const chaveDaParte = `${indice}|${passo}|${etapa}`
  if (relogio.current.chave !== chaveDaParte) relogio.current = { chave: chaveDaParte, desde: Date.now(), antes: 0 }

  // a troca de cena: o que falta da cena a partir do passo (ou da etapa) em que ela está, para que parar e continuar no modo de
  // teste não alongue a cena. A contagem depende só de qual cena e qual parte estão no ar: o boletim refeito a cada minuto não a
  // recomeça
  const restante = useRef(0)
  restante.current = !atual
    ? 0
    : tempos.length > 1
      ? tempos.slice(Math.min(passo, tempos.length - 1)).reduce((a, b) => a + b, 0)
      : naChuva
        ? Math.max(1, atual.segundos - (etapa >= 1 ? ETAPA_MS.dia / 1000 : 0))
        : atual.segundos
  useEffect(() => {
    if (!idAtual || total === 0 || parado) return
    const t = setTimeout(() => {
      const proximo = (indice + 1) % total
      if (proximo === 0 && !teste && Date.now() - inicio.current > RECARREGAR_MS) {
        window.location.reload()
        return
      }
      setIndice(proximo)
    }, falta(restante.current * 1000))
    return () => clearTimeout(t)
  }, [idAtual, indice, total, parado, passo, etapa, teste])

  // o modo de teste: quando o boletim chega, vai para a cena pedida (ou a guardada)
  useEffect(() => {
    const p = pedido.current
    if (!p || total === 0) return
    pedido.current = null
    const i = p.cena ? cenas.findIndex((c) => c.id === p.cena) : -1
    if (i < 0) return
    const n = p.cena === "tempo" ? { passo: 0, etapa: Math.min(p.passo, 1) } : { passo: p.passo, etapa: 0 }
    if (i === indice) {
      setPasso(n.passo)
      setEtapa(n.etapa)
    } else {
      comecar.current = n
      setIndice(i)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total])

  // o modo de teste guarda onde está, para continuar dali depois de recarregar
  useEffect(() => {
    if (!teste || !idAtual || pedido.current) return
    const guardar: PedidoTeste = { cena: idAtual, passo: naChuva ? etapa : passo, parado }
    sessionStorage.setItem(GUARDADO_TESTE, JSON.stringify(guardar))
  }, [teste, idAtual, passo, etapa, parado, naChuva])

  // o controle remoto do Fire TV e o teclado (lib/tela/controle.ts): → o próximo passo, etapa ou cena; ← o anterior; OK pausa e
  // continua. Parado, passar e voltar mostram a parte e continuam parados. Segurar a tecla não dispara uma atrás da outra
  useEffect(() => {
    if (total === 0) return
    const tecla = (e: KeyboardEvent) => {
      const c = comandoDaTecla(e)
      if (!c) return
      e.preventDefault()
      if (e.repeat) return
      if (c === "pausa") pausar(!paradoAgora.current)
      else if (c === "proximo") {
        if (tempos.length > 1 && passo < tempos.length - 1) setPasso(passo + 1)
        // sem imagem do satélite, a etapa das nuvens é igual à dos círculos: passa direto para a próxima cena
        else if (naChuva && etapa < 1 && nuvemDeAgora) setEtapa(etapa + 1)
        else setIndice((indice + 1) % total)
      } else {
        if (tempos.length > 1 && passo > 0) setPasso(passo - 1)
        else if (naChuva && etapa > 0) setEtapa(etapa - 1)
        else setIndice((indice - 1 + total) % total)
      }
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total, tempos, passo, naChuva, nuvemDeAgora, etapa, indice])

  // a pausa esquecida: na TV, volta a andar sozinha depois de PAUSA_MAX_MS
  useEffect(() => {
    if (!parado || teste) return
    const t = setTimeout(() => pausar(false), PAUSA_MAX_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parado, teste])

  // parado, o que enche na tela para junto (o dock, os trilhos, o andamento: marcados com `data-enche`), para não dizer que vai
  // trocar quando não vai. As barras que nascem com a tela parada (passar e voltar parado) também param, assim que aparecem
  useEffect(() => {
    if (typeof document.getAnimations !== "function") return
    const enche = () =>
      document.getAnimations().filter((a) => {
        const alvo = a.effect instanceof KeyframeEffect ? a.effect.target : null
        return alvo instanceof Element && alvo.closest("[data-enche]") != null
      })
    if (!parado) {
      for (const a of enche()) if (a.playState === "paused") a.play()
      return
    }
    const segurar = () => {
      for (const a of enche()) if (a.playState === "running") a.pause()
    }
    segurar()
    const t = setInterval(segurar, 200)
    return () => clearInterval(t)
  }, [parado])
  const temEstacoes = (dados?.clima.length ?? 0) > 0
  const fase: FaseChuva = etapa >= 1 && nuvemDeAgora ? "nuvens" : "dia"
  const quadroNuvem = useQuadroDaAnimacao(nuvens.quadros.length, fase === "nuvens")
  const nuvensMapa: NuvensMapa | null = nuvens.cantos
    ? { quadros: nuvens.quadros.map((q) => ({ id: String(q.quando.getTime()), url: q.url })), cantos: nuvens.cantos, atual: quadroNuvem, visivel: fase === "nuvens" }
    : null
  const satelite = sateliteDaCena(nuvens, nuvemDeAgora, quadroNuvem)

  // o mapa mostra os últimos 30 dias, o tempo todo, num estilo só: é uma sala de situação (pedido: "30 dias é o suficiente";
  // o mês e o ano juntos confundiam)
  const hoje = new Date(minuto * 60_000)
  const focosMapa = useMemo(
    () => (dados?.focos ?? []).map((f) => ({ ponto: [f.lon, f.lat] as [number, number] })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dados, minuto],
  )
  // os imóveis com foco e com alerta: no mapa só na cena do assunto deles, com o número que têm na lista do painel
  const naCenaDasMargens = atual?.id === "margens"
  const imoveisDe: AssuntoImovel | null =
    atual?.id === "focos" || atual?.id === "desmatamento" ? atual.id : naCenaDasAcoes ? "acoes" : naCenaDasMargens ? "margens" : null
  const imoveisMapa = useMemo<ImovelMapa[]>(() => {
    if (!dados) return []
    const comFoco = new Set(focosPorImovel(dados.focos, dados.imoveis ?? [], hoje).imoveis.map((g) => g.imovel.cod))
    const comAlerta = new Set(alertasPorImovel(dados.alertas, dados.imoveis ?? [], hoje).imoveis.map((g) => g.imovel.cod))
    // as fazendas das ações: as que já vieram com foco ou alerta ganham a marca; as outras entram com o desenho que a ação trouxe
    const comAcao = new Map((dados.acoes ?? []).flatMap((a) => (a.fazenda && !a.foraDoMunicipio ? [[a.fazenda.cod, a.fazenda] as const] : [])))
    const lista: ImovelMapa[] = (dados.imoveis ?? []).map((i) => ({
      id: i.cod, geometria: i.geometria, focos: comFoco.has(i.cod), desmatamento: comAlerta.has(i.cod), acoes: comAcao.has(i.cod),
    }))
    for (const [cod, f] of comAcao) {
      if (!lista.some((i) => i.id === cod)) lista.push({ id: cod, geometria: f.geometria, focos: false, desmatamento: false, acoes: true })
    }
    // as fazendas das margens sem mata: o contorno que o cálculo trouxe; a que já está na lista só ganha a marca
    for (const f of dados.margens?.fazendas ?? []) {
      const ja = lista.find((i) => i.id === f.cod)
      if (ja) ja.margens = true
      else lista.push({ id: f.cod, geometria: f.contorno, focos: false, desmatamento: false, margens: true })
    }
    return lista
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, minuto])
  const margensMapa = useMemo<MargemMapa[]>(
    () => (dados?.margens?.fazendas ?? []).map((f) => ({ cod: f.cod, geometria: f.areas, agua: f.agua })),
    [dados],
  )
  const ordemDosImoveis = (assunto: AssuntoImovel) =>
    (cenas.find((c) => c.id === assunto)?.passos ?? []).flatMap((p) => (p.imovel ? [p.imovel] : []))
  const voltas = { focos: ordemDosImoveis("focos"), desmatamento: ordemDosImoveis("desmatamento") }
  const alertasMapa = useMemo(
    () => (dados?.alertas ?? []).filter((a) => alertaDoMes(a, hoje)).map((a) => ({ geometria: a.geometria })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dados, minuto],
  )
  // na cena da chuva o círculo de cada estação mostra a chuva das 24 horas; nas outras, a temperatura agora. Enquanto as nuvens
  // passam, os círculos ficam (pedido): a chuva medida no chão e a nuvem no céu, juntas; o anel branco separa o círculo da nuvem
  const modoClima: ModoClima = naChuva ? "chuva" : "temperatura"
  // os rios: os pontos de medição na ordem dos passos da cena (é a ordem da lista e do número no mapa); o da vez acende no mapa
  const naCenaDosRios = atual?.id === "rios"
  const pontosRio = useMemo(
    () => (dados ? pontosDosRios(dados.rios ?? [], dados.estacoes, hoje, dados.formoso) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dados, minuto],
  )
  const ordemDosRios = (cenas.find((c) => c.id === "rios")?.passos ?? []).flatMap((p) => (p.imovel ? [p.imovel] : []))
  const pontoDaVez = naCenaDosRios ? pontosRio.find((p) => p.id === passoAtual?.imovel) ?? null : null
  // o Formoso tem a previsão do turvamento: a linha da transparência continua tracejada no gráfico
  const turvamento = useMemo(
    () => (dados && naCenaDosRios ? previsaoDoTurvamento(dados.formoso, dados.previsao, dados.clima, hoje) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dados, minuto, naCenaDosRios],
  )
  // o rio da vez com série (o Miranda, o Formoso) tem o gráfico do mês no mapa, ao lado dele
  const comGrafico = graficoDoRio(pontoDaVez, hoje) != null
  const folga = {
    top: (seguro.y + MARGEM + 24) * escala,
    right: (seguro.direita + MARGEM + 24) * escala,
    bottom: (seguro.y + MARGEM * 2 + ALTURA_DOCK + 16) * escala,
    // com a foto da ação ou o gráfico do rio no mapa, o espaço deles fica de fora: o ponto cai à direita, não embaixo
    left: (seguro.esquerda + LARGURA_VISTA + MARGEM + 24 + (comFoto ? FOTO_LADO + FOTO_RESPIRO : comGrafico ? LARGURA_GRAFICO + FOTO_RESPIRO : 0)) * escala,
  }
  const marcas = dados
    ? marcasDoMapa(dados, hoje, escala, modoClima, voltas, imoveisDe, passoAtual?.imovel ?? null, {
        pontos: ordemDosRios.flatMap((id) => pontosRio.filter((p) => p.id === id)), naCena: naCenaDosRios, daVez: pontoDaVez?.id ?? null,
      }, { todas: acoesDaVolta, naCena: naCenaDasAcoes, daVez: acaoDaVez?.id ?? null },
      { ordem: ordemDosImoveis("margens"), naCena: naCenaDasMargens, daVez: naCenaDasMargens ? passoAtual?.imovel ?? null : null })
    : []
  // a régua da cor dos círculos e das nuvens fica aqui, uma vez só (pedido: "tem uma legenda 'menos chuva' 'mais chuva' que se
  // repete pros 3, pra que cada um ter uma"): o painel da chuva fica só com as respostas
  const circulos = marcas.some((m) => m.id.startsWith("clima-"))
  const sat = typeof satelite === "object" ? satelite : null
  const legenda = dados
    ? itensDaLegenda(
        dados.regiao.unidades.length > 0, (dados.linhasDosRios ?? []).length > 0,
        atual?.id === "focos" && focosMapa.length > 0, atual?.id === "desmatamento" && alertasMapa.length > 0,
        !circulos || naCenaDasAcoes || naCenaDosRios || naCenaDasMargens ? null : modoClima,
        imoveisDe && imoveisMapa.some((i) => i[imoveisDe]) ? imoveisDe : null,
        naChuva && fase === "nuvens" && sat ? sat.classes : [],
        naCenaDasMargens,
        naCenaDasMargens && (dados.margens?.fazendas ?? []).some((f) => f.cod === passoAtual?.imovel && f.travessias.length > 0),
      )
    : []

  return (
    <div className="relative h-screen w-screen cursor-none overflow-hidden bg-muted text-foreground">
      {dados && enquadrar && (
        <MapaTela
          contorno={dados.regiao.contorno}
          vizinhos={dados.regiao.vizinhos}
          unidades={dados.regiao.unidades}
          enquadrar={enquadrar}
          focos={focosMapa}
          alertas={alertasMapa}
          marcas={marcas}
          folga={folga}
          nuvens={nuvensMapa}
          imoveis={imoveisMapa}
          imoveisDe={imoveisDe}
          imovelAtivo={imoveisDe === "acoes" ? acaoDaVez?.fazenda?.cod ?? null : imoveisDe ? passoAtual?.imovel ?? null : null}
          zoomMax={passoAtual?.imovel ? ZOOM_IMOVEL : undefined}
          rios={dados.linhasDosRios ?? []}
          rioAceso={pontoDaVez?.rio ?? null}
          umNomePorRio={naCenaDosRios}
          depurar={teste}
          escala={escala}
          focosVisiveis={atual?.id === "focos"}
          alertasVisiveis={atual?.id === "desmatamento"}
          margens={margensMapa}
          margensVisiveis={naCenaDasMargens}
        />
      )}

      {/* tudo o que fica por cima do mapa, no tamanho do produto, ampliado junto */}
      <div className="pointer-events-none absolute left-0 top-0" style={{ zoom: escala, width: `${100 / escala}vw`, height: `${100 / escala}vh` }}>
        <div className="relative h-full w-full">
          <Painel
            seguro={seguro}
            regiao={dados?.regiao ?? null}
            cena={atual}
            indice={indice}
            carga={carga.estado}
            corpo={atual && dados ? <CorpoDaCena cena={atual} dados={dados} hoje={new Date()} satelite={satelite} fase={fase} passo={passo} /> : null}
            hora={<Hora agora={agora} geradoEm={dados?.geradoEm ?? null} velho={velho} />}
          />
          {cenas.length > 0 && <Dock cenas={cenas} indice={indice} seguro={seguro} />}
          {legenda.length > 0 && <Legenda itens={legenda} seguro={seguro} />}
          {naCenaDasAcoes && (
            <FotoDaAcao
              acao={acaoDaVez}
              todas={acoesDaCenaAtual}
              hoje={hoje}
              esquerda={seguro.esquerda + LARGURA_VISTA + MARGEM + 8}
              cima={seguro.y + MARGEM + 24}
              baixo={seguro.y + MARGEM * 2 + ALTURA_DOCK + 16}
            />
          )}
          {naCenaDosRios && (
            <GraficoNoMapa
              p={pontoDaVez}
              hoje={hoje}
              turvamento={turvamento}
              esquerda={seguro.esquerda + LARGURA_VISTA + MARGEM + 8}
              cima={seguro.y + MARGEM + 24}
              baixo={seguro.y + MARGEM * 2 + ALTURA_DOCK + 16}
            />
          )}
          {teste && atual && (
            <AvisoDeTeste
              seguro={seguro}
              cena={atual.id === "abertura" ? "Agora" : atual.titulo}
              parte={naChuva ? `etapa ${etapa + 1} de 2` : tempos.length > 1 ? `passo ${passo + 1} de ${tempos.length}` : null}
              parado={parado}
            />
          )}
          <AnimatePresence>{!teste && parado && <AvisoDePausa seguro={seguro} />}</AnimatePresence>
          <p className="absolute text-[11px] text-muted-foreground" style={{ bottom: seguro.y + 8, right: seguro.direita + 16 }}>Imagem de satélite: Esri</p>
        </div>
      </div>
    </div>
  )
}

function Painel({ seguro, regiao, cena, indice, carga, corpo, hora }: {
  seguro: Medida["seguro"]
  regiao: DadosTela["regiao"] | null
  cena: Cena | null
  indice: number
  carga: Carga["estado"]
  corpo: React.ReactNode
  hora: React.ReactNode
}) {
  const reduzir = useReducedMotion()
  const esquerda = seguro.esquerda / ESCALA_PAINEL
  const y = seguro.y / ESCALA_PAINEL
  return (
    <section
      className="tema-bonito absolute inset-y-0 left-0 flex flex-col overflow-hidden border-r border-border bg-card"
      // o fundo vai até a borda da TV; o conteúdo fica na área segura (a margem entra por dentro de cada faixa, que mantém a cor dela).
      // Dentro dela tudo está no tamanho dela (ESCALA_PAINEL): a margem, que é da tela, é dividida por ele
      style={{ zoom: ESCALA_PAINEL, width: LARGURA_PAINEL + esquerda }}
    >
      {/* cabeçalho de uma linha (19.2): de que fala a cena e de onde; a hora desceu para o rodapé, no canto (o estado de cada assunto
          já está nos cartões, um "Atenção" geral aqui só repetia). O brasão afastado da borda, para respirar (pedido) */}
      {/* o topo no azul do brasão (pedido), texto branco, com o fio de ouro da cana embaixo: a faixa de cima diz "é a TV de Bonito" de longe */}
      <header className="flex flex-none items-center gap-3 border-b-[3px] border-bonito-ouro bg-bonito px-4 text-primary-foreground" style={{ height: 56 + y, paddingTop: y, paddingLeft: 28 + esquerda }}>
        {regiao?.brasaoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={regiao.brasaoUrl} alt="" className="h-8 w-8 flex-none rounded-sm object-contain" />
        )}
        <div className="min-w-0 flex-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.h1
              key={cena?.id ?? "carregando"}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="truncate whitespace-nowrap text-base font-semibold tracking-tight"
            >
              {cena ? (cena.id === "abertura" ? "Agora" : cena.titulo) : "Preparando o boletim"}
            </motion.h1>
          </AnimatePresence>
          <p className="truncate text-xs text-primary-foreground/85">{regiao ? `${regiao.nome}${regiao.uf ? ` · ${regiao.uf}` : ""}` : "Carregando o município"}</p>
        </div>
      </header>

      {/* o corpo é uma superfície só, sem cartões (boletim, não painel de controle): os assuntos se separam por espaço e um fio. O
          texto começa onde começa o brasão, no mesmo eixo do cabeçalho */}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-card" style={{ paddingLeft: esquerda }}>
        {carga === "carregando" && (
          <div className="divide-y divide-border px-7 pt-5" aria-busy>
            {[0, 1, 2].map((i) => (
              <div key={i} className="py-5 first:pt-1">
                <Skeleton className="h-3.5 w-1/3" />
                <Skeleton className="mt-3 h-8 w-1/2" />
              </div>
            ))}
          </div>
        )}
        {carga === "erro" && (
          <div className="px-7 pt-6">
            <p className="text-base font-semibold">Não conseguimos carregar o boletim</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Tentamos de novo sozinhos em um minuto.</p>
          </div>
        )}
        {cena && (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${cena.id}-${indice}`}
              initial={reduzir ? { opacity: 0 } : { opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduzir ? { opacity: 0 } : { opacity: 0, x: 8 }}
              transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
              className="flex h-full flex-col px-7 pb-3 pt-5"
            >
              {corpo}
              {/* a fonte fica embaixo, uma vez só, baixinho; a abertura não tem uma fonte só e não diz nada */}
              {cena.fonte && <p className="mt-auto pt-3 text-[10px] text-muted-foreground">Dados: {cena.fonte}</p>}
            </motion.div>
          </AnimatePresence>
        )}
      </div>

      {/* a marca assina a barra, embaixo e baixinho, e a hora fica no canto oposto: os dois estão lá, sem pedir atenção */}
      <footer className="flex flex-none items-center gap-1.5 border-t border-border bg-card px-5 text-muted-foreground" style={{ height: 40 + y, paddingBottom: y, paddingLeft: 20 + esquerda }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-01.jpeg" alt="" className="h-4 w-4 rounded-sm object-cover opacity-60 mix-blend-multiply" />
        <span className="whitespace-nowrap text-[11px] font-medium tracking-wide">GEO PRISMA</span>
        <div className="ml-auto">{hora}</div>
      </footer>
    </section>
  )
}

/**
 * a foto da ação da vez, grande, no mapa à esquerda do ponto (o mapa reserva o espaço, ver `folga`), com o nome do lugar e o dia
 * embaixo. Entra crescendo e sai encolhendo, em crossfade com a próxima (8.1). Enquanto carrega, o lugar dela fica reservado em
 * cinza; sem conseguir carregar, diz isso no lugar. As fotos da cena carregam escondidas desde a visão: a da vez já está pronta
 */
function FotoDaAcao({ acao, todas, hoje, esquerda, cima, baixo }: {
  acao: AcaoTela | null
  todas: AcaoTela[]
  hoje: Date
  /** onde o espaço da foto começa e termina, em pixels do desenho */
  esquerda: number
  cima: number
  baixo: number
}) {
  const reduzir = useReducedMotion()
  // de cada foto: deitada (mais larga que alta), em pé, ou que não carregou
  const [formato, setFormato] = useState<Record<string, "deitada" | "em-pe" | "erro">>({})
  const marcar = (url: string, f: "deitada" | "em-pe" | "erro") => setFormato((x) => (x[url] === f ? x : { ...x, [url]: f }))
  const url = acao?.fotoUrl ?? null
  const f = url ? formato[url] : undefined
  const [largura, altura] = f === "deitada" ? [FOTO_LADO, (FOTO_LADO * 3) / 4] : [(FOTO_LADO * 3) / 4, FOTO_LADO]
  const quando = acao ? diaDaAcao(acao.observadoEm, hoje) : null
  return (
    <div className="absolute flex items-center" style={{ left: esquerda, top: cima, bottom: baixo, width: FOTO_LADO }}>
      {/* as fotos da cena, escondidas: o navegador baixa todas na visão e a da vez aparece sem esperar */}
      <div className="hidden" aria-hidden>
        {todas.flatMap((a) =>
          a.fotoUrl ? [
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={a.id}
              src={a.fotoUrl}
              alt=""
              onLoad={(e) => marcar(a.fotoUrl!, e.currentTarget.naturalWidth > e.currentTarget.naturalHeight ? "deitada" : "em-pe")}
              onError={() => marcar(a.fotoUrl!, "erro")}
            />,
          ] : [],
        )}
      </div>
      <AnimatePresence mode="wait">
        {acao && url && (
          <motion.figure
            key={acao.id}
            initial={{ opacity: 0, scale: reduzir ? 1 : 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: reduzir ? 1 : 0.96 }}
            transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
            className="rounded-xl bg-card p-2 shadow-control"
          >
            <div className="overflow-hidden rounded-lg bg-muted" style={{ width: largura, height: altura }}>
              {f === "erro" ? (
                <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
                  Não conseguimos carregar a foto deste lugar
                </div>
              ) : f ? (
                // a foto (até 1600 px) é aberta fora da linha principal: a troca de foto não trava o voo do mapa
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={acao.oQueSeVe} decoding="async" className="h-full w-full object-cover" />
              ) : (
                <Skeleton className="h-full w-full rounded-none" />
              )}
            </div>
            {/* o nome do ponto em campo, o dia da foto e onde ela foi tirada (pedido: "pode ter coordenadas em algum lugar") */}
            <figcaption className="px-1 pb-0.5 pt-2" style={{ width: largura }}>
              <p className="truncate text-sm font-semibold">{acao.titulo.charAt(0).toUpperCase() + acao.titulo.slice(1)}</p>
              <p className="text-xs text-muted-foreground">
                {quando ? `Foto da equipe, ${quando}` : "Foto da equipe"}
                <span className="tabular-nums"> · {coordenada(acao.ponto)}</span>
              </p>
            </figcaption>
          </motion.figure>
        )}
      </AnimatePresence>
    </div>
  )
}

/**
 * o ponto de cada ação no mapa, na cor da prioridade: todos à vista na cena deles (onde a equipe viu algo), o da vez maior, com
 * anel branco (é para ele que a foto e o painel falam). Fora da cena encolhem e somem (8.1)
 */
function PontoDaAcao({ cor, visivel, daVez, escala }: { cor: string; visivel: boolean; daVez: boolean; escala: number }) {
  const reduzir = useReducedMotion()
  return (
    <motion.div
      style={{ zoom: escala }}
      initial={false}
      animate={visivel ? { opacity: 1, scale: daVez ? 1 : 0.6 } : { opacity: 0, scale: reduzir ? 1 : 0.3 }}
      transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <span className="block h-6 w-6 rounded-full shadow-control ring-[3px] ring-card" style={{ background: cor }} />
    </motion.div>
  )
}

/**
 * o aviso do modo de teste: diz que é teste, onde está e se está parado, e as teclas. Pequeno, no alto à direita do mapa; o ponto
 * âmbar quando parado (o estado é dito em cor e em frase)
 */
function AvisoDeTeste({ seguro, cena, parte, parado }: { seguro: Medida["seguro"]; cena: string; parte: string | null; parado: boolean }) {
  return (
    <div
      className="absolute flex items-center gap-2 rounded-md bg-card/90 px-2.5 py-1.5 text-[10px] leading-tight text-muted-foreground shadow-control"
      style={{ top: MARGEM + seguro.y, right: MARGEM + seguro.direita }}
    >
      <span aria-hidden className="h-1.5 w-1.5 flex-none rounded-full transition-colors duration-300" style={{ background: parado ? TOM_COR.atencao : TOM_COR.ok }} />
      <span>
        <span className="font-medium text-foreground">Teste · {parado ? "parado" : "andando"}</span> em {cena}
        {parte ? `, ${parte}` : ""} · OK ou espaço pausa, ← → troca
      </span>
    </div>
  )
}

/**
 * a tela parada pelo controle remoto: o ponto âmbar e a frase (o estado é dito em cor e em frase), no alto à direita do mapa, no
 * lugar do aviso do teste. Entra crescendo e sai encolhendo
 */
function AvisoDePausa({ seguro }: { seguro: Medida["seguro"] }) {
  const reduzir = useReducedMotion()
  return (
    <motion.div
      initial={{ opacity: 0, scale: reduzir ? 1 : 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: reduzir ? 1 : 0.9 }}
      transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
      className="absolute flex origin-top-right items-center gap-2 rounded-md bg-card/90 px-3 py-2 text-xs leading-tight text-muted-foreground shadow-control"
      style={{ top: MARGEM + seguro.y, right: MARGEM + seguro.direita }}
    >
      <span aria-hidden className="h-2 w-2 flex-none rounded-full" style={{ background: TOM_COR.atencao }} />
      <span>
        <span className="font-medium text-foreground">Pausado</span> · OK para continuar
      </span>
    </motion.div>
  )
}

const nadaMuda = () => () => {}

/**
 * a hora, no canto do rodapé: está lá para quem quiser, sem disputar com a cena. Só no navegador: o servidor tem outro relógio
 * (e outro fuso), e a hora dele não bate com a da TV (erro de hidratação "18:43 / 18:42"). Ela entra clareando, sem pular
 */
function Hora({ agora, geradoEm, velho }: { agora: Date; geradoEm: string | null; velho: boolean }) {
  const noNavegador = useSyncExternalStore(nadaMuda, () => true, () => false)
  const dia = format(agora, "EEEE, d 'de' MMM", { locale: ptBR }).replace("-feira", "")
  return (
    <div className="flex-none text-right text-[10px] leading-tight text-muted-foreground">
      <p className={`transition-opacity duration-300 ${noNavegador ? "opacity-100" : "opacity-0"}`}>
        {noNavegador ? (
          <>
            <span className="font-medium tabular-nums">{format(agora, "HH:mm")}</span> · {dia}
          </>
        ) : (
          "\u00a0"
        )}
      </p>
      {geradoEm && (
        <p className="mt-px flex items-center justify-end gap-1">
          {velho && <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: TOM_COR.atencao }} />}
          {velho ? `Sem conexão desde ${format(new Date(geradoEm), "HH:mm")}` : `Dados das ${format(new Date(geradoEm), "HH:mm")}`}
        </p>
      )}
    </div>
  )
}

/** o dock da tela: o mesmo desenho do dock do mapa, só com as cenas (a marca fica na barra da esquerda); a de agora fica marcada e enche no tempo dela */
function Dock({ cenas, indice, seguro }: { cenas: Cena[]; indice: number; seguro: Medida["seguro"] }) {
  return (
    <nav
      aria-label="Cenas"
      className="absolute flex -translate-x-1/2 items-center gap-0.5 rounded-md border border-border bg-card px-1 shadow-control"
      // no meio do mapa, não da tela: a barra da esquerda ocupa a sua parte
      // no meio da parte segura do mapa
      style={{ bottom: MARGEM + seguro.y, height: ALTURA_DOCK, left: `calc(${LARGURA_VISTA + seguro.esquerda}px + (100% - ${LARGURA_VISTA + seguro.esquerda + seguro.direita}px) / 2)` }}
    >
      {cenas.map((c, i) => {
        const Icone = ICONE_CENA[c.id]
        const ativa = i === indice
        return (
          <div
            key={`${c.id}-${i}`}
            className={`relative flex h-[26px] min-w-10 flex-col items-center justify-center gap-px overflow-hidden rounded px-2 transition-colors duration-300 ${ativa ? "bg-accent text-foreground" : "text-muted-foreground"}`}
          >
            <Icone className="h-2.5 w-2.5" aria-hidden />
            <span className="whitespace-nowrap text-[7px] leading-none">{c.id === "abertura" ? "Agora" : c.titulo}</span>
            {ativa && (
              <motion.span
                key={`enche-${indice}`}
                data-enche
                aria-hidden
                className="absolute bottom-0 left-0 h-px w-full origin-left bg-primary"
                // `transform` inteiro, não `scaleX`: assim o navegador anima sozinho, fora do JavaScript, a cena toda
                initial={{ transform: "scaleX(0)" }}
                animate={{ transform: "scaleX(1)" }}
                transition={{ duration: c.segundos, ease: "linear" }}
              />
            )}
          </div>
        )
      })}
    </nav>
  )
}

/**
 * o que o satélite diz para a cena da chuva: a frase da imagem mais nova, com a nuvem que vem chegando (ou indo), e de quando são
 * as imagens que passam no mapa
 */
function sateliteDaCena(nuvens: Nuvens, deAgora: boolean, indice: number): SateliteDaCena {
  if (nuvens.estado === "carregando") return "carregando"
  const ultima = nuvens.quadros[nuvens.quadros.length - 1]
  if (!ultima || !deAgora) return "sem-imagem"
  const f = fraseDoSatelite(ultima.leitura, tendencia(nuvens.quadros.map((q) => q.leitura), ESPACO_NUVENS_MIN))
  return {
    tom: f.tom,
    frase: f.frase,
    chuvaNoMunicipio: ultima.leitura.dentro != null,
    de: nuvens.quadros[0].quando,
    ate: ultima.quando,
    indice,
    total: nuvens.quadros.length,
    classes: [...new Set(nuvens.quadros.flatMap((q) => q.leitura.classes))],
  }
}

// ── O que o mapa mostra além das camadas ──────────────────────────────────────────────────────────────────────────────

const mmTexto = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 })

/** o que o círculo da estação mostra: a temperatura agora, ou a chuva das 24 horas */
type ModoClima = "temperatura" | "chuva"

/**
 * o número de chuva no círculo: traço sem leitura, senão a medida com a unidade pequena embaixo. Sem chuva é 0 mm, não "seco"
 * (correção: "não faz sentido, é 0, a medida usada pra isso"): a estação mede, e o número diz o que ela mediu.
 */
function NumeroDeChuva({ valor, unidade }: { valor: number | null; unidade: string }) {
  if (valor == null) return <span className="text-[11px] font-semibold leading-none">–</span>
  return (
    <span className="flex flex-col items-center gap-px">
      <span className="text-[10px] font-semibold tabular-nums leading-none tracking-tight">{mmTexto(valor)}</span>
      <span className="text-[7px] font-medium leading-none">{unidade}</span>
    </span>
  )
}

/**
 * a estação do tempo no mapa: um círculo em cima do lugar dela com o número da cena dentro (a temperatura agora, ou a chuva das
 * 24 horas na cena "Chuva e previsão"). A cor diz o tamanho do número antes de ler: mais quente, vermelho mais intenso; mais
 * chuva, azul mais intenso. Número em Plex Sans seminegrito, não em mono: sozinho num selo ele não alinha com nada, e a mono
 * (larga, com serifa no 1) ficava espremida no círculo (DESIGN.md 5, exceção). Na troca de cena o número faz crossfade e a cor desliza, sem piscar (DESIGN.md 8.1).
 */
function CirculoClima({ estacao: e, modo, escala, visivel = true }: { estacao: EstacaoClima; modo: ModoClima; escala: number; visivel?: boolean }) {
  const reduzir = useReducedMotion()
  const { fundo, textoClaro } =
    modo === "chuva" ? corDoClima(intensidadeChuva(e.chuva24h), "var(--color-water)")
    : corDoClima(intensidadeCalor(e.temperatura), "var(--color-crit)")
  const chave = modo
  const numero = modo === "chuva" ? (
    <NumeroDeChuva valor={e.chuva24h} unidade="mm" />
  ) : (
    <span className="text-[11px] font-semibold tabular-nums leading-none tracking-tight">{e.temperatura != null ? `${Math.round(e.temperatura)}°` : "–"}</span>
  )
  return (
    // nas cenas das ações o círculo encolhe e sai (cobria os pontos das ações, e a temperatura não diz nada ali); volta crescendo
    <motion.div
      style={{ zoom: escala }}
      className="relative"
      initial={false}
      animate={visivel ? { opacity: 1, scale: 1 } : { opacity: 0, scale: reduzir ? 1 : 0.6 }}
      transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <div
        className={`relative h-7 w-7 rounded-full shadow-control ring-2 ring-card transition-[background-color,color] duration-700 ease-out ${textoClaro ? "text-card" : "text-foreground"}`}
        style={{ background: fundo }}
      >
        <AnimatePresence initial={false}>
          <motion.span
            key={chave}
            className="absolute inset-0 flex items-center justify-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduzir ? 0 : 0.4 }}
          >
            {numero}
          </motion.span>
        </AnimatePresence>
      </div>
    </motion.div>
  )
}

/**
 * o número do imóvel no mapa, o mesmo da lista do painel, na mesma cor quando é a vez dele: liga a linha ao lugar sem ler nome.
 * Fica no mapa o tempo todo e só aparece na cena do assunto dele: entra crescendo e sai encolhendo (8.1), nada brota nem some de vez.
 */
/** onde a estrada de terra cruza o rio: um ponto grafite pequeno com anel branco, só na vez da fazenda (a amostra da legenda é igual) */
function PontoDaTravessia({ visivel, escala }: { visivel: boolean; escala: number }) {
  const reduzir = useReducedMotion()
  return (
    <motion.div
      style={{ zoom: escala }}
      initial={false}
      animate={visivel ? { opacity: 1, scale: 1 } : { opacity: 0, scale: reduzir ? 1 : 0.4 }}
      transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <span className="block h-3.5 w-3.5 rounded-full bg-foreground shadow-control ring-2 ring-card" />
    </motion.div>
  )
}

function NumeroDoImovel({ numero, visivel, escala }: { numero: number; visivel: boolean; escala: number }) {
  const reduzir = useReducedMotion()
  return (
    <motion.div
      style={{ zoom: escala }}
      initial={false}
      animate={visivel ? { opacity: 1, scale: 1 } : { opacity: 0, scale: reduzir ? 1 : 0.6 }}
      transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-card font-mono text-[11px] font-semibold tabular-nums text-foreground shadow-control ring-2 ring-card">
        {numero}
      </span>
    </motion.div>
  )
}

/**
 * o nome do imóvel da vez, em cima da borda norte dele: legível a três metros da TV (pedido: "o nome da fazenda precisa ficar
 * mais evidente"). Fica fora do meio do imóvel para não cobrir os focos e os alertas; entra crescendo e sai encolhendo (8.1)
 */
function NomeDoImovel({ numero, nome, visivel, escala }: { numero: number; nome: string; visivel: boolean; escala: number }) {
  const reduzir = useReducedMotion()
  return (
    <motion.div
      style={{ zoom: escala, transformOrigin: "50% 100%" }}
      initial={false}
      animate={visivel ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: reduzir ? 1 : 0.85, y: reduzir ? 0 : 6 }}
      transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <div className="flex max-w-[420px] items-center gap-2 rounded-full bg-bonito py-1.5 pl-1.5 pr-4 text-card shadow-control ring-2 ring-card">
        <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-card font-mono text-[11px] font-semibold tabular-nums text-bonito">
          {numero}
        </span>
        <span className="truncate text-base font-semibold leading-tight">{nome}</span>
      </div>
    </motion.div>
  )
}

/**
 * as etiquetas do mapa: cada estação de tempo com a temperatura e a chuva medida; sem estação de tempo, a chuva estimada no meio do
 * município; o número dos imóveis que as cenas dos focos e do desmatamento aproximam; os pontos dos rios só na cena deles (pedido:
 * "tira esse 'Rio Formoso · água um pouco turva' do mapa aparecendo toda hora": o estado do rio tem a cena dele)
 */
function marcasDoMapa(
  dados: DadosTela, hoje: Date, escala: number, modo: ModoClima,
  /** os imóveis da volta de cada cena, na ordem da lista do painel */
  voltas: Record<"focos" | "desmatamento", string[]>, cenaDeImoveis: AssuntoImovel | null, imovelAtivo: string | null,
  /** os pontos de medição dos rios, na ordem da cena; na cena dos rios ganham número e, na vez de cada um, o nome */
  rios: { pontos: PontoDeRio[]; naCena: boolean; daVez: string | null },
  /** as ações em aberto; na cena delas os pontos aparecem, cada um na cor da prioridade, o da vez maior */
  acoes: { todas: AcaoTela[]; naCena: boolean; daVez: number | null },
  /** as fazendas da cena das margens, na ordem da lista: o número na visão; o nome e as travessias da estrada de terra na vez dela */
  margens: { ordem: string[]; naCena: boolean; daVez: string | null },
): Marca[] {
  const marcas: Marca[] = []
  margens.ordem.forEach((cod, i) => {
    const f = dados.margens?.fazendas.find((x) => x.cod === cod)
    if (!f) return
    const daVez = margens.naCena && margens.daVez === cod
    marcas.push({
      id: `margem-${cod}`,
      ponto: f.centro ?? pontoDaMargem(f),
      ancora: "center",
      conteudo: <NumeroDoImovel numero={i + 1} visivel={margens.naCena && !margens.daVez} escala={escala} />,
    })
    marcas.push({
      id: `margem-nome-${cod}`,
      // o nome vai em cima de tudo o que a vez mostra (as margens e as travessias): não cobre nenhum deles
      ponto: ((c) => [(c[0] + c[2]) / 2, c[3]] as [number, number])(oQueAFazendaMostra(f)),
      ancora: "bottom",
      deslocar: [0, -18],
      conteudo: <NomeDoImovel numero={i + 1} nome={nomeCurtoDaMargem(f, 40)} visivel={daVez} escala={escala} />,
    })
    f.travessias.forEach((ponto, k) => {
      marcas.push({ id: `margem-travessia-${cod}-${k}`, ponto, ancora: "center", conteudo: <PontoDaTravessia visivel={daVez} escala={escala} /> })
    })
  })
  for (const a of acoes.todas) {
    marcas.push({
      id: `acao-${a.id}`,
      ponto: a.ponto,
      ancora: "center",
      conteudo: (
        <PontoDaAcao
          cor={a.prioridade === "imediata" ? "var(--color-crit)" : "var(--color-warn)"}
          visivel={acoes.naCena && !a.foraDoMunicipio}
          daVez={acoes.daVez === a.id}
          escala={escala}
        />
      ),
    })
  }
  rios.pontos.forEach((p, i) => {
    if (!p.ponto) return
    const daVez = rios.naCena && rios.daVez === p.id
    marcas.push({
      id: `rio-${p.id}`,
      ponto: p.ponto,
      ancora: "center",
      conteudo: <NumeroDoImovel numero={i + 1} visivel={rios.naCena && !daVez} escala={escala} />,
    })
    // na vez dele, o lugar exato da medida: um ponto da cor da água embaixo do nome (pedido: "mostrar onde é o ponto de coleta")
    marcas.push({
      id: `rio-ponto-${p.id}`,
      ponto: p.ponto,
      ancora: "center",
      conteudo: <PontoDaAcao cor="var(--color-water)" visivel={daVez} daVez={false} escala={escala} />,
    })
    marcas.push({
      id: `rio-nome-${p.id}`,
      ponto: p.ponto,
      ancora: "bottom",
      deslocar: [0, -14],
      conteudo: <NomeDoImovel numero={i + 1} nome={`${p.titulo}: ${p.estado.resumo.toLowerCase()}`} visivel={daVez} escala={escala} />,
    })
  })
  for (const assunto of ["focos", "desmatamento"] as const) {
    voltas[assunto].forEach((cod, i) => {
      const imovel = (dados.imoveis ?? []).find((x) => x.cod === cod)
      if (!imovel) return
      const naCena = cenaDeImoveis === assunto
      const daVez = naCena && imovelAtivo === cod
      // na visão do mês, o número no meio do imóvel; na vez dele, o número sai e o nome entra na borda de cima
      marcas.push({
        id: `imovel-${assunto}-${cod}`,
        ponto: imovel.centro,
        ancora: "center",
        conteudo: <NumeroDoImovel numero={i + 1} visivel={naCena && !daVez} escala={escala} />,
      })
      marcas.push({
        id: `imovel-nome-${assunto}-${cod}`,
        ponto: [(imovel.bbox[0] + imovel.bbox[2]) / 2, imovel.bbox[3]],
        ancora: "bottom",
        deslocar: [0, -10],
        conteudo: <NomeDoImovel numero={i + 1} nome={nomeDoImovel(imovel)} visivel={daVez} escala={escala} />,
      })
    })
  }
  for (const e of dados.clima) {
    marcas.push({
      id: `clima-${e.id}`,
      ponto: e.ponto,
      // o círculo é a estação: o meio dele fica em cima do lugar dela
      ancora: "center",
      conteudo: <CirculoClima estacao={e} modo={modo} escala={escala} visivel={!acoes.naCena && !rios.naCena && !margens.naCena} />,
    })
  }
  // a estação da ANA no Miranda também tem pluviômetro: na cena da chuva ela entra com as do tempo (pedido), só com a chuva
  // (ela não mede temperatura, então nas outras cenas não aparece)
  for (const t of dados.rios ?? []) {
    const chuva24h = chuva24hNaEstacao(t, hoje)
    if (chuva24h == null) continue
    const estacao: EstacaoClima = {
      id: `ana-${t.estacao}`, ponto: t.ponto, temperatura: null, tMax24h: null, tMin24h: null, chuva24h, chuvaAgora: null,
      ventoDe: null, ventoKmh: null, leituraEm: t.leituras[t.leituras.length - 1].quando,
    }
    marcas.push({
      id: `clima-${estacao.id}`,
      ponto: t.ponto,
      ancora: "center",
      conteudo: <CirculoClima estacao={estacao} modo={modo} escala={escala} visivel={modo === "chuva" && !acoes.naCena && !rios.naCena} />,
    })
  }
  const chuva = dados.previsao?.chuva24h
  if (dados.clima.length === 0 && chuva != null && Number.isFinite(chuva)) {
    marcas.push({
      id: "chuva",
      ponto: dados.regiao.centro,
      ancora: "center",
      conteudo: (
        <div style={{ zoom: escala }} className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-card px-3 py-2 shadow-control">
          <CloudRain className="h-4 w-4 flex-none" style={{ color: "var(--color-water)" }} aria-hidden />
          {chuva < 0.2 ? (
            <span className="text-sm font-medium">Não choveu nas últimas 24 horas</span>
          ) : (
            <>
              <span className="font-mono text-base font-medium tabular-nums">{mmTexto(chuva)} mm</span>
              <span className="text-xs text-muted-foreground">de chuva nas últimas 24 horas</span>
            </>
          )}
        </div>
      ),
    })
  }
  return marcas
}

/**
 * a legenda diz só o essencial (pedido: "confunde demais a cabeça, reduza o número de coisas dessa legenda"): os vizinhos saem
 * (o tracejado fala sozinho), as três classes de unidade de conservação viram uma, e foco e desmatamento são um item cada, dos
 * últimos 30 dias
 */
type ItemLegenda =
  | "limite" | "unidades" | "rios" | "foco" | "imovel-focos" | "alerta" | "imovel-desmatamento" | "margem" | "travessia" | "clima" | "chuva" | "nuvens" | "tempestade"

const TEXTO_LEGENDA: Record<ItemLegenda, string> = {
  limite: "Limite do município",
  unidades: "Unidade de conservação",
  rios: "Rio principal",
  foco: "Foco de calor, últimos 30 dias",
  "imovel-focos": "Imóvel rural com foco",
  alerta: "Desmatamento, últimos 30 dias",
  "imovel-desmatamento": "Imóvel rural com desmatamento",
  margem: "Margem de rio sem mata",
  travessia: "Estrada de terra cruzando o rio",
  clima: "Temperatura: mais quente, mais vermelho",
  chuva: "Chuva em 24 horas: mais azul, mais chuva",
  nuvens: "Nuvem de chuva: mais azul, mais chuva",
  tempestade: "Nuvem de tempestade",
}

function itensDaLegenda(
  unidades: boolean,
  rios: boolean,
  focos: boolean,
  alertas: boolean,
  /** o que os círculos das estações mostram (null: nenhum círculo no mapa) */
  clima: ModoClima | null,
  /** os imóveis do assunto da cena (só nas cenas dos focos e do desmatamento) */
  imoveis: AssuntoImovel | null,
  /** as classes de chuva nas nuvens que passam: só o que está desenhado (sem nuvem de chuva, nada; a tempestade é vermelha, à parte) */
  nuvens: ClasseChuva[],
  /** as margens de rio sem mata (a cena delas) e, na vez de uma fazenda com elas, as travessias da estrada de terra */
  margens: boolean,
  travessias: boolean,
): ItemLegenda[] {
  const itens: ItemLegenda[] = ["limite"]
  if (unidades) itens.push("unidades")
  if (rios) itens.push("rios")
  if (focos) itens.push("foco")
  if (imoveis === "focos") itens.push("imovel-focos")
  if (alertas) itens.push("alerta")
  if (imoveis === "desmatamento") itens.push("imovel-desmatamento")
  if (margens) itens.push("margem")
  if (travessias) itens.push("travessia")
  if (clima) itens.push(clima === "chuva" ? "chuva" : "clima")
  if (nuvens.some((c) => c !== "tempestade")) itens.push("nuvens")
  if (nuvens.includes("tempestade")) itens.push("tempestade")
  return itens
}

/** a amostra é fiel ao mapa (6.2): mesma cor, mesma intensidade */
function Amostra({ item }: { item: ItemLegenda }) {
  switch (item) {
    case "limite":
      return <span className="h-[3px] w-4 rounded-full bg-card ring-1 ring-foreground/40" />
    // as três classes do mapa numa amostra só, em faixas com os mesmos tons e o mesmo véu, com o fio branco; na legenda branca,
    // um anel grafite bem leve deixa o fio ser visto
    case "unidades": {
      const veu = (cor: string) => `color-mix(in srgb, var(${cor}) ${OPACIDADE_UNIDADES * 100}%, transparent)`
      return (
        <span
          className="h-3 w-3 rounded-[2px] border border-card ring-1 ring-foreground/15"
          style={{ background: `linear-gradient(135deg, ${veu("--color-primary")} 0 33%, ${veu("--color-water")} 33% 66%, ${veu("--color-mineral")} 66%)` }}
        />
      )
    }
    case "rios":
      return <span className="h-[3px] w-4 rounded-full" style={{ background: "var(--color-water)" }} />
    case "foco":
      return <span className="h-2 w-2 rounded-full" style={{ background: "var(--color-crit)", boxShadow: "0 0 0 1px color-mix(in srgb, var(--color-foreground) 20%, transparent)" }} />
    // o véu vermelho leve e o fio branco do mapa; na legenda branca, um anel grafite por fora deixa o fio ser visto
    case "imovel-focos":
      return <span className="h-3 w-3 rounded-[2px] border border-card ring-1 ring-foreground/30" style={{ background: "color-mix(in srgb, var(--color-crit) 22%, transparent)" }} />
    case "imovel-desmatamento":
      return <span className="h-3 w-3 rounded-[2px] border border-card ring-1 ring-foreground/30" style={{ background: "color-mix(in srgb, var(--color-warn) 22%, transparent)" }} />
    // o ocre do mapa, no mesmo tanto
    case "margem":
      return <span className="h-3 w-3 rounded-[2px]" style={{ background: `color-mix(in srgb, var(--color-warn) ${OPACIDADE_MARGEM * 100}%, transparent)` }} />
    // o ponto grafite com anel branco do mapa; na legenda branca, um halo grafite leve deixa o anel ser visto
    case "travessia":
      return <span className="h-2.5 w-2.5 rounded-full bg-foreground ring-2 ring-card" style={{ boxShadow: "0 0 0 3px color-mix(in srgb, var(--color-foreground) 20%, transparent)" }} />
    case "alerta":
      return <span className="h-3 w-3 rounded-[2px] border border-foreground" style={{ background: "color-mix(in srgb, var(--color-warn) 65%, transparent)" }} />
    // do leve ao cheio, como os círculos no mapa
    case "clima":
      return <span className="h-3.5 w-3.5 rounded-full ring-1 ring-foreground/20" style={{ background: `linear-gradient(135deg, color-mix(in srgb, var(--color-crit) ${MISTURA_LEVE}%, var(--color-card)), var(--color-crit))` }} />
    case "chuva":
      return <span className="h-3.5 w-3.5 rounded-full ring-1 ring-foreground/20" style={{ background: `linear-gradient(135deg, color-mix(in srgb, var(--color-water) ${MISTURA_LEVE}%, var(--color-card)), var(--color-water))` }} />
    // a nuvem no mapa: do azul claro ao cheio, sem contorno
    case "nuvens":
      return <span className="h-3 w-3.5 rounded-full" style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--color-water) 40%, var(--color-card)), var(--color-water))" }} />
    case "tempestade":
      return <span className="h-3 w-3.5 rounded-full" style={{ background: "var(--color-crit)" }} />
  }
}

/**
 * a legenda do mapa: só o que está desenhado agora. É consulta, não notícia: pequena, translúcida, sem borda e em cinza, para
 * não disputar o olhar com o painel e com o mapa (correção: "pode ser menor e mais discreta")
 */
function Legenda({ itens, seguro }: { itens: ItemLegenda[]; seguro: Medida["seguro"] }) {
  return (
    // sem desfoque por trás: em cima do mapa, que se redesenha a cada quadro do voo, o desfoque seria refeito a cada quadro pela TV
    <div className="absolute rounded-lg bg-card/80 px-2 py-1.5 shadow-control" style={{ right: MARGEM + seguro.direita, bottom: MARGEM + 16 + seguro.y }}>
      <ul>
        <AnimatePresence initial={false}>
          {itens.map((i) => (
            <motion.li
              key={i}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
              className="overflow-hidden"
            >
              <span className="flex items-center gap-1.5 py-px text-[10px] leading-tight text-muted-foreground">
                <span className="flex w-3.5 flex-none items-center justify-center">
                  <Amostra item={i} />
                </span>
                {TEXTO_LEGENDA[i]}
              </span>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </div>
  )
}
