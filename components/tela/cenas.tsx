"use client"

import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import type { LucideIcon } from "lucide-react"
import { ArrowUp, ClipboardCheck, CloudRain, Eye, Flame, LayoutGrid, TreePine, Waves } from "lucide-react"
import { differenceInCalendarDays, parseISO, format } from "date-fns"
import { ptBR } from "date-fns/locale"
import { TOM_COR, TOM_PALAVRA, quando } from "@/components/situacao/estado"
import {
  acoesDaCena,
  diaDaAcao,
  fazendasDasAcoes,
  nomeDaFazenda,
  nomeDoPonto,
  passoDaAcao,
  SEM_IMOVEL,
  type AcaoTela,
  chuva24h,
  chuvaDas24hNasEstacoes,
  chuvaHoraAHora,
  chuvaPorHoraNasEstacoes,
  vaiChover,
  type HoraDaSerie,
  type SateliteAgora,
  contarFocos,
  focosPorDia,
  focosPorImovel,
  fraseDoImovel,
  historicoDeFocos,
  historicoDeDesmate,
  alertasPorImovel,
  fraseDoDesmate,
  type AnoDoHistorico,
  nomeDoImovel,
  diaDaPrevisao,
  estadoDesmatamento,
  estadoFocos,
  intensidadeCalor,
  daEsquerdaParaDireita,
  ultimas24h,
  vento,
  type Placar,
  type FocosDoImovel,
  type Cena,
  type CenaId,
  type DadosTela,
  type Tom,
} from "@/lib/tela/boletim"
import type { ClasseChuva } from "@/lib/tela/nuvens"
import { DIAS_NIVEL, metros, nivelDosDias, pontosDosRios, reguaDoMes, type PontoDeRio, type TelemetriaRio } from "@/lib/tela/rios"
import { MISTURA_LEVE, corDoClima } from "./cor-clima"
import { PASSO_NUVENS_MS } from "./use-nuvens"

// As cenas da tela como um boletim de TV, não como um painel de controle (pedido: "a sidebar está com cara de IA, pesada, confusa,
// cheia"): a barra é uma superfície só, sem cartões; cada assunto é um bloco separado do próximo por espaço e um fio, com o título
// pequeno e o traço da cor do assunto. A letra faz a hierarquia: o número grande, a frase embaixo, o apoio pequeno. Sem pastilha de
// ícone, sem caixa dentro de caixa, sem número em mono. Exceção à 6.2 (base cinza + cartão branco) só na TV: ninguém toca nela, e
// de longe o cartão vira moldura. Tudo é desenhado no tamanho do produto; a TV amplia a tela inteira (TelaTV).

export const ICONE_CENA: Record<CenaId, LucideIcon> = {
  abertura: LayoutGrid,
  tempo: CloudRain,
  focos: Flame,
  desmatamento: TreePine,
  rios: Waves,
  acoes: ClipboardCheck,
  acompanhar: Eye,
}

const grau = (v: number) => `${Math.round(v)}°`
const num = (v: number, casas = 1) => v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? casas : 0 })
const dia = (iso: string) => parseISO(`${iso.slice(0, 10)}T00:00:00`)

/** a cor de cada assunto, a mesma do mapa: chuva e rio em azul (água), fogo e calor em vermelho, desmatamento em âmbar */
const COR = { agua: "var(--color-water)", fogo: "var(--color-crit)", mata: "var(--color-warn)" } as const

// ── Peças ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** o estado em palavra seguida do ponto colorido, sem caixa: o texto fica no eixo do cartão (6.2 regra 10) */
export function Estado({ tom }: { tom: Tom }) {
  return (
    <span className="flex flex-none items-center gap-1.5 text-xs text-muted-foreground">
      <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: TOM_COR[tom] }} />
      {TOM_PALAVRA[tom]}
    </span>
  )
}

/**
 * um assunto da cena: o título pequeno com o traço da cor do assunto (a mesma do mapa), o estado à direita só quando há o que
 * avisar, e o conteúdo embaixo. Sem caixa: o fio em cima diz onde ele começa, o espaço diz onde termina. `cheio` estica o bloco
 * até o fim da barra (a abertura ocupa a altura toda, sem um buraco embaixo).
 */
function Bloco({ titulo, cor, tom, children, ordem, cheio = false }: { titulo: string; cor?: string; tom?: Tom; children: React.ReactNode; ordem: number; cheio?: boolean }) {
  const reduzir = useReducedMotion()
  return (
    <motion.section
      initial={reduzir ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, delay: reduzir ? 0 : 0.12 + ordem * 0.08, ease: [0.2, 0.8, 0.2, 1] }}
      className={`border-t border-border py-5 first:border-t-0 first:pt-1 ${cheio ? "flex min-h-0 flex-1 flex-col" : ""}`}
    >
      <div className="flex h-5 items-center gap-2">
        {cor && <span aria-hidden className="h-[3px] w-3 flex-none rounded-full" style={{ background: cor }} />}
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-muted-foreground">{titulo}</h3>
        {/* na TV o estado só aparece quando há o que avisar: "Tudo certo" em todo bloco calmo não dizia nada */}
        {tom && tom !== "ok" && <Estado tom={tom} />}
      </div>
      <div className={cheio ? "mt-1 flex min-h-0 flex-1 flex-col" : "mt-3"}>{children}</div>
    </motion.section>
  )
}

/** a frase do estado e o apoio embaixo, a 2 px (6.3) */
function Frase({ frase, apoio }: { frase: string; apoio?: string | null }) {
  return (
    <>
      <p className="text-base font-semibold leading-snug">{frase}</p>
      {apoio && <p className="mt-0.5 text-xs text-muted-foreground">{apoio}</p>}
    </>
  )
}


/** barras com o valor em cima e o rótulo embaixo, como o gráfico do Fogo Mensal */
function Barras({ itens, cor, altura = 72 }: { itens: { rotulo?: string; valor: number; texto: string; destaque?: boolean }[]; cor: string; altura?: number }) {
  const max = Math.max(1, ...itens.map((i) => i.valor))
  const reduzir = useReducedMotion()
  return (
    <div className="flex items-end gap-2">
      {itens.map((i, k) => (
        <div key={`${i.rotulo}-${k}`} className="flex min-w-0 flex-1 flex-col items-center">
          <span className={`text-xs tabular-nums ${i.destaque ? "font-medium text-foreground" : "text-muted-foreground"}`}>{i.texto}</span>
          <div className="mt-1 flex w-full items-end" style={{ height: altura }}>
            <motion.div
              className="w-full origin-bottom rounded-t-[3px]"
              style={{ height: `${Math.max(2, (i.valor / max) * 100)}%`, background: cor, opacity: i.destaque ? 1 : 0.4 }}
              initial={reduzir ? false : { scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ duration: 0.5, delay: 0.3 + k * 0.05, ease: [0.2, 0.8, 0.2, 1] }}
            />
          </div>
          {i.rotulo && <span className={`mt-1.5 truncate text-xs ${i.destaque ? "font-medium text-foreground" : "text-muted-foreground"}`}>{i.rotulo}</span>}
        </div>
      ))}
    </div>
  )
}

/** a série diária em barras finas, sem números (o número está no cartão) */
function SerieDias({ valores, cor, fina = false }: { valores: number[]; cor: string; fina?: boolean }) {
  const max = Math.max(1, ...valores)
  return (
    <div className={`flex h-10 items-end ${fina ? "gap-px" : "gap-[2px]"}`} aria-hidden>
      {valores.map((v, i) => (
        <div key={i} className="flex-1 rounded-t-[2px]" style={{ height: v > 0 ? `${Math.max(12, (v / max) * 100)}%` : "2px", background: v > 0 ? cor : "var(--color-border)" }} />
      ))}
    </div>
  )
}

// ── Cenas ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const COR_PLACAR: Record<Placar["assunto"], string> = { chuva: COR.agua, focos: COR.fogo, desmatamento: COR.mata }
const NOME_PLACAR: Record<Placar["assunto"], string> = { chuva: "Chuva", focos: "Focos de calor", desmatamento: "Desmatamento" }

/**
 * A abertura responde "o que aconteceu nas últimas 24 horas?", para ler de longe: o placar com três números grandes, que ocupa a
 * altura que sobra (é o que se lê primeiro), depois a temperatura e o que vem pela frente. O zero fica em cinza: o número que
 * aparece é o que pede atenção. O traço de cada linha é a cor do assunto no mapa.
 */
function CenaAbertura({ dados, hoje }: { dados: DadosTela; hoje: Date }) {
  const r = ultimas24h(dados, hoje)
  const prev = dados.previsao ? vaiChover(dados.previsao.horas, dados.previsao.dias, hoje) : null
  return (
    <>
      <Bloco titulo="Últimas 24 horas" ordem={0} cheio>
        <ul className="flex flex-1 flex-col divide-y divide-border">
          {r.placar.map((p) => {
            const chama = p.tom === "crit" || p.tom === "atencao"
            const zero = p.valor === "0"
            return (
              <li key={p.assunto} className="flex min-h-16 flex-1 items-center gap-3 py-2">
                <span aria-hidden className="h-9 w-[3px] flex-none rounded-full" style={{ background: COR_PLACAR[p.assunto] }} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium">{NOME_PLACAR[p.assunto]}</p>
                  {p.apoio && <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{p.apoio}</p>}
                </div>
                {/* o ponto do estado tem lugar fixo, mesmo quando não aparece; o número fica alinhado à direita numa coluna de largura
                    fixa e a unidade noutra, ao lado: os três números ficam no mesmo eixo, qualquer que seja a unidade */}
                <span aria-hidden className="h-2 w-2 flex-none rounded-full" style={{ background: chama ? TOM_COR[p.tom] : "transparent" }} />
                {p.valor == null ? (
                  <span className="w-28 flex-none text-right text-xs text-muted-foreground">Sem leitura</span>
                ) : (
                  <p className="flex flex-none items-baseline">
                    <span className={`w-16 text-right text-4xl font-semibold tabular-nums leading-none tracking-tight ${zero ? "text-muted-foreground/70" : "text-foreground"}`}>{p.valor}</span>
                    <span className="w-12 pl-1.5 text-xs text-muted-foreground">{p.unidade}</span>
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      </Bloco>

      <Temperaturas dados={dados} />

      {prev && prev.tom !== "neutro" && (
        <Bloco titulo="A seguir" cor={COR.agua} tom={prev.tom} ordem={2}>
          <Frase frase={prev.frase} />
        </Bloco>
      )}
    </>
  )
}

/** a temperatura agora em cada estação de tempo do município, lado a lado; a faixa das últimas 24 horas embaixo */
function Temperaturas({ dados }: { dados: DadosTela }) {
  // as 4 mais perto da cidade, na ordem do mapa
  const lidas = daEsquerdaParaDireita(dados.clima.filter((e) => e.temperatura != null).slice(0, 4))
  if (lidas.length === 0) return null
  const maximas = dados.clima.map((e) => e.tMax24h).filter((v): v is number => v != null)
  const minimas = dados.clima.map((e) => e.tMin24h).filter((v): v is number => v != null)
  // a leitura é de hora em hora e espaçada para caber na cota do Weather Underground: o título diz de quando ela é, não "agora"
  const ultima = lidas.reduce((m, e) => (e.leituraEm > m ? e.leituraEm : m), lidas[0].leituraEm)
  // vento calmo em todas: diz uma vez, na linha de baixo, em vez de "Calmo" embaixo de cada número
  const ventos = lidas.map((e) => vento(e.ventoDe, e.ventoKmh))
  const tudoCalmo = ventos.some((v) => v != null) && ventos.every((v) => v == null || v.texto === "Calmo")
  const faixa = maximas.length > 0 && minimas.length > 0
  return (
    <Bloco titulo={`Temperatura às ${format(new Date(ultima), "H")}h`} cor={COR.fogo} ordem={1}>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${lidas.length}, minmax(0, 1fr))` }}>
        {lidas.map((e) => (
          // número grande e centrado na coluna, o vento pequeno embaixo. Sem nome (C41): o número se liga ao círculo da estação no
          // mapa pelo valor, pela cor e pela ordem (oeste para leste)
          <div key={e.id} className="flex min-w-0 flex-col items-center text-center">
            {/* a amostra fica junto do número que ela pinta (C40), por fora dele: é a cor do círculo desta estação no mapa */}
            <p className="relative">
              <span
                aria-hidden
                className="absolute right-full top-1/2 mr-1.5 h-2.5 w-2.5 -translate-y-1/2 rounded-full ring-1 ring-foreground/10"
                style={{ background: corDoClima(intensidadeCalor(e.temperatura), "var(--color-crit)").fundo }}
              />
              <span className="text-[32px] font-semibold tabular-nums leading-none tracking-tight">{grau(e.temperatura as number)}</span>
            </p>
            {!tudoCalmo && <Vento de={e.ventoDe} kmh={e.ventoKmh} />}
          </div>
        ))}
      </div>
      {(faixa || tudoCalmo) && (
        <p className="mt-3 text-xs text-muted-foreground">
          {faixa && (
            <>
              Mínima de <span className="tabular-nums">{grau(Math.min(...minimas))}</span> e máxima de{" "}
              <span className="tabular-nums">{grau(Math.max(...maximas))}</span> nas últimas 24 horas
            </>
          )}
          {faixa && tudoCalmo ? ", vento calmo" : tudoCalmo ? "Vento calmo" : null}
        </p>
      )}
    </Bloco>
  )
}

/**
 * o vento da estação: uma seta que aponta para onde ele vai (o lado para onde a fumaça e o fogo correm) e a velocidade. Antes o
 * "N" ou "NO" do nome da estação era lido como vento (correção: "ao invés de N (NO), uma direção com uma seta"); o nome perdeu
 * o rumo e o vento de verdade ganhou a seta. Na leitura nova a seta gira até a direção nova, sem saltar (8.1).
 */
function Vento({ de, kmh }: { de: number | null; kmh: number | null }) {
  const v = vento(de, kmh)
  if (!v) return null
  return (
    <p className="mt-1 flex max-w-full items-center justify-center gap-1 text-[10px] leading-tight text-muted-foreground" aria-label={v.rumo ? `Vento ${v.rumo}, ${v.texto}` : `Vento: ${v.texto}`}>
      {v.giro != null && (
        <ArrowUp
          aria-hidden
          className="h-3 w-3 flex-none text-foreground transition-transform duration-700 ease-out"
          strokeWidth={2.5}
          style={{ transform: `rotate(${v.giro}deg)` }}
        />
      )}
      <span className="truncate tabular-nums">{v.texto}</span>
    </p>
  )
}

/** o que o satélite disse para a cena da chuva, com as duas horas que passam no mapa */
export interface SateliteNaCena extends SateliteAgora {
  /** o horário da imagem mais velha e o da mais nova */
  de: Date
  ate: Date
  /** a imagem que está no mapa agora, de 0 a total - 1 */
  indice: number
  total: number
  /** as classes de chuva que aparecem nas imagens (a amostra mostra só o que está desenhado) */
  classes: ClasseChuva[]
}

/** o satélite na cena da chuva: as nuvens prontas, ainda procurando, ou sem imagem nova */
export type SateliteDaCena = SateliteNaCena | "carregando" | "sem-imagem" | null

/** a vez de cada leitura no mapa da cena da chuva: a chuva por hora, a das 24 horas, depois as nuvens (uma coisa de cada vez) */
export type FaseChuva = "hora" | "dia" | "nuvens"

/** quanto tempo cada etapa das estações fica no mapa; as nuvens ficam com o resto da cena (lib/tela/boletim.ts, SEGUNDOS_TEMPO) */
export const ETAPA_MS = { hora: 9_000, dia: 9_000 } as const

const PESO_TOM: Record<Tom, number> = { crit: 0, atencao: 1, ok: 2, neutro: 3 }
const pior = (a: Tom, b: Tom) => (PESO_TOM[b] < PESO_TOM[a] ? b : a)
const hora = (d: Date) => format(d, "HH:mm")

/** o que entra cresce e o que sai encolhe (8.1): a etapa que deixa de estar no mapa recolhe, a que passa a estar abre */
function Recolhe({ aberto, children }: { aberto: boolean; children: React.ReactNode }) {
  const reduzir = useReducedMotion()
  return (
    <AnimatePresence initial={false}>
      {aberto && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: reduzir ? 0 : 0.5, ease: [0.2, 0.8, 0.2, 1] }}
          className="overflow-hidden"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/**
 * o trilho da esquerda de uma lista que passa no mapa (as etapas da chuva, os imóveis, os rios): um fio cinza por item, e o da vez
 * enche de cima para baixo no tempo dele, como o passador das cenas: dá para ver que vai trocar, e quando (correção: "só troca do
 * nada"). Substitui a caixa acesa e a bolinha numerada: a vez é dita pelo fio que enche e pelo texto que acende, sem moldura.
 */
function Trilho({ acesa, duracaoMs }: { acesa: boolean; duracaoMs: number }) {
  const reduzir = useReducedMotion()
  return (
    <span aria-hidden className="absolute bottom-1 left-0 top-1 w-[2px] overflow-hidden rounded-full bg-border">
      <AnimatePresence>
        {acesa && (
          <motion.span
            className="absolute inset-0 origin-top bg-primary"
            // `transform` inteiro, não `scaleY`: o navegador anima sozinho, fora do JavaScript, a etapa toda
            initial={{ transform: `scaleY(${reduzir ? 1 : 0})`, opacity: 1 }}
            animate={{ transform: "scaleY(1)", opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ transform: { duration: reduzir ? 0 : duracaoMs / 1000, ease: "linear" }, opacity: { duration: 0.3 } }}
          />
        )}
      </AnimatePresence>
    </span>
  )
}

/** "No mapa" na da vez, a resposta curta nas outras: na mesma coluna em todas as linhas, com crossfade (nada pisca) */
function DireitaDaLinha({ acesa, resumo, className }: { acesa: boolean; resumo: React.ReactNode; className: string }) {
  return (
    <div className={`relative ${className}`}>
      <AnimatePresence initial={false}>
        <motion.span
          key={acesa ? "no-mapa" : "resumo"}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          className="absolute inset-0 flex items-center justify-end"
        >
          {acesa ? <span className="text-[11px] font-medium text-primary">No mapa</span> : resumo}
        </motion.span>
      </AnimatePresence>
    </div>
  )
}

/**
 * uma etapa do "Como está agora". As três ficam sempre à vista, na ordem em que passam no mapa: quem olha sabe o que vem. A da vez
 * acende o rótulo, abre e enche o trilho; as outras ficam numa linha só, com a resposta curta à direita, apagadas. Sem `duracaoMs`
 * não há troca (uma etapa só): fica aberta, sem trilho.
 */
function Etapa({ rotulo, ativa, duracaoMs, frase, apoio, detalhe }: {
  rotulo: string
  ativa: boolean
  duracaoMs: number | null
  frase: string
  apoio?: string | null
  /** o que só aparece na vez dela: o gráfico, a escala da cor */
  detalhe?: React.ReactNode
}) {
  const passo = duracaoMs != null
  const acesa = ativa && passo
  const aberta = ativa || !passo
  return (
    <div className={`relative ${passo ? "pl-4" : ""}`}>
      {passo && <Trilho acesa={acesa} duracaoMs={duracaoMs} />}
      <div className="flex h-6 items-center gap-2">
        <p className={`flex-none text-sm font-medium transition-colors duration-500 ${ativa ? "text-foreground" : "text-muted-foreground"}`}>{rotulo}</p>
        <DireitaDaLinha
          acesa={acesa}
          resumo={!aberta ? <span className="truncate text-xs text-muted-foreground">{frase}</span> : null}
          className="h-6 min-w-0 flex-1"
        />
      </div>
      <Recolhe aberto={aberta}>
        <div className="pb-1 pt-1">
          <Frase frase={frase} apoio={apoio} />
          {detalhe}
        </div>
      </Recolhe>
    </div>
  )
}

/**
 * a escala da cor do mapa: um degradê do "sem chuva" ao "mais chuva", com as pontas escritas (correção: "ao invés de 2 círculos,
 * um degradê"). Fiel ao mapa (6.2): as mesmas cores, na mesma ordem; o "No mapa" da etapa diz o que tem essa cor.
 */
function Escala({ fundo, fim }: { fundo: string; fim?: React.ReactNode }) {
  return (
    <div className="pt-3">
      <div className="flex items-center gap-2 text-[10px] leading-tight text-muted-foreground">
        <span className="flex-none">Sem chuva</span>
        <span aria-hidden className="h-2 min-w-0 flex-1 rounded-full ring-1 ring-foreground/10" style={{ background: fundo }} />
        <span className="flex-none">Mais chuva</span>
        {fim}
      </div>
    </div>
  )
}

/** a cor dos círculos das estações: do leve ao cheio, o mesmo azul (cor-clima.ts) */
const DEGRADE_ESTACOES = `linear-gradient(90deg, color-mix(in srgb, var(--color-water) ${MISTURA_LEVE}%, var(--color-card)), var(--color-water))`
/** a cor das nuvens no mapa: a sem chuva branca, a chuva do azul claro ao cheio */
const DEGRADE_NUVENS = "linear-gradient(90deg, var(--color-card) 0%, var(--color-card) 12%, color-mix(in srgb, var(--color-water) 40%, var(--color-card)) 30%, var(--color-water))"

/** a tempestade é vermelha no mapa, fora do degradê: entra ao lado dele só quando aparece nas imagens */
function Tempestade() {
  return (
    <span className="flex flex-none items-center gap-1.5 pl-1">
      <span aria-hidden className="h-2 w-3 rounded-full" style={{ background: "var(--color-crit)" }} />
      Tempestade
    </span>
  )
}

/**
 * de quando são as nuvens que passam no mapa: as duas pontas fixas e um ponto que anda com a imagem da vez, enchendo o fio atrás
 * dele. Um horário que trocasse a cada imagem piscaria; o ponto diz o mesmo sem ler. Com uma imagem só, o horário dela.
 */
function LinhaDasNuvens({ s }: { s: SateliteNaCena }) {
  const reduzir = useReducedMotion()
  if (s.total < 2) {
    return (
      <p className="pt-3 text-[10px] text-muted-foreground">
        Imagem das <span className="tabular-nums">{hora(s.ate)}</span>
      </p>
    )
  }
  const fracao = s.indice / (s.total - 1)
  // o ponto anda no mesmo passo das imagens, sem parar entre uma e outra
  const andar = reduzir ? undefined : `${PASSO_NUVENS_MS}ms linear`
  return (
    <div className="flex items-center gap-2 pt-3 text-[10px] text-muted-foreground">
      <span className="tabular-nums">{hora(s.de)}</span>
      <div className="relative h-px flex-1 bg-border">
        {/* o fio e o ponto andam por `transform`, não por `width` e `left`: assim o navegador não refaz o layout da barra a cada quadro */}
        <span aria-hidden className="absolute inset-0 origin-left bg-primary" style={{ transform: `scaleX(${fracao})`, transition: andar && `transform ${andar}` }} />
        {/* o ponto vai numa faixa da largura do fio: andar X% da faixa é andar X% do fio */}
        <span aria-hidden className="absolute inset-0" style={{ transform: `translateX(${fracao * 100}%)`, transition: andar && `transform ${andar}` }}>
          <span className="absolute left-0 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" />
        </span>
      </div>
      {/* a ponta da direita é a imagem mais nova: ganha peso quando o ponto chega nela */}
      <span className={`tabular-nums transition-colors duration-300 ${s.indice === s.total - 1 ? "font-medium text-foreground" : ""}`}>{hora(s.ate)}</span>
    </div>
  )
}

/**
 * a chuva hora a hora nas últimas 24 horas, uma barra fina por hora (o maior registro entre as estações); a hora sem leitura fica
 * só no fio. Os horários nas pontas e no meio dizem onde a chuva caiu sem ler cada barra.
 */
function SerieDeHoras({ serie }: { serie: HoraDaSerie[] }) {
  const max = Math.max(0.2, ...serie.map((h) => h.mm ?? 0))
  const marcas = [0, 12, serie.length - 1]
  return (
    <div className="pt-3" aria-hidden>
      <div className="flex h-6 items-end gap-[2px]">
        {serie.map((h, i) => {
          const v = h.mm ?? 0
          return (
            <div
              key={i}
              className="flex-1 rounded-t-[2px]"
              style={{ height: v >= 0.2 ? `${Math.max(12, Math.sqrt(v / max) * 100)}%` : "2px", background: v >= 0.2 ? "var(--color-water)" : "var(--color-border)" }}
            />
          )
        })}
      </div>
      <div className="relative mt-1 h-3 text-[10px] tabular-nums text-muted-foreground">
        {marcas.map((i, k) => (
          <span
            key={i}
            className={`absolute top-0 ${k === 0 ? "left-0" : k === marcas.length - 1 ? "right-0" : "-translate-x-1/2"}`}
            style={k === 1 ? { left: `${((i + 0.5) / serie.length) * 100}%` } : undefined}
          >
            {format(serie[i].inicio, "H")}h
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * A cena da chuva responde duas perguntas, um cartão para cada. "Como está agora" vai com calma, uma etapa de cada vez no mapa
 * (pedido: "ter também a chuva por hora que tem na estação e mostrar com mais calma os detalhes que envolvem chuva"):
 *   1. Chuva por hora: a intensidade que cada estação mediu na última leitura; os círculos mostram ela.
 *   2. Últimas 24 horas: quanto choveu e quando, hora a hora; os círculos mostram o total.
 *   3. Nuvens no satélite: as duas últimas horas passam até a mais nova; os círculos das 24 horas ficam no mapa.
 * A escala da cor de cada etapa fica nela, não numa legenda no canto do mapa: o olho não vai a dois lugares. "Vai chover?" é só
 * previsão, não está no mapa.
 */
function CenaTempo({ dados, hoje, satelite, fase, duracaoMs }: { dados: DadosTela; hoje: Date; satelite: SateliteDaCena; fase: FaseChuva; duracaoMs: number }) {
  const p = dados.previsao
  const vai = vaiChover(p?.horas, p?.dias, hoje)
  const dias = (p?.dias ?? []).filter((d) => differenceInCalendarDays(dia(d.data), hoje) >= 0).slice(0, 5)

  const temEstacoes = dados.clima.length > 0
  const porHora = chuvaPorHoraNasEstacoes(dados.clima)
  const serie = chuvaHoraAHora(dados.clima)
  const noDia = chuvaDas24hNasEstacoes(dados.clima, serie)
  const choveuNoDia = (serie ?? []).some((h) => (h.mm ?? 0) >= 0.2)
  const ordem = daEsquerdaParaDireita(dados.clima)
  const taxas = ordem.filter((e) => e.chuvaAgora != null)
  const totais = ordem.filter((e) => e.chuva24h != null)
  // sem estação no município, quem fala do chão é a estimativa do modelo do tempo (o mapa mostra a mesma frase no meio dele)
  const modelo = chuva24h(p?.chuva24h)

  const sat = typeof satelite === "object" ? satelite : null
  // sem imagem do satélite as nuvens não entram: as estações ficam com a cena até o fim
  const ateOFim = (desde: number) => duracaoMs - desde
  const tomAgora = [temEstacoes ? porHora.tom : modelo.tom, temEstacoes ? noDia.tom : "neutro", sat?.tom ?? "neutro"].reduce(pior)
  return (
    <>
      <Bloco titulo="Como está agora" cor={COR.agua} tom={tomAgora} ordem={0}>
        <div className="space-y-3">
          {temEstacoes ? (
            <>
              <Etapa
                rotulo="Chuva por hora"
                ativa={fase === "hora"}
                duracaoMs={ETAPA_MS.hora}
                frase={porHora.frase}
                apoio={porHora.apoio}
                detalhe={
                  <>
                    {taxas.length > 1 && taxas.some((e) => (e.chuvaAgora as number) > 0) && (
                      <div className="pt-3">
                        <Barras
                          cor="var(--color-water)"
                          altura={20}
                          itens={taxas.map((e) => {
                            const v = e.chuvaAgora as number
                            return { valor: v, texto: `${num(v)} mm/h` }
                          })}
                        />
                      </div>
                    )}
                    <Escala fundo={DEGRADE_ESTACOES} />
                  </>
                }
              />
              <Etapa
                rotulo="Últimas 24 horas"
                ativa={fase === "dia"}
                duracaoMs={sat ? ETAPA_MS.dia : ateOFim(ETAPA_MS.hora)}
                frase={noDia.frase}
                apoio={noDia.apoio}
                detalhe={
                  <>
                    {serie && choveuNoDia ? (
                      <SerieDeHoras serie={serie} />
                    ) : (
                      !serie && totais.length > 1 && totais.some((e) => (e.chuva24h as number) >= 0.2) && (
                        <div className="pt-3">
                          <Barras
                            cor="var(--color-water)"
                            altura={20}
                            // sem nome (C41): cada barra é um círculo do mapa, na mesma ordem (oeste para leste) e com o mesmo valor
                            itens={totais.map((e) => {
                              const v = e.chuva24h as number
                              return { valor: v, texto: `${num(v)} mm` }
                            })}
                          />
                        </div>
                      )
                    )}
                    <Escala fundo={DEGRADE_ESTACOES} />
                  </>
                }
              />
            </>
          ) : (
            <Etapa
              rotulo="Pelo modelo do tempo"
              ativa={fase !== "nuvens"}
              duracaoMs={sat ? ETAPA_MS.hora + ETAPA_MS.dia : null}
              frase={modelo.frase}
              apoio={p?.chuva24h != null ? "Estimativa: não há estação no município" : null}
            />
          )}
          {satelite != null && (
            <Etapa
              rotulo="Nuvens no satélite"
              ativa={fase === "nuvens"}
              // sem imagem nova não há a vez das nuvens: a etapa fica numa linha só, dizendo isso
              duracaoMs={sat ? ateOFim(ETAPA_MS.hora + ETAPA_MS.dia) : ETAPA_MS.hora}
              frase={sat ? sat.frase : satelite === "carregando" ? "Procurando a imagem do satélite" : "Sem imagem nova do satélite"}
              detalhe={
                sat && (
                  <>
                    <LinhaDasNuvens s={sat} />
                    <Escala fundo={DEGRADE_NUVENS} fim={sat.classes.includes("tempestade") ? <Tempestade /> : null} />
                  </>
                )
              }
            />
          )}
        </div>
      </Bloco>
      {p && (
        <Bloco titulo="Vai chover?" cor={COR.agua} tom={vai.tom} ordem={1}>
          {/* a frase diz o dia, e a barra acesa é esse dia: o olho vai da frase à barra sem procurar (vaiChover). O apoio só aparece
              quando outro dia tem chuva forte */}
          <Frase frase={vai.frase} apoio={vai.apoio} />
          <div className="mt-4">
            <Barras
              cor="var(--color-water)"
              altura={24}
              itens={dias.map((d) => {
                const nome = diaDaPrevisao(d.data, hoje).replace(/^(na|no) /, "").replace(/-feira$/, "")
                return {
                  rotulo: nome.charAt(0).toUpperCase() + nome.slice(1),
                  valor: d.chuvaMm,
                  texto: `${num(d.chuvaMm)} mm`,
                  destaque: d.data === vai.destaque,
                }
              })}
            />
          </div>
        </Bloco>
      )}
    </>
  )
}

/** as pontas da série dos 30 dias, para ler o traço sem contar: o de mais à esquerda é de 30 dias atrás, o da direita é hoje */
function PontasDosDias() {
  return (
    <div className="mt-1 flex justify-between text-[10px] leading-none text-muted-foreground" aria-hidden>
      <span>Há 30 dias</span>
      <span>Hoje</span>
    </div>
  )
}

/**
 * um imóvel na lista de uma cena por imóvel (focos, desmatamento) ou um rio, no desenho das etapas da chuva: todos à vista, na ordem
 * em que o mapa passa por eles, com o número que levam no mapa. O da vez acende, abre com o histórico e enche o trilho; os outros
 * ficam numa linha, com o resumo à direita, na mesma coluna em todas as linhas (no da vez, "No mapa").
 */
function LinhaImovel({ numero, nome, resumo, larguraResumo, ativa, duracaoMs, frase, apoio, detalhe }: {
  numero: number
  nome: string
  /** o que a linha apagada diz à direita: quantos focos, quantos hectares */
  resumo: React.ReactNode
  /** a coluna da direita tem a mesma largura em todas as linhas da lista (6.2 regra 8) */
  larguraResumo: string
  ativa: boolean
  duracaoMs: number
  frase: string
  apoio: string | null
  /** o que só aparece na vez dele: o mês e o histórico */
  detalhe: React.ReactNode
}) {
  return (
    <div className="relative pl-4">
      <Trilho acesa={ativa} duracaoMs={duracaoMs} />
      {/* o nome da fazenda é o que se lê de longe (pedido: "o nome da fazenda precisa ficar mais evidente"): o maior texto da linha.
          O número é o mesmo do mapa, sem bolinha: acende junto com o nome */}
      <div className="flex h-7 items-center gap-2.5">
        <span aria-hidden className={`w-4 flex-none text-right text-[13px] font-semibold tabular-nums transition-colors duration-500 ${ativa ? "text-primary" : "text-muted-foreground"}`}>
          {numero}
        </span>
        <p className={`min-w-0 flex-1 truncate text-base font-semibold leading-tight transition-colors duration-500 ${ativa ? "text-foreground" : "text-foreground/60"}`}>{nome}</p>
        <DireitaDaLinha acesa={ativa} resumo={<span className="whitespace-nowrap text-xs text-muted-foreground">{resumo}</span>} className={`h-7 flex-none ${larguraResumo}`} />
      </div>
      <Recolhe aberto={ativa}>
        {/* o texto aberto começa no eixo do nome, não no do número */}
        <div className="pb-1 pl-[26px] pt-1">
          <Frase frase={frase} apoio={apoio} />
          {detalhe}
        </div>
      </Recolhe>
    </div>
  )
}

/** o detalhe do imóvel aberto: o mês à esquerda e os anos à direita, lado a lado (o que acontece agora e se é de costume) */
function MesEAnos({ mes, rotuloMes, anos, rotuloAnos, cor, textoAno }: {
  mes: React.ReactNode
  rotuloMes: string
  anos: AnoDoHistorico[]
  rotuloAnos: string
  cor: string
  textoAno: (v: number) => string
}) {
  return (
    <div className="flex items-start gap-4 pt-3">
      <div className="min-w-0 flex-1">
        <p className="text-[10px] leading-none text-muted-foreground">{rotuloMes}</p>
        <div className="mt-1.5">{mes}</div>
      </div>
      <div className="w-28 flex-none">
        <p className="text-[10px] leading-none text-muted-foreground">{rotuloAnos}</p>
        <div className="mt-1.5">
          <Barras cor={cor} altura={18} itens={anos.map((a) => ({ rotulo: String(a.ano), valor: a.valor, texto: textoAno(a.valor), destaque: a.atual }))} />
        </div>
      </div>
    </div>
  )
}

/** o número grande do mês, com a unidade ao lado; o zero fica cinza, como no placar da abertura (o que aparece é o que pede atenção) */
function NumeroDoMes({ valor, zero, legenda }: { valor: string; zero: boolean; legenda: string }) {
  return (
    <p className="flex flex-none items-baseline gap-1.5">
      <span className={`text-5xl font-semibold tabular-nums leading-none tracking-tight ${zero ? "text-muted-foreground/70" : ""}`}>{valor}</span>
      <span className="text-sm text-muted-foreground">{legenda}</span>
    </p>
  )
}

/** a lista "Onde…" de uma cena por imóvel: os imóveis da volta, na ordem do mapa, e o que não coube numa linha embaixo */
function ListaDeImoveis({ titulo, cor, vazio, linhas, rodape }: {
  titulo: string
  cor: string
  vazio: { frase: string; apoio: string }
  linhas: React.ReactNode[]
  rodape: string[]
}) {
  return (
    <Bloco titulo={titulo} cor={cor} ordem={1}>
      {linhas.length === 0 ? (
        <Frase frase={vazio.frase} apoio={vazio.apoio} />
      ) : (
        <>
          <div className="space-y-3">{linhas}</div>
          {rodape.length > 0 && <p className="mt-4 text-xs text-muted-foreground">{rodape.join(" · ")}</p>}
        </>
      )}
    </Bloco>
  )
}

/** os imóveis da volta, na ordem dos passos da cena (é a ordem do mapa e do número dele no mapa) */
function naOrdemDosPassos<T extends { imovel: { cod: string } }>(cena: Cena, lista: T[]): T[] {
  return (cena.passos ?? []).slice(1).flatMap((p) => lista.filter((g) => g.imovel.cod === p.imovel))
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`
const hectares = (v: number) => `${num(v)} ${v === 1 ? "hectare" : "hectares"}`

/**
 * Os focos dos últimos 30 dias, por imóvel rural (pedido: "na sidebar a lista de focos organizados por propriedades; pra cada uma
 * damos um zoom na propriedade, com nome e histórico de focos"). Primeiro a visão do mês (o mapa enquadra todos os focos e os
 * imóveis); depois o mapa aproxima um imóvel de cada vez e a linha dele acende e abre aqui. O que não coube na volta e os focos
 * fora de imóvel ficam ditos numa linha embaixo.
 */
function CenaFocos({ cena, dados, hoje, passo }: { cena: Cena; dados: DadosTela; hoje: Date; passo: number }) {
  const c = contarFocos(dados.focos, hoje)
  const e = estadoFocos(dados.focos, hoje)
  const porImovel = focosPorImovel(dados.focos, dados.imoveis ?? [], hoje)
  const daVez = naOrdemDosPassos(cena, porImovel.imoveis)
  const resto = porImovel.imoveis.filter((g) => !daVez.includes(g))
  const restoFocos = resto.reduce((s, g) => s + g.focos, 0)
  const apoio = c.desdeOntem > 0 ? `${c.desdeOntem} desde ontem` : c.ultimo ? `O último ${quando(c.ultimo, hoje)}` : "Nenhum foco de calor no município"
  const rodape = [
    resto.length ? `Mais ${plural(resto.length, "imóvel", "imóveis")}, com ${plural(restoFocos, "foco", "focos")}` : null,
    porImovel.fora ? `${plural(porImovel.fora, "foco", "focos")} fora de imóvel rural` : null,
  ].filter((x): x is string => x != null)
  return (
    <>
      <Bloco titulo="Focos de calor nos últimos 30 dias" cor={COR.fogo} tom={e.tom} ordem={0}>
        <div className="flex items-end gap-5">
          <NumeroDoMes valor={String(c.mes)} zero={c.mes === 0} legenda={c.mes === 1 ? "foco" : "focos"} />
          <div className="min-w-0 flex-1">
            <SerieDias valores={focosPorDia(dados.focos, hoje)} cor="var(--color-crit)" fina />
            <PontasDosDias />
          </div>
        </div>
        {apoio && <p className="mt-3 text-xs text-muted-foreground">{apoio}</p>}
      </Bloco>
      {/* sem foco no mês não há onde: a cena fica só com o zero */}
      {c.mes > 0 && (
        <ListaDeImoveis
          titulo="Onde caíram"
          cor={COR.fogo}
          vazio={{ frase: "Nenhum caiu em imóvel rural", apoio: "Fora dos imóveis do Cadastro Ambiental Rural" }}
          rodape={rodape}
          linhas={daVez.map((g, i) => {
            const { frase, apoio } = fraseDoImovel(g, hoje)
            return (
              <LinhaImovel
                key={g.imovel.cod}
                numero={i + 1}
                nome={nomeDoImovel(g.imovel)}
                resumo={<><span className="tabular-nums">{g.focos}</span> {g.focos === 1 ? "foco" : "focos"}</>}
                larguraResumo="w-16"
                ativa={passo === i + 1}
                duracaoMs={(cena.passos?.[i + 1]?.segundos ?? 0) * 1000}
                frase={frase}
                apoio={apoio}
                detalhe={
                  <MesEAnos
                    rotuloMes="Últimos 30 dias"
                    mes={<><SerieDias valores={g.porDia} cor="var(--color-crit)" fina /><PontasDosDias /></>}
                    rotuloAnos="Por ano"
                    anos={historicoDeFocos(g.imovel, dados.focosDesde ?? null, hoje)}
                    cor="var(--color-crit)"
                    textoAno={String}
                  />
                }
              />
            )
          })}
        />
      )}
    </>
  )
}

/**
 * O desmatamento dos últimos 30 dias, por imóvel rural (pedido: "vamos fazer o mesmo pra desmatamento dos últimos 30 dias"): o
 * mesmo desenho da cena dos focos. O imóvel aberto lista os alertas do mês que caíram nele (os hectares de dentro dele e quando) e
 * os hectares desmatados nele em cada ano.
 */
function CenaDesmatamento({ cena, dados, hoje, passo }: { cena: Cena; dados: DadosTela; hoje: Date; passo: number }) {
  const e = estadoDesmatamento(dados.alertas, hoje)
  const total = e.recentes.reduce((s, a) => s + a.ha, 0)
  const ultimo = e.recentes.reduce<string | null>((u, a) => (!u || a.data > u ? a.data : u), null)
  const porImovel = alertasPorImovel(dados.alertas, dados.imoveis ?? [], hoje)
  const daVez = naOrdemDosPassos(cena, porImovel.imoveis)
  const resto = porImovel.imoveis.filter((g) => !daVez.includes(g))
  const restoHa = resto.reduce((s, g) => s + g.ha, 0)
  const apoio = ultimo
    ? `${plural(e.recentes.length, "alerta", "alertas")}, o último ${quando(ultimo, hoje)}`
    : e.apoio ?? "Nenhum alerta de desmatamento no município"
  const rodape = [
    resto.length ? `Mais ${plural(resto.length, "imóvel", "imóveis")}, com ${hectares(restoHa)}` : null,
    porImovel.fora.alertas ? `${plural(porImovel.fora.alertas, "alerta", "alertas")} fora de imóvel rural, com ${hectares(porImovel.fora.ha)}` : null,
  ].filter((x): x is string => x != null)
  return (
    <>
      <Bloco titulo="Desmatamento nos últimos 30 dias" cor={COR.mata} tom={e.tom} ordem={0}>
        <NumeroDoMes valor={num(total)} zero={e.recentes.length === 0} legenda="hectares" />
        {apoio && <p className="mt-3 text-xs text-muted-foreground">{apoio}</p>}
        {/* o exemplo do ambiente de teste é dito na tela: ninguém confunde com alerta de verdade */}
        {(dados.alertasDeExemplo?.length ?? 0) > 0 && (
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span aria-hidden className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: TOM_COR.atencao }} />
            Alerta de exemplo: só no ambiente de teste
          </p>
        )}
      </Bloco>
      {/* sem alerta no mês não há onde: a cena fica só com o zero */}
      {e.recentes.length > 0 && (
        <ListaDeImoveis
          titulo="Onde foi"
          cor={COR.mata}
          vazio={{ frase: "Nenhum alerta em imóvel rural", apoio: "Fora dos imóveis do Cadastro Ambiental Rural" }}
          rodape={rodape}
          linhas={daVez.map((g, i) => {
            const { frase, apoio } = fraseDoDesmate(g, hoje)
            return (
              <LinhaImovel
                key={g.imovel.cod}
                numero={i + 1}
                nome={nomeDoImovel(g.imovel)}
                resumo={<><span className="tabular-nums">{num(g.ha)}</span> {g.ha === 1 ? "hectare" : "hectares"}</>}
                larguraResumo="w-24"
                ativa={passo === i + 1}
                duracaoMs={(cena.passos?.[i + 1]?.segundos ?? 0) * 1000}
                frase={frase}
                apoio={apoio}
                detalhe={
                  <MesEAnos
                    rotuloMes="Alertas do mês"
                    mes={
                      <ul className="space-y-1 text-xs">
                        {g.alertas.slice(0, 3).map((a) => (
                          <li key={a.id} className="flex items-baseline justify-between gap-2">
                            <span className="tabular-nums">{hectares(a.ha)}</span>
                            <span className="truncate text-muted-foreground">{quando(a.data, hoje)}</span>
                          </li>
                        ))}
                        {g.alertas.length > 3 && <li className="text-muted-foreground">e mais {g.alertas.length - 3}</li>}
                      </ul>
                    }
                    rotuloAnos="Hectares por ano"
                    anos={historicoDeDesmate(g.imovel, dados.desmatamentoDesde ?? null, hoje)}
                    cor="var(--color-warn)"
                    textoAno={(v) => num(v)}
                  />
                }
              />
            )
          })}
        />
      )}
    </>
  )
}

/**
 * o nível dos últimos dias, de hora em hora, com a linha do "normal" do mês (até onde ele chega em 9 de cada 10 dias): acima dela,
 * o rio está alto para a época. Onde a estação ficou sem mandar, a linha se interrompe (não inventa o que não foi medido)
 */
function GraficoDoNivel({ t, hoje }: { t: TelemetriaRio; hoje: Date }) {
  const pontos = nivelDosDias(t, hoje)
  const r = reguaDoMes(hoje)
  if (pontos.length < 2) return <p className="text-xs text-muted-foreground">Poucas leituras nos últimos dias</p>
  const L = 240
  const A = 56
  const inicio = hoje.getTime() - DIAS_NIVEL * 86_400_000
  const vMax = Math.max(r.p90, ...pontos.map((p) => p.cm)) * 1.08
  const vMin = Math.min(r.p50, ...pontos.map((p) => p.cm)) * 0.85
  const x = (iso: string) => ((new Date(iso).getTime() - inicio) / (hoje.getTime() - inicio)) * L
  const y = (cm: number) => A - ((cm - vMin) / (vMax - vMin)) * A
  // trechos contínuos: mais de 3 horas sem leitura corta a linha
  const trechos: { quando: string; cm: number }[][] = []
  pontos.forEach((p, i) => {
    const antes = pontos[i - 1]
    if (!antes || new Date(p.quando).getTime() - new Date(antes.quando).getTime() > 3 * 3_600_000) trechos.push([])
    trechos[trechos.length - 1].push(p)
  })
  const linha = (tr: { quando: string; cm: number }[]) => tr.map((p, i) => `${i ? "L" : "M"}${x(p.quando).toFixed(1)},${y(p.cm).toFixed(1)}`).join("")
  const area = (tr: { quando: string; cm: number }[]) => `${linha(tr)}L${x(tr[tr.length - 1].quando).toFixed(1)},${A}L${x(tr[0].quando).toFixed(1)},${A}Z`
  const yNormal = y(r.p90)
  return (
    <div>
      <div className="relative">
        <svg viewBox={`0 0 ${L} ${A}`} preserveAspectRatio="none" className="block h-14 w-full overflow-visible" aria-hidden>
          {trechos.map((tr, i) => (
            <path key={`a${i}`} d={area(tr)} style={{ fill: "color-mix(in srgb, var(--color-water) 18%, transparent)" }} />
          ))}
          <line x1={0} x2={L} y1={yNormal} y2={yNormal} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" style={{ stroke: "var(--color-muted-foreground)", strokeWidth: 1 }} />
          {trechos.map((tr, i) => (
            <path key={`l${i}`} d={linha(tr)} fill="none" vectorEffect="non-scaling-stroke" style={{ stroke: "var(--color-water)", strokeWidth: 2, strokeLinejoin: "round" }} />
          ))}
        </svg>
        <span
          className="absolute right-0 -translate-y-full pb-0.5 text-[10px] leading-none text-muted-foreground"
          style={{ top: `${(yNormal / A) * 100}%` }}
        >
          Normal até {metros(r.p90)}
        </span>
      </div>
      <div className="mt-1 flex justify-between text-[10px] leading-none text-muted-foreground" aria-hidden>
        <span>Há {DIAS_NIVEL} dias</span>
        <span>Agora</span>
      </div>
    </div>
  )
}

/** a palavra curta do estado, com o ponto da cor (o tom é dito em cor e em palavra) */
function ResumoDoRio({ p }: { p: PontoDeRio }) {
  return (
    <span className="flex items-center justify-end gap-1.5">
      <span aria-hidden className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: TOM_COR[p.estado.tom] }} />
      {p.estado.resumo}
    </span>
  )
}

/**
 * Os rios (pedido: "uma visão tipo o zoom do desmatamento, falando o status do Miranda, do Formoso: turbidez, o que tiver de
 * dados"). Primeiro a visão do município com todos os pontos de medição; depois o mapa aproxima o trecho de cada rio onde se mede
 * e a linha dele acende e abre aqui: o nível de hora em hora (a telemetria da ANA) ou a última coleta (turbidez, visibilidade).
 */
function CenaRios({ cena, dados, hoje, passo }: { cena: Cena; dados: DadosTela; hoje: Date; passo: number }) {
  const pontos = pontosDosRios(dados.rios ?? [], dados.estacoes, hoje)
  // a ordem dos passos é a do mapa (e do número no mapa); quem não tem ponto vem no fim, sem passo
  const idsDosPassos = (cena.passos ?? []).slice(1).map((p) => p.imovel)
  const daVez = [...idsDosPassos.flatMap((id) => pontos.filter((p) => p.id === id)), ...pontos.filter((p) => !idsDosPassos.includes(p.id))]
  return (
    <Bloco titulo="Rios agora" cor={COR.agua} tom={cena.tom} ordem={0}>
      <div className="space-y-3">
        {daVez.map((p, i) => {
          const indice = idsDosPassos.indexOf(p.id)
          return (
            <LinhaImovel
              key={p.id}
              numero={i + 1}
              nome={p.titulo}
              resumo={<ResumoDoRio p={p} />}
              larguraResumo="w-24"
              ativa={indice >= 0 && passo === indice + 1}
              duracaoMs={(cena.passos?.[indice + 1]?.segundos ?? 0) * 1000}
              frase={p.estado.frase}
              apoio={p.estado.apoio}
              detalhe={
                <div className="pt-3">
                  {p.telemetria && <GraficoDoNivel t={p.telemetria} hoje={hoje} />}
                  <p className={`text-[10px] leading-none text-muted-foreground ${p.telemetria ? "mt-2" : ""}`}>
                    {p.telemetria ? `Medido na ${p.onde}, pela ANA, de 15 em 15 minutos` : `Coleta no ${p.onde}`}
                  </p>
                </div>
              }
            />
          )
        })}
      </div>
    </Bloco>
  )
}

// ── Ações ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** a cor de cada prioridade, a mesma do ponto no mapa: imediata em vermelho, acompanhar em âmbar */
const COR_PRIORIDADE: Record<AcaoTela["prioridade"], string> = { imediata: "var(--color-crit)", acompanhar: "var(--color-warn)" }

/**
 * as cenas das ações para o secretário (pedido: "ações que foram realizadas e identificadas, sugerindo ao secretário próximos
 * passos"). Na visão, quantos lugares e em que fazendas; depois um lugar de cada vez: a fazenda, o que a equipe viu, por que
 * importa e o próximo passo, que é o que o secretário leva da tela. A foto fica no mapa, ao lado do ponto (FotoDaAcao, TelaTV)
 */
function CenaAcoes({ cena, dados, hoje, passo }: { cena: Cena; dados: DadosTela; hoje: Date; passo: number }) {
  const prioridade: AcaoTela["prioridade"] = cena.id === "acoes" ? "imediata" : "acompanhar"
  const lista = acoesDaCena(dados.acoes, prioridade)
  const cor = COR_PRIORIDADE[prioridade]
  const daVez = passo >= 1 ? lista[passo - 1] ?? null : null
  const duracaoMs = (cena.passos?.[passo]?.segundos ?? 0) * 1000
  const datas = lista.map((a) => a.observadoEm).filter((d): d is string => d != null).sort()
  const mes = (iso: string) => format(new Date(iso), "MMMM", { locale: ptBR })
  const quandoFoi = datas.length
    ? mes(datas[0]) === mes(datas[datas.length - 1])
      ? `Visto em campo em ${mes(datas[0])}`
      : `Visto em campo de ${mes(datas[0])} a ${mes(datas[datas.length - 1])}`
    : null
  return (
    <>
      <Bloco titulo={cena.titulo} cor={cor} tom={cena.tom} ordem={0}>
        {/* um traço por lugar: o de agora enche no tempo dele, os que passaram ficam cheios. Diz quanto falta sem número */}
        <Andamento total={lista.length} atual={passo - 1} cor={cor} duracaoMs={duracaoMs} />
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={daVez?.id ?? "visao"}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="mt-4"
          >
            {daVez ? <AcaoDaVez acao={daVez} hoje={hoje} /> : <Frase frase={cena.frase} apoio={quandoFoi} />}
          </motion.div>
        </AnimatePresence>
      </Bloco>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={daVez?.id ?? "visao"} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
          {daVez ? (
            <Bloco titulo="Próximo passo" cor={cor} ordem={1}>
              <p className="text-base font-semibold leading-snug">{passoDaAcao(daVez.proximoPasso)}</p>
              {daVez.mitigacao && <Mitigacao acao={daVez} />}
            </Bloco>
          ) : (
            <Bloco titulo="Onde" cor={cor} ordem={1}>
              <ul className="space-y-1">
                {fazendasDasAcoes(lista).map((f) => (
                  <li key={f.nome} className="flex min-h-[28px] items-baseline gap-3">
                    <span className={`min-w-0 flex-1 truncate text-sm ${f.nome === SEM_IMOVEL ? "text-muted-foreground" : "font-medium"}`}>
                      {f.nome}
                      {f.foraDoMunicipio && <span className="font-normal text-muted-foreground"> · fora do município</span>}
                    </span>
                    <span className="w-20 flex-none text-right text-xs text-muted-foreground">{f.acoes === 1 ? "1 lugar" : `${f.acoes} lugares`}</span>
                  </li>
                ))}
              </ul>
            </Bloco>
          )}
        </motion.div>
      </AnimatePresence>
    </>
  )
}

/** o lugar da vez: a fazenda grande (é o que se procura na sala), quando foi visto e onde, o que se viu e por que importa */
function AcaoDaVez({ acao, hoje }: { acao: AcaoTela; hoje: Date }) {
  const fazenda = nomeDaFazenda(acao.fazenda)
  const quando = diaDaAcao(acao.observadoEm, hoje)
  // fora de imóvel do CAR, o nome do ponto diz onde é ("dreno da São Francisco e Gramado"), quando diz alguma coisa
  const titulo = fazenda ?? nomeDoPonto(acao.titulo) ?? "Fora de imóvel rural"
  const onde = [quando ? `Visto em ${quando}` : null, !fazenda && titulo !== "Fora de imóvel rural" ? "fora de imóvel do CAR" : null]
    .filter(Boolean).join(", ")
  return (
    <>
      <p className="text-2xl font-semibold leading-tight">{titulo}</p>
      {onde && <p className="mt-1 text-xs text-muted-foreground">{onde}</p>}
      <p className="mt-4 text-[13px] font-semibold text-muted-foreground">O que a equipe viu</p>
      <p className="mt-1 text-[15px] leading-snug">{acao.oQueSeVe}</p>
      {acao.porQueImporta && (
        <>
          <p className="mt-4 text-[13px] font-semibold text-muted-foreground">Por que importa</p>
          <p className="mt-1 text-sm leading-snug text-muted-foreground">{acao.porQueImporta}</p>
        </>
      )}
    </>
  )
}

/** o que a equipe já fez no lugar: o ponto verde quando está resolvendo, âmbar quando ficou pela metade (o estado em cor e em frase) */
function Mitigacao({ acao }: { acao: AcaoTela }) {
  const funcionando = acao.mitigacaoEstado === "funcionando"
  const rotulo = acao.mitigacaoEstado == null ? "Já feito" : funcionando ? "Já feito e funcionando" : "Feito, mas incompleto"
  return (
    <p className="mt-3 flex items-start gap-2 text-xs leading-snug text-muted-foreground">
      <span
        aria-hidden
        className="mt-[5px] h-2 w-2 flex-none rounded-full"
        style={{ background: acao.mitigacaoEstado === "incompleta" ? TOM_COR.atencao : TOM_COR.ok }}
      />
      <span>
        <span className="font-medium text-foreground">{rotulo}:</span> {acao.mitigacao}
      </span>
    </p>
  )
}

/** um traço por lugar da cena: os que passaram cheios, o de agora enchendo no tempo dele, os que faltam apagados */
function Andamento({ total, atual, cor, duracaoMs }: { total: number; atual: number; cor: string; duracaoMs: number }) {
  const reduzir = useReducedMotion()
  return (
    <div aria-hidden className="mt-1 flex gap-1">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className="relative h-[3px] flex-1 overflow-hidden rounded-full bg-border">
          {i < atual && <span className="absolute inset-0" style={{ background: cor }} />}
          {i === atual && (
            <motion.span
              key={`${i}-${duracaoMs}`}
              className="absolute inset-0 origin-left"
              style={{ background: cor }}
              // `transform` inteiro: o navegador anima sozinho, fora do JavaScript
              initial={{ transform: `scaleX(${reduzir ? 1 : 0})` }}
              animate={{ transform: "scaleX(1)" }}
              transition={{ duration: reduzir ? 0 : duracaoMs / 1000, ease: "linear" }}
            />
          )}
        </span>
      ))}
    </div>
  )
}


export function CorpoDaCena({ cena, dados, hoje, satelite = null, fase = "hora", passo = 0 }: { cena: Cena; dados: DadosTela; hoje: Date; satelite?: SateliteDaCena; fase?: FaseChuva; passo?: number }) {
  switch (cena.id) {
    case "abertura": return <CenaAbertura dados={dados} hoje={hoje} />
    case "tempo": return <CenaTempo dados={dados} hoje={hoje} satelite={satelite} fase={fase} duracaoMs={cena.segundos * 1000} />
    case "focos": return <CenaFocos cena={cena} dados={dados} hoje={hoje} passo={passo} />
    case "desmatamento": return <CenaDesmatamento cena={cena} dados={dados} hoje={hoje} passo={passo} />
    case "rios": return <CenaRios cena={cena} dados={dados} hoje={hoje} passo={passo} />
    case "acoes":
    case "acompanhar": return <CenaAcoes cena={cena} dados={dados} hoje={hoje} passo={passo} />
  }
}
