"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { format } from "date-fns"
import { ptBR } from "date-fns/locale"
import { Skeleton } from "@/components/ui/skeleton"
import { TOM_COR } from "@/components/situacao/estado"
import { CloudRain } from "lucide-react"
import {
  alertaDoMes,
  desatualizado,
  estadoEstacao,
  focoDesdeOntem,
  intensidadeCalor,
  intensidadeChuva,
  montarBoletim,
  type Cena,
  type DadosTela,
  type EstacaoClima,
  type UnidadeTela,
} from "@/lib/tela/boletim"
import { fraseDoSatelite, tendencia, type ClasseChuva } from "@/lib/tela/nuvens"
import { MapaTela, OPACIDADE_UNIDADES, type Marca, type NuvensMapa } from "./mapa-tela"
import { CorpoDaCena, ICONE_CENA, type SateliteDaCena } from "./cenas"
import { MISTURA_LEVE, corDoClima } from "./cor-clima"
import { ESPACO_NUVENS_MIN, NUVEM_VELHA_MS, useNuvens, useQuadroDaAnimacao, type Nuvens } from "./use-nuvens"

// A tela (TV que fica ligada sozinha na sala de quem acompanha o município). Ninguém toca nela: abre com a visão geral, passa as
// cenas que têm novidade e volta ao começo. É o Prisma, não um cartaz: o mapa é a tela, e por cima dele as mesmas peças do mapa
// principal (o painel da Situação, o dock), no tamanho do produto. A TV amplia tudo junto (ESCALA), para ler a
// três metros sem desmontar as proporções. A regra das frases e da ordem é pura e testada (lib/tela/boletim.ts).

/** a tela é desenhada para esta altura e ampliada até a altura da TV: 1080 px fica 1,64 vez maior */
const ALTURA_DESENHO = 660
const MARGEM = 16
/** a barra da esquerda: sólida, de cima a baixo; o mapa fica com o resto */
const LARGURA_PAINEL = 400
/** o passador das cenas: 40% menor que o dock do mapa principal (era 56); é sinal de onde estamos, não conteúdo */
const ALTURA_DOCK = 34

/** de quanto em quanto a TV busca o boletim de novo */
const BUSCA_MS = 10 * 60_000
/** depois de uma falha, tenta de novo mais cedo */
const NOVA_TENTATIVA_MS = 60_000
/** a TV fica ligada dias: recarrega a página de tempos em tempos, sempre na abertura, para pegar versão nova e soltar memória */
const RECARREGAR_MS = 6 * 3600_000

type Carga =
  | { estado: "carregando" }
  | { estado: "erro" }
  | { estado: "pronto"; dados: DadosTela }

function useBoletim(regiaoId: number): Carga {
  const [carga, setCarga] = useState<Carga>({ estado: "carregando" })
  useEffect(() => {
    let vivo = true
    let espera: ReturnType<typeof setTimeout>
    const buscar = async () => {
      try {
        const r = await fetch(`/api/tela/boletim?regiao_id=${regiaoId}`, { cache: "no-store" })
        const json = await r.json()
        if (!r.ok || !json?.success) throw new Error(String(r.status))
        if (!vivo) return
        setCarga({ estado: "pronto", dados: json.data as DadosTela })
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

/** quanto a tela inteira é ampliada para a TV */
function useEscala(): number {
  const [escala, setEscala] = useState(1)
  useEffect(() => {
    const medir = () => setEscala(Math.max(1, window.innerHeight / ALTURA_DESENHO))
    medir()
    window.addEventListener("resize", medir)
    return () => window.removeEventListener("resize", medir)
  }, [])
  return escala
}

export function TelaTV({ regiaoId }: { regiaoId: number }) {
  const carga = useBoletim(regiaoId)
  const agora = useAgora()
  const escala = useEscala()
  const minuto = Math.floor(agora.getTime() / 60_000)
  const dados = carga.estado === "pronto" ? carga.dados : null
  // a regra roda de novo a cada minuto: "há 3 dias" e "amanhã" andam com o relógio entre uma busca e outra
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const boletim = useMemo(() => (dados ? montarBoletim(dados, new Date()) : null), [dados, minuto])
  const [indice, setIndice] = useState(0)
  const inicio = useRef(Date.now())

  const cenas = boletim?.cenas ?? []
  const atual = cenas[Math.min(indice, Math.max(cenas.length - 1, 0))] ?? null

  // o boletim é refeito a cada minuto; a contagem da cena não recomeça por isso: depende só de qual cena está no ar
  const segundos = useRef(0)
  segundos.current = atual?.segundos ?? 0
  const total = cenas.length
  const idAtual = atual?.id ?? null
  useEffect(() => {
    if (!idAtual || total === 0) return
    const t = setTimeout(() => {
      const proximo = (indice + 1) % total
      if (proximo === 0 && Date.now() - inicio.current > RECARREGAR_MS) {
        window.location.reload()
        return
      }
      setIndice(proximo)
    }, segundos.current * 1000)
    return () => clearTimeout(t)
  }, [idAtual, indice, total])

  // o mesmo enquadramento não faz o mapa voar de novo
  const chaveEnquadrar = atual?.enquadrar.join(",") ?? ""
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const enquadrar = useMemo(() => atual?.enquadrar ?? null, [chaveEnquadrar])
  const folga = {
    top: (MARGEM + 24) * escala,
    right: (MARGEM + 24) * escala,
    bottom: (MARGEM * 2 + ALTURA_DOCK + 16) * escala,
    left: (LARGURA_PAINEL + MARGEM + 24) * escala,
  }

  const velho = dados ? desatualizado(dados.geradoEm, agora) : false

  // as nuvens do satélite: preparadas desde a abertura, aparecem só na cena da chuva, com as duas últimas horas passando
  const chaveRegiao = dados ? `${dados.regiao.id}:${dados.regiao.bbox.join(",")}` : ""
  const regiaoNuvens = useMemo(
    () => (dados ? { bbox: dados.regiao.bbox, contorno: dados.regiao.contorno, centro: dados.regiao.centro } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chaveRegiao],
  )
  const nuvens = useNuvens(regiaoNuvens)
  const naChuva = atual?.id === "tempo"
  const ultimaNuvem = nuvens.quadros[nuvens.quadros.length - 1] ?? null
  // a imagem que não é mais de agora não aparece como se fosse (a NASA atrasou, ou caiu a conexão)
  const nuvemDeAgora = ultimaNuvem != null && agora.getTime() - ultimaNuvem.quando.getTime() <= NUVEM_VELHA_MS
  const quadroNuvem = useQuadroDaAnimacao(nuvens.quadros.length, naChuva && nuvemDeAgora, nuvens.completo)
  const nuvensMapa: NuvensMapa | null = nuvens.cantos
    ? { quadros: nuvens.quadros.map((q) => ({ id: String(q.quando.getTime()), url: q.url })), cantos: nuvens.cantos, atual: quadroNuvem, visivel: naChuva && nuvemDeAgora }
    : null
  const satelite = sateliteDaCena(nuvens, nuvemDeAgora)

  // o mapa mostra tudo o que temos, o tempo todo; a idade fica na intensidade (o recente cheio, o velho claro)
  const hoje = new Date(minuto * 60_000)
  const focosMapa = useMemo(
    () => (dados?.focos ?? []).map((f) => ({ ponto: [f.lon, f.lat] as [number, number], recente: focoDesdeOntem(f, hoje) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dados, minuto],
  )
  const alertasMapa = useMemo(
    () => (dados?.alertas ?? []).map((a) => ({ geometria: a.geometria, recente: alertaDoMes(a, hoje) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dados, minuto],
  )
  // na cena da chuva o círculo de cada estação mostra a chuva das 24 horas; nas outras, a temperatura agora
  const modoClima: ModoClima = atual?.id === "tempo" ? "chuva" : "temperatura"
  const marcas = dados ? marcasDoMapa(dados, hoje, escala, modoClima) : []
  const legenda = dados
    ? itensDaLegenda(
        dados.regiao.vizinhos != null, dados.regiao.unidades, focosMapa, alertasMapa, marcas.some((m) => m.id.startsWith("estacao-")), marcas.some((m) => m.id.startsWith("clima-")), modoClima,
        nuvensMapa?.visivel ? nuvens.quadros.flatMap((q) => q.leitura.classes) : null,
      )
    : []
  const tempoNuvens = nuvensMapa?.visivel && nuvens.quadros.length > 0
    ? { de: nuvens.quadros[0].quando, ate: nuvens.quadros[nuvens.quadros.length - 1].quando, indice: quadroNuvem, total: nuvens.quadros.length, completo: nuvens.completo }
    : null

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
        />
      )}

      {/* tudo o que fica por cima do mapa, no tamanho do produto, ampliado junto */}
      <div className="pointer-events-none absolute left-0 top-0" style={{ zoom: escala, width: `${100 / escala}vw`, height: `${100 / escala}vh` }}>
        <div className="relative h-full w-full">
          <Painel
            regiao={dados?.regiao ?? null}
            cena={atual}
            indice={indice}
            carga={carga.estado}
            corpo={atual && dados ? <CorpoDaCena cena={atual} dados={dados} hoje={new Date()} satelite={satelite} /> : null}
            hora={<Hora agora={agora} geradoEm={dados?.geradoEm ?? null} velho={velho} />}
          />
          {cenas.length > 0 && <Dock cenas={cenas} indice={indice} />}
          {legenda.length > 0 && <Legenda itens={legenda} tempoNuvens={tempoNuvens} />}
          <p className="absolute bottom-2 right-4 text-[11px] text-muted-foreground">Imagem de satélite: Esri</p>
        </div>
      </div>
    </div>
  )
}

function Painel({ regiao, cena, indice, carga, corpo, hora }: {
  regiao: DadosTela["regiao"] | null
  cena: Cena | null
  indice: number
  carga: Carga["estado"]
  corpo: React.ReactNode
  hora: React.ReactNode
}) {
  const reduzir = useReducedMotion()
  return (
    <section
      className="absolute inset-y-0 left-0 flex flex-col overflow-hidden border-r border-border bg-card"
      style={{ width: LARGURA_PAINEL }}
    >
      {/* cabeçalho de uma linha (19.2): quem é e de que fala a cena; a hora fica ao lado, discreta (o estado de cada assunto já está
          nos cartões, um "Atenção" geral aqui só repetia) */}
      <header className="flex h-14 flex-none items-center gap-3 border-b border-border px-4">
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
              {cena ? (cena.id === "abertura" ? `${regiao?.nome ?? ""} agora` : cena.titulo) : "Preparando o boletim"}
            </motion.h1>
          </AnimatePresence>
          <p className="truncate text-xs text-muted-foreground">{regiao ? `${regiao.nome}${regiao.uf ? ` · ${regiao.uf}` : ""}` : "Carregando o município"}</p>
        </div>
        {hora}
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden bg-muted/50">
        {carga === "carregando" && (
          <div className="space-y-4 p-4" aria-busy>
            {[0, 1, 2].map((i) => (
              <div key={i} className="rounded-lg border border-border bg-card p-4">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="mt-3 h-5 w-3/4" />
              </div>
            ))}
          </div>
        )}
        {carga === "erro" && (
          <div className="p-4">
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="text-base font-semibold">Não conseguimos carregar o boletim</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Tentamos de novo sozinhos em um minuto.</p>
            </div>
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
              className="space-y-3 p-4"
            >
              {corpo}
              {/* a fonte fica junto do que ela explica, logo abaixo dos cartões, baixinho; a abertura não tem uma fonte só e não diz nada */}
              {cena.fonte && <p className="px-1 text-[10px] text-muted-foreground">Dados: {cena.fonte}</p>}
            </motion.div>
          </AnimatePresence>
        )}
      </div>

      {/* a marca assina a barra, embaixo e baixinho: está lá, sem pedir atenção */}
      <footer className="flex h-10 flex-none items-center gap-1.5 bg-muted/50 px-5 text-muted-foreground">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-01.jpeg" alt="" className="h-4 w-4 rounded-sm object-cover opacity-60 mix-blend-multiply" />
        <span className="whitespace-nowrap text-[11px] font-medium tracking-wide">GEO PRISMA</span>
      </footer>
    </section>
  )
}

/** a hora, no canto do cabeçalho: está lá para quem quiser, sem disputar com a cena */
function Hora({ agora, geradoEm, velho }: { agora: Date; geradoEm: string | null; velho: boolean }) {
  const dia = format(agora, "EEEE, d 'de' MMM", { locale: ptBR }).replace("-feira", "")
  return (
    <div className="flex-none text-right text-[10px] leading-tight text-muted-foreground">
      <p>
        <span className="font-mono font-medium tabular-nums">{format(agora, "HH:mm")}</span> · {dia}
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
function Dock({ cenas, indice }: { cenas: Cena[]; indice: number }) {
  return (
    <nav
      aria-label="Cenas"
      className="absolute flex -translate-x-1/2 items-center gap-0.5 rounded-md border border-border bg-card px-1 shadow-control"
      // no meio do mapa, não da tela: a barra da esquerda ocupa a sua parte
      style={{ bottom: MARGEM, height: ALTURA_DOCK, left: `calc(${LARGURA_PAINEL}px + (100% - ${LARGURA_PAINEL}px) / 2)` }}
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
                aria-hidden
                className="absolute bottom-0 left-0 h-px w-full origin-left bg-primary"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: c.segundos, ease: "linear" }}
              />
            )}
          </div>
        )
      })}
    </nav>
  )
}

/** o que o satélite diz para a cena da chuva: a frase da imagem mais nova, com a nuvem que vem chegando (ou indo) */
function sateliteDaCena(nuvens: Nuvens, deAgora: boolean): SateliteDaCena {
  if (nuvens.estado === "carregando") return "carregando"
  const ultima = nuvens.quadros[nuvens.quadros.length - 1]
  if (!ultima || !deAgora) return "sem-imagem"
  const f = fraseDoSatelite(ultima.leitura, tendencia(nuvens.quadros.map((q) => q.leitura), ESPACO_NUVENS_MIN))
  return { tom: f.tom, frase: f.frase, chuvaNoMunicipio: ultima.leitura.dentro != null }
}

// ── O que o mapa mostra além das camadas ──────────────────────────────────────────────────────────────────────────────

const mmTexto = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 })

type ModoClima = "temperatura" | "chuva"

/**
 * a estação do tempo no mapa: um círculo em cima do lugar dela com o número da cena dentro (a temperatura agora, ou a chuva das
 * 24 horas na cena "Chuva e previsão"). A cor diz o tamanho do número antes de ler: mais quente, vermelho mais intenso; mais
 * chuva, azul mais intenso. Número em Plex Sans seminegrito, não em mono: sozinho num selo ele não alinha com nada, e a mono
 * (larga, com serifa no 1) ficava espremida no círculo (DESIGN.md 5, exceção). Na troca de cena o número faz crossfade e a cor desliza, sem piscar (DESIGN.md 8.1).
 */
function CirculoClima({ estacao: e, chuva, escala }: { estacao: EstacaoClima; chuva: boolean; escala: number }) {
  const reduzir = useReducedMotion()
  const { fundo, textoClaro } = chuva
    ? corDoClima(intensidadeChuva(e.chuva24h), "var(--color-water)")
    : corDoClima(intensidadeCalor(e.temperatura), "var(--color-crit)")
  const chave = chuva ? "chuva" : "temperatura"
  const numero = chuva ? (
    e.chuva24h == null ? (
      <span className="text-[11px] font-semibold leading-none">–</span>
    ) : e.chuva24h < 0.2 ? (
      <span className="text-[9px] font-semibold leading-none">seco</span>
    ) : (
      <span className="flex flex-col items-center gap-px">
        <span className="text-[10px] font-semibold tabular-nums leading-none tracking-tight">{mmTexto(e.chuva24h)}</span>
        <span className="text-[7px] font-medium leading-none">mm</span>
      </span>
    )
  ) : (
    <span className="text-[11px] font-semibold tabular-nums leading-none tracking-tight">{e.temperatura != null ? `${Math.round(e.temperatura)}°` : "–"}</span>
  )
  return (
    <div style={{ zoom: escala }} className="relative">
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
    </div>
  )
}

/**
 * as etiquetas do mapa: cada estação de tempo com a temperatura e a chuva medida, cada ponto de coleta com o estado do rio; sem
 * estação de tempo, a chuva estimada no meio do município
 */
function marcasDoMapa(dados: DadosTela, hoje: Date, escala: number, modo: ModoClima): Marca[] {
  const marcas: Marca[] = []
  for (const e of dados.clima) {
    marcas.push({
      id: `clima-${e.id}`,
      ponto: e.ponto,
      // o círculo é a estação: o meio dele fica em cima do lugar dela
      ancora: "center",
      conteudo: <CirculoClima estacao={e} chuva={modo === "chuva"} escala={escala} />,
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
  for (const e of dados.estacoes) {
    if (!e.ponto) continue
    const estado = estadoEstacao(e, hoje)
    marcas.push({
      id: `estacao-${e.chave}`,
      ponto: e.ponto,
      ancora: "left",
      // o ponto azul da etiqueta fica em cima do lugar da estação: 4 px de folga + 6 px do raio
      deslocar: [-10 * escala, 0],
      conteudo: (
        <div style={{ zoom: escala }} className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-card py-1 pl-1 pr-2.5 shadow-control">
          <span aria-hidden className="h-3 w-3 flex-none rounded-full" style={{ background: "var(--color-water)" }} />
          <span className="text-xs font-medium">{e.nome}</span>
          <span className="text-xs text-muted-foreground">· {estado.frase}</span>
        </div>
      ),
    })
  }
  return marcas
}

type ItemLegenda = "limite" | "vizinhos" | "uc-parque" | "uc-monumento" | "uc-reserva" | "foco-recente" | "foco-mes" | "alerta-mes" | "alerta-ano" | "clima" | "clima-chuva" | "estacao" | "nuvem" | "nuvem-chuva" | "nuvem-tempestade"

const TEXTO_LEGENDA: Record<ItemLegenda, string> = {
  limite: "Limite do município",
  vizinhos: "Municípios vizinhos",
  "uc-parque": "Parque nacional",
  "uc-monumento": "Monumento natural",
  "uc-reserva": "Reserva particular",
  "foco-recente": "Foco de calor desde ontem",
  "foco-mes": "Foco de calor no último mês",
  "alerta-mes": "Desmatamento no último mês",
  "alerta-ano": "Desmatamento no último ano",
  clima: "Temperatura: mais quente, mais vermelho",
  "clima-chuva": "Chuva em 24 h: mais chuva, mais azul",
  estacao: "Ponto de coleta no rio",
  nuvem: "Nuvem",
  "nuvem-chuva": "Chuva provável: mais forte, mais azul",
  "nuvem-tempestade": "Tempestade provável",
}

function itensDaLegenda(
  vizinhos: boolean,
  unidades: UnidadeTela[],
  focos: { recente: boolean }[],
  alertas: { recente: boolean }[],
  estacoes: boolean,
  clima: boolean,
  modoClima: ModoClima,
  /** as classes de chuva nas nuvens que passam agora; null sem nuvens no mapa */
  nuvens: ClasseChuva[] | null,
): ItemLegenda[] {
  const itens: ItemLegenda[] = ["limite"]
  if (vizinhos) itens.push("vizinhos")
  for (const classe of ["parque", "monumento", "reserva"] as const) {
    if (unidades.some((u) => u.classe === classe)) itens.push(`uc-${classe}`)
  }
  if (focos.some((f) => f.recente)) itens.push("foco-recente")
  if (focos.some((f) => !f.recente)) itens.push("foco-mes")
  if (alertas.some((a) => a.recente)) itens.push("alerta-mes")
  if (alertas.some((a) => !a.recente)) itens.push("alerta-ano")
  if (clima) itens.push(modoClima === "chuva" ? "clima-chuva" : "clima")
  if (estacoes) itens.push("estacao")
  if (nuvens) {
    itens.push("nuvem")
    if (nuvens.some((c) => c !== "tempestade")) itens.push("nuvem-chuva")
    if (nuvens.includes("tempestade")) itens.push("nuvem-tempestade")
  }
  return itens
}

/** a amostra é fiel ao mapa (6.2): mesma cor, mesma intensidade */
function Amostra({ item }: { item: ItemLegenda }) {
  switch (item) {
    case "limite":
      return <span className="h-[3px] w-4 rounded-full bg-card ring-1 ring-foreground/40" />
    // no mapa o tracejado é branco sobre o satélite; na legenda branca ele vai em grafite claro, com o mesmo ritmo
    case "vizinhos":
      return <span className="w-4 border-t-[1.5px] border-dashed border-foreground/50" />
    // o mesmo tom e o mesmo véu do mapa, com o fio branco; na legenda branca, um anel grafite bem leve deixa o fio ser visto
    case "uc-parque":
      return <span className="h-3 w-3 rounded-[2px] border border-card ring-1 ring-foreground/15" style={{ background: `color-mix(in srgb, var(--color-primary) ${OPACIDADE_UNIDADES * 100}%, transparent)` }} />
    case "uc-monumento":
      return <span className="h-3 w-3 rounded-[2px] border border-card ring-1 ring-foreground/15" style={{ background: `color-mix(in srgb, var(--color-water) ${OPACIDADE_UNIDADES * 100}%, transparent)` }} />
    case "uc-reserva":
      return <span className="h-3 w-3 rounded-[2px] border border-card ring-1 ring-foreground/15" style={{ background: `color-mix(in srgb, var(--color-mineral) ${OPACIDADE_UNIDADES * 100}%, transparent)` }} />
    case "foco-recente":
      return <span className="h-2.5 w-2.5 rounded-full" style={{ background: "var(--color-crit)", boxShadow: "0 0 0 3px color-mix(in srgb, var(--color-crit) 25%, transparent)" }} />
    case "foco-mes":
      return <span className="h-2 w-2 rounded-full" style={{ background: "var(--color-crit)", opacity: 0.6 }} />
    case "alerta-mes":
      return <span className="h-3 w-3 rounded-[2px] border border-foreground" style={{ background: "color-mix(in srgb, var(--color-warn) 65%, transparent)" }} />
    case "alerta-ano":
      return <span className="h-3 w-3 rounded-[2px] border border-foreground/50" style={{ background: "color-mix(in srgb, var(--color-warn) 45%, transparent)" }} />
    // do leve ao cheio, como os círculos no mapa
    case "clima":
      return <span className="h-3.5 w-3.5 rounded-full ring-1 ring-foreground/20" style={{ background: `linear-gradient(135deg, color-mix(in srgb, var(--color-crit) ${MISTURA_LEVE}%, var(--color-card)), var(--color-crit))` }} />
    case "clima-chuva":
      return <span className="h-3.5 w-3.5 rounded-full ring-1 ring-foreground/20" style={{ background: `linear-gradient(135deg, color-mix(in srgb, var(--color-water) ${MISTURA_LEVE}%, var(--color-card)), var(--color-water))` }} />
    case "estacao":
      return <span className="h-3 w-3 rounded-full" style={{ background: "var(--color-water)" }} />
    // a nuvem sem chuva é branca meio apagada no mapa; na legenda branca, um fio grafite leve por fora (branco sobre branco nunca)
    case "nuvem":
      return <span className="h-3 w-3.5 rounded-full bg-card ring-1 ring-foreground/25" />
    // do azul claro ao cheio, como no mapa
    case "nuvem-chuva":
      return <span className="h-3 w-3.5 rounded-full ring-1 ring-foreground/15" style={{ background: "linear-gradient(90deg, color-mix(in srgb, var(--color-water) 40%, var(--color-card)), var(--color-water))" }} />
    case "nuvem-tempestade":
      return <span className="h-3 w-3.5 rounded-full" style={{ background: "var(--color-crit)" }} />
  }
}

/**
 * a legenda do mapa: só o que está desenhado agora. É consulta, não notícia: pequena, translúcida, sem borda e em cinza, para
 * não disputar o olhar com o painel e com o mapa (correção: "pode ser menor e mais discreta")
 */
function Legenda({ itens, tempoNuvens }: { itens: ItemLegenda[]; tempoNuvens: TempoNuvens | null }) {
  return (
    <div className="absolute rounded-lg bg-card/80 px-2 py-1.5 shadow-control backdrop-blur-sm" style={{ right: MARGEM, bottom: MARGEM + 16 }}>
      <p className="text-[10px] font-medium text-muted-foreground">No mapa</p>
      {tempoNuvens && <TempoDasNuvens t={tempoNuvens} />}
      <ul className="mt-1 space-y-0.5">
        {itens.map((i) => (
          <li key={i} className="flex items-center gap-1.5 text-[10px] leading-tight text-muted-foreground">
            <span className="flex w-3.5 flex-none items-center justify-center">
              <Amostra item={i} />
            </span>
            {TEXTO_LEGENDA[i]}
          </li>
        ))}
      </ul>
    </div>
  )
}

interface TempoNuvens {
  de: Date
  ate: Date
  indice: number
  total: number
  completo: boolean
}

/**
 * de quando são as nuvens que passam no mapa: o intervalo das duas horas, fixo, e um ponto que anda com a imagem da vez. Um
 * horário que trocasse a cada meio segundo piscaria; o ponto diz o mesmo sem ler. Enquanto as imagens mais velhas chegam, diz
 * que está preparando.
 */
function TempoDasNuvens({ t }: { t: TempoNuvens }) {
  const reduzir = useReducedMotion()
  const fracao = t.total > 1 ? t.indice / (t.total - 1) : 1
  return (
    <div className="mt-1 pb-0.5">
      <p className="text-[10px] leading-tight text-muted-foreground">
        {t.completo && t.total > 1 ? (
          <>
            Nuvens das <span className="font-mono tabular-nums">{format(t.de, "HH:mm")}</span> às <span className="font-mono tabular-nums">{format(t.ate, "HH:mm")}</span>
          </>
        ) : (
          <>
            Nuvens das <span className="font-mono tabular-nums">{format(t.ate, "HH:mm")}</span>; preparando as das últimas horas
          </>
        )}
      </p>
      <div className="relative mt-1 h-px w-full bg-border">
        <span
          aria-hidden
          className="absolute top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary"
          style={{ left: `${fracao * 100}%`, transition: reduzir ? undefined : "left 450ms ease-out" }}
        />
      </div>
    </div>
  )
}
