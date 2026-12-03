"use client"

import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import type { LucideIcon } from "lucide-react"
import { ArrowUp, CloudRain, Flame, LayoutGrid, Thermometer, TreePine, Waves } from "lucide-react"
import { differenceInCalendarDays, parseISO, format } from "date-fns"
import { TOM_COR, TOM_PALAVRA, quando } from "@/components/situacao/estado"
import {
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

// As cenas da tela no desenho do Prisma: o painel da receita 19.2 (cabeçalho de uma linha, base cinza, um cartão branco com título
// por assunto, a fonte embaixo), como o painel Situação do mapa (13.10). Números em mono (5); gráficos de barra como os do Fogo
// Mensal, com o valor escrito em cima de cada barra e o destaque em cor cheia. Tudo é desenhado no tamanho do produto; a TV amplia
// a tela inteira (TelaTV).

export const ICONE_CENA: Record<CenaId, LucideIcon> = {
  abertura: LayoutGrid,
  tempo: CloudRain,
  focos: Flame,
  desmatamento: TreePine,
  rios: Waves,
}

const grau = (v: number) => `${Math.round(v)}°`
const num = (v: number, casas = 1) => v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? casas : 0 })
const dia = (iso: string) => parseISO(`${iso.slice(0, 10)}T00:00:00`)

/**
 * a cor de cada assunto, a mesma do mapa: chuva e rio em azul (água), fogo e calor em vermelho, desmatamento em âmbar. Entra no
 * ícone, numa pastilha clara, para o painel não ser todo cinza; o estado (bom, atenção, crítico) continua no ponto ao lado.
 */
const COR_DO_ICONE = new Map<LucideIcon, string>([
  [CloudRain, "var(--color-water)"],
  [Waves, "var(--color-water)"],
  [Flame, "var(--color-crit)"],
  [Thermometer, "var(--color-crit)"],
  [TreePine, "var(--color-warn)"],
])

/** o ícone do assunto na cor dele, sobre a mesma cor bem clara */
function IconeAssunto({ icone: Icone, grande = false }: { icone: LucideIcon; grande?: boolean }) {
  const cor = COR_DO_ICONE.get(Icone) ?? "var(--color-muted-foreground)"
  return (
    <span
      aria-hidden
      className={`flex flex-none items-center justify-center rounded-md ${grande ? "h-8 w-8" : "h-6 w-6"}`}
      style={{ background: `color-mix(in srgb, ${cor} 14%, var(--color-card))`, color: cor }}
    >
      <Icone className={grande ? "h-[18px] w-[18px]" : "h-3.5 w-3.5"} />
    </span>
  )
}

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

function Cartao({ titulo, icone: Icone, tom, children, ordem, compacto = false }: { titulo: string; icone: LucideIcon; tom?: Tom; children: React.ReactNode; ordem: number; compacto?: boolean }) {
  const reduzir = useReducedMotion()
  return (
    <motion.div
      initial={reduzir ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, delay: reduzir ? 0 : 0.12 + ordem * 0.08, ease: [0.2, 0.8, 0.2, 1] }}
      className="rounded-lg border border-border bg-card p-4"
    >
      <div className="flex items-center gap-2">
        <IconeAssunto icone={Icone} />
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium text-muted-foreground">{titulo}</h3>
        {/* na TV o selo só aparece quando há o que avisar: "Tudo certo" em todo cartão calmo não dizia nada */}
        {tom && tom !== "ok" && <Estado tom={tom} />}
      </div>
      {/* 12 px entre o título e o conteúdo (6.3); na abertura, que lista todos os assuntos, 8 */}
      <div className={compacto ? "mt-2" : "mt-3"}>{children}</div>
    </motion.div>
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
          <span className={`font-mono text-xs tabular-nums ${i.destaque ? "font-medium text-foreground" : "text-muted-foreground"}`}>{i.texto}</span>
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

const ICONE_PLACAR: Record<Placar["assunto"], LucideIcon> = { chuva: CloudRain, focos: Flame, desmatamento: TreePine }
const NOME_PLACAR: Record<Placar["assunto"], string> = { chuva: "Chuva", focos: "Focos de calor", desmatamento: "Desmatamento" }

/**
 * A abertura responde "o que aconteceu nas últimas 24 horas?", para ler de longe: a frase primeiro (o que aconteceu, do mais grave
 * ao mais calmo), depois o placar com três números grandes, e só então o que vem pela frente. Três pesos diferentes, não quatro
 * cartões iguais. O zero fica em cinza: o número que aparece é o que pede atenção.
 */
function CenaAbertura({ dados, hoje }: { dados: DadosTela; hoje: Date }) {
  const reduzir = useReducedMotion()
  const r = ultimas24h(dados, hoje)
  const prev = dados.previsao ? vaiChover(dados.previsao.horas, dados.previsao.dias, hoje) : null
  const entrar = (ordem: number) => ({
    initial: reduzir ? { opacity: 0 } : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.32, delay: reduzir ? 0 : 0.12 + ordem * 0.08, ease: [0.2, 0.8, 0.2, 1] as const },
  })
  return (
    <>
      {/* sem frase em cima: o placar já diz o que aconteceu (correção: "últimas 24 precisa mesmo de um texto?"); o período é o título */}
      <motion.div {...entrar(0)} className="rounded-lg border border-border bg-card">
        <p className="px-4 pt-3 text-sm font-medium text-muted-foreground">Últimas 24 horas</p>
        <ul className="divide-y divide-border">
        {r.placar.map((p) => {
          const Icone = ICONE_PLACAR[p.assunto]
          const chama = p.tom === "crit" || p.tom === "atencao"
          const zero = p.valor === "0"
          return (
            <li key={p.assunto} className="flex min-h-14 items-center gap-3 px-4 py-2.5">
              <IconeAssunto icone={Icone} grande />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{NOME_PLACAR[p.assunto]}</p>
                {p.apoio && <p className="mt-0.5 truncate text-xs text-muted-foreground">{p.apoio}</p>}
              </div>
              {/* o ponto do estado tem lugar fixo, mesmo quando não aparece, e o número fica numa coluna de largura fixa, centrado,
                  com a unidade pequena embaixo: os três números ficam no mesmo eixo, qualquer que seja a unidade (correção: "um
                  está mais pra esquerda, outro pra direita") */}
              <span aria-hidden className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: chama ? TOM_COR[p.tom] : "transparent" }} />
              <p className="flex w-16 flex-none flex-col items-center">
                {p.valor == null ? (
                  <span className="whitespace-nowrap text-[10px] text-muted-foreground">Sem leitura</span>
                ) : (
                  <>
                    <span className={`font-mono text-3xl font-medium tabular-nums leading-none tracking-tight ${zero ? "text-muted-foreground" : "text-foreground"}`}>{p.valor}</span>
                    <span className="mt-0.5 text-[10px] leading-none text-muted-foreground">{p.unidade}</span>
                  </>
                )}
              </p>
            </li>
          )
        })}
        </ul>
      </motion.div>

      <Temperaturas dados={dados} />

      {prev && prev.tom !== "neutro" && (
        <Cartao titulo="A seguir" icone={CloudRain} tom={prev.tom} ordem={2} compacto>
          <Frase frase={prev.frase} />
        </Cartao>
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
  return (
    <Cartao titulo={`Temperatura às ${format(new Date(ultima), "H")}h`} icone={Thermometer} ordem={1} compacto>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${lidas.length}, minmax(0, 1fr))` }}>
        {lidas.map((e) => (
          // como o placar (correção: "o mesmo para a temperatura agora"): número grande e centrado na coluna, o vento pequeno embaixo.
          // Sem nome (C41): o número se liga ao círculo da estação no mapa pelo valor, pela cor e pela ordem (oeste para leste)
          <div key={e.id} className="flex min-w-0 flex-col items-center text-center">
            {/* a amostra fica junto do número que ela pinta (C40), por fora dele: o número fica no centro da coluna; é a cor do
                círculo desta estação no mapa, mais quente, mais vermelho */}
            <p className="relative">
              <span
                aria-hidden
                className="absolute right-full top-1/2 mr-1.5 h-2.5 w-2.5 -translate-y-1/2 rounded-full ring-1 ring-foreground/10"
                style={{ background: corDoClima(intensidadeCalor(e.temperatura), "var(--color-crit)").fundo }}
              />
              <span className="font-mono text-3xl font-medium tabular-nums leading-none tracking-tight">{grau(e.temperatura as number)}</span>
            </p>
            <Vento de={e.ventoDe} kmh={e.ventoKmh} />
          </div>
        ))}
      </div>
      {maximas.length > 0 && minimas.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Nas últimas 24 horas, mínima de <span className="font-mono tabular-nums">{grau(Math.min(...minimas))}</span> e máxima de{" "}
          <span className="font-mono tabular-nums">{grau(Math.max(...maximas))}</span>
        </p>
      )}
    </Cartao>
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
      <span className="truncate font-mono tabular-nums">{v.texto}</span>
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

const TINTA_ATIVA = "color-mix(in srgb, var(--color-primary) 7%, var(--color-card))"
const FIO_ATIVO = "color-mix(in srgb, var(--color-primary) 30%, transparent)"

/**
 * uma etapa do "Como está agora". As três ficam sempre à vista, na ordem em que passam no mapa: quem olha sabe o que vem. A da vez
 * fica acesa (fundo verde claro, número cheio, "No mapa"), aberta, e um fio embaixo enche no tempo dela, como o passador das
 * cenas: dá para ver que vai trocar, e quando (correção: "só troca do nada"). As outras ficam numa linha só, com a resposta curta
 * à direita, apagadas. Sem `duracaoMs` não há troca (uma etapa só): fica aberta, sem número nem destaque.
 */
function Etapa({ numero, rotulo, ativa, duracaoMs, frase, apoio, detalhe }: {
  numero: number
  rotulo: string
  ativa: boolean
  duracaoMs: number | null
  frase: string
  apoio?: string | null
  /** o que só aparece na vez dela: o gráfico, a escala da cor */
  detalhe?: React.ReactNode
}) {
  const reduzir = useReducedMotion()
  const passo = duracaoMs != null
  const acesa = ativa && passo
  const aberta = ativa || !passo
  return (
    <div
      className={`relative overflow-hidden rounded-md px-3 transition-[background-color,box-shadow] duration-500 ${aberta ? "py-3" : "py-2.5"}`}
      style={{ background: acesa ? TINTA_ATIVA : "transparent", boxShadow: acesa ? `inset 0 0 0 1px ${FIO_ATIVO}` : "inset 0 0 0 1px transparent" }}
    >
      <div className="flex h-5 items-center gap-2">
        {passo && (
          <span
            aria-hidden
            className={`flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full font-mono text-[10px] font-semibold tabular-nums transition-colors duration-500 ${ativa ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
          >
            {numero}
          </span>
        )}
        <p className={`flex-none text-xs font-medium transition-colors duration-500 ${ativa ? "text-foreground" : "text-muted-foreground"}`}>{rotulo}</p>
        {/* à direita, na mesma coluna em todas: "No mapa" na da vez, a resposta curta nas outras (crossfade, nada pisca) */}
        <div className="relative h-5 min-w-0 flex-1">
          <AnimatePresence initial={false}>
            <motion.span
              key={acesa ? "no-mapa" : "resumo"}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="absolute inset-0 flex items-center justify-end"
            >
              {acesa ? (
                <span className="flex items-center gap-1 text-[10px] font-medium text-primary">
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-primary" />
                  No mapa
                </span>
              ) : !aberta ? (
                <span className="truncate text-xs text-muted-foreground">{frase}</span>
              ) : null}
            </motion.span>
          </AnimatePresence>
        </div>
      </div>
      <Recolhe aberto={aberta}>
        <div className="pt-2">
          <Frase frase={frase} apoio={apoio} />
          {detalhe}
        </div>
      </Recolhe>
      {acesa && !reduzir && (
        <motion.span
          aria-hidden
          className="absolute bottom-0 left-0 h-0.5 w-full origin-left bg-primary"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: duracaoMs / 1000, ease: "linear" }}
        />
      )}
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
        Imagem das <span className="font-mono tabular-nums">{hora(s.ate)}</span>
      </p>
    )
  }
  const fracao = s.indice / (s.total - 1)
  // o ponto anda no mesmo passo das imagens, sem parar entre uma e outra
  const andar = reduzir ? undefined : `${PASSO_NUVENS_MS}ms linear`
  return (
    <div className="flex items-center gap-2 pt-3 text-[10px] text-muted-foreground">
      <span className="font-mono tabular-nums">{hora(s.de)}</span>
      <div className="relative h-px flex-1 bg-border">
        <span aria-hidden className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${fracao * 100}%`, transition: andar && `width ${andar}` }} />
        <span
          aria-hidden
          className="absolute top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary"
          style={{ left: `${fracao * 100}%`, transition: andar && `left ${andar}` }}
        />
      </div>
      {/* a ponta da direita é a imagem mais nova: ganha peso quando o ponto chega nela */}
      <span className={`font-mono tabular-nums transition-colors duration-300 ${s.indice === s.total - 1 ? "font-medium text-foreground" : ""}`}>{hora(s.ate)}</span>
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
      <div className="relative mt-1 h-3 font-mono text-[10px] tabular-nums text-muted-foreground">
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
      <Cartao titulo="Como está agora" icone={CloudRain} tom={tomAgora} ordem={0}>
        {/* as etapas encostam na borda do cartão por dentro: o fundo aceso precisa de folga em volta do texto */}
        <div className="-mx-3 -mb-1 space-y-1.5">
          {temEstacoes ? (
            <>
              <Etapa
                numero={1}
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
                numero={2}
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
              numero={1}
              rotulo="Pelo modelo do tempo"
              ativa={fase !== "nuvens"}
              duracaoMs={sat ? ETAPA_MS.hora + ETAPA_MS.dia : null}
              frase={modelo.frase}
              apoio={p?.chuva24h != null ? "Estimativa: não há estação no município" : null}
            />
          )}
          {satelite != null && (
            <Etapa
              numero={temEstacoes ? 3 : 2}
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
      </Cartao>
      {p && (
        <Cartao titulo="Vai chover?" icone={CloudRain} tom={vai.tom} ordem={1}>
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
        </Cartao>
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
 * um imóvel na lista de uma cena por imóvel (focos, desmatamento), no desenho das etapas da chuva: todos à vista, na ordem em que
 * o mapa passa por eles, com o número que o imóvel leva no mapa. O da vez fica aceso e aberto, com o histórico, e um fio embaixo
 * enche no tempo dele; os outros ficam numa linha, com o resumo à direita, na mesma coluna em todas as linhas (no da vez, "No mapa").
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
  const reduzir = useReducedMotion()
  return (
    <div
      className={`relative overflow-hidden rounded-md px-3 transition-[background-color,box-shadow] duration-500 ${ativa ? "py-3" : "py-2.5"}`}
      style={{ background: ativa ? TINTA_ATIVA : "transparent", boxShadow: ativa ? `inset 0 0 0 1px ${FIO_ATIVO}` : "inset 0 0 0 1px transparent" }}
    >
      {/* o nome da fazenda é o que se lê de longe (pedido: "o nome da fazenda precisa ficar mais evidente"): o maior texto da linha */}
      <div className="flex h-7 items-center gap-2.5">
        <span
          aria-hidden
          className={`flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full font-mono text-[11px] font-semibold tabular-nums transition-colors duration-500 ${ativa ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
        >
          {numero}
        </span>
        <p className={`min-w-0 flex-1 truncate text-base font-semibold leading-tight transition-colors duration-500 ${ativa ? "text-foreground" : "text-foreground/70"}`}>{nome}</p>
        <div className={`relative h-7 flex-none ${larguraResumo}`}>
          <AnimatePresence initial={false}>
            <motion.span
              key={ativa ? "no-mapa" : "resumo"}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="absolute inset-0 flex items-center justify-end"
            >
              {ativa ? (
                <span className="flex items-center gap-1 text-[10px] font-medium text-primary">
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-primary" />
                  No mapa
                </span>
              ) : (
                <span className="whitespace-nowrap text-xs text-muted-foreground">{resumo}</span>
              )}
            </motion.span>
          </AnimatePresence>
        </div>
      </div>
      <Recolhe aberto={ativa}>
        <div className="pt-2">
          <Frase frase={frase} apoio={apoio} />
          {detalhe}
        </div>
      </Recolhe>
      {ativa && !reduzir && (
        <motion.span
          aria-hidden
          className="absolute bottom-0 left-0 h-0.5 w-full origin-left bg-primary"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: duracaoMs / 1000, ease: "linear" }}
        />
      )}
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
    <div className="flex items-end gap-4 pt-3">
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

/** o número grande do cartão do mês; o zero fica cinza, como no placar da abertura (o número que aparece é o que pede atenção) */
function NumeroDoMes({ valor, zero, legenda }: { valor: string; zero: boolean; legenda: string }) {
  return (
    <div className="flex-none">
      <p className={`font-mono text-4xl font-medium tabular-nums leading-none tracking-tight ${zero ? "text-muted-foreground" : ""}`}>{valor}</p>
      <p className="mt-1.5 text-sm text-muted-foreground">{legenda}</p>
    </div>
  )
}

/** a lista "Onde…" de uma cena por imóvel: os imóveis da volta, na ordem do mapa, e o que não coube numa linha embaixo */
function ListaDeImoveis({ titulo, icone, vazio, linhas, rodape }: {
  titulo: string
  icone: LucideIcon
  vazio: { frase: string; apoio: string }
  linhas: React.ReactNode[]
  rodape: string[]
}) {
  return (
    <Cartao titulo={titulo} icone={icone} ordem={1} compacto>
      {linhas.length === 0 ? (
        <Frase frase={vazio.frase} apoio={vazio.apoio} />
      ) : (
        <>
          <div className="-mx-3 -mb-1 space-y-1.5">{linhas}</div>
          {rodape.length > 0 && <p className="mt-3 text-xs text-muted-foreground">{rodape.join(" · ")}</p>}
        </>
      )}
    </Cartao>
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
      <Cartao titulo="Focos de calor nos últimos 30 dias" icone={Flame} tom={e.tom} ordem={0}>
        <div className="flex items-end gap-5">
          <NumeroDoMes valor={String(c.mes)} zero={c.mes === 0} legenda={c.mes === 1 ? "foco" : "focos"} />
          <div className="min-w-0 flex-1">
            <SerieDias valores={focosPorDia(dados.focos, hoje)} cor="var(--color-crit)" fina />
            <PontasDosDias />
          </div>
        </div>
        {apoio && <p className="mt-2 text-xs text-muted-foreground">{apoio}</p>}
      </Cartao>
      {/* sem foco no mês não há onde: a cena fica só com o zero */}
      {c.mes > 0 && (
        <ListaDeImoveis
          titulo="Onde caíram"
          icone={Flame}
          vazio={{ frase: "Nenhum caiu em imóvel rural", apoio: "Fora dos imóveis do Cadastro Ambiental Rural" }}
          rodape={rodape}
          linhas={daVez.map((g, i) => {
            const { frase, apoio } = fraseDoImovel(g, hoje)
            return (
              <LinhaImovel
                key={g.imovel.cod}
                numero={i + 1}
                nome={nomeDoImovel(g.imovel)}
                resumo={<><span className="font-mono tabular-nums">{g.focos}</span> {g.focos === 1 ? "foco" : "focos"}</>}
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
      <Cartao titulo="Desmatamento nos últimos 30 dias" icone={TreePine} tom={e.tom} ordem={0}>
        <NumeroDoMes valor={num(total)} zero={e.recentes.length === 0} legenda="hectares" />
        {apoio && <p className="mt-2 text-xs text-muted-foreground">{apoio}</p>}
        {/* o exemplo do ambiente de teste é dito na tela: ninguém confunde com alerta de verdade */}
        {(dados.alertasDeExemplo?.length ?? 0) > 0 && (
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span aria-hidden className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: TOM_COR.atencao }} />
            Alerta de exemplo: só no ambiente de teste
          </p>
        )}
      </Cartao>
      {/* sem alerta no mês não há onde: a cena fica só com o zero */}
      {e.recentes.length > 0 && (
        <ListaDeImoveis
          titulo="Onde foi"
          icone={TreePine}
          vazio={{ frase: "Nenhum alerta em imóvel rural", apoio: "Fora dos imóveis do Cadastro Ambiental Rural" }}
          rodape={rodape}
          linhas={daVez.map((g, i) => {
            const { frase, apoio } = fraseDoDesmate(g, hoje)
            return (
              <LinhaImovel
                key={g.imovel.cod}
                numero={i + 1}
                nome={nomeDoImovel(g.imovel)}
                resumo={<><span className="font-mono tabular-nums">{num(g.ha)}</span> {g.ha === 1 ? "hectare" : "hectares"}</>}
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
                            <span className="font-mono tabular-nums">{hectares(a.ha)}</span>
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
    <Cartao titulo="Rios agora" icone={Waves} tom={cena.tom} ordem={0} compacto>
      <div className="-mx-3 -mb-1 space-y-1.5">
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
    </Cartao>
  )
}

export function CorpoDaCena({ cena, dados, hoje, satelite = null, fase = "hora", passo = 0 }: { cena: Cena; dados: DadosTela; hoje: Date; satelite?: SateliteDaCena; fase?: FaseChuva; passo?: number }) {
  switch (cena.id) {
    case "abertura": return <CenaAbertura dados={dados} hoje={hoje} />
    case "tempo": return <CenaTempo dados={dados} hoje={hoje} satelite={satelite} fase={fase} duracaoMs={cena.segundos * 1000} />
    case "focos": return <CenaFocos cena={cena} dados={dados} hoje={hoje} passo={passo} />
    case "desmatamento": return <CenaDesmatamento cena={cena} dados={dados} hoje={hoje} passo={passo} />
    case "rios": return <CenaRios cena={cena} dados={dados} hoje={hoje} passo={passo} />
  }
}
