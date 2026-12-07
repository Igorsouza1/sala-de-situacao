"use client"

import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import type { LucideIcon } from "lucide-react"
import { ArrowUp, ClipboardCheck, CloudRain, Flame, LayoutGrid, Sprout, TreePine, Waves } from "lucide-react"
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
  chuvaDeAgora,
  chuvaHoraAHora,
  linhaDas24h,
  vaiChover,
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
import { pontosDosRios, type PontoDeRio } from "@/lib/tela/rios"
import { PainelDoRio } from "./grafico-do-rio"
import { previsaoDoTurvamento } from "@/lib/tela/turvamento"
import { fraseDaMargem, hectaresDaMargem, nomeCurtoDaMargem, notasDaMargem, parteDasFazendas } from "@/lib/tela/margens"
import { corDoClima } from "./cor-clima"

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
  margens: Sprout,
  acoes: ClipboardCheck,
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

/** a vez de cada leitura no mapa da cena da chuva: a chuva das 24 horas nas estações, depois as nuvens (uma coisa de cada vez) */
export type FaseChuva = "dia" | "nuvens"

/** quanto tempo os círculos das 24 horas ficam sozinhos no mapa; as nuvens ficam com o resto da cena (boletim.ts, SEGUNDOS_TEMPO) */
export const ETAPA_MS = { dia: 12_000 } as const

const PESO_TOM: Record<Tom, number> = { crit: 0, atencao: 1, ok: 2, neutro: 3 }
const pior = (a: Tom, b: Tom) => (PESO_TOM[b] < PESO_TOM[a] ? b : a)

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
            data-enche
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
 * uma linha do "Agora": o rótulo à esquerda e a resposta à direita, na mesma coluna nas duas linhas (6.2 regra 8). A que está no
 * mapa acende o rótulo e enche o trilho no tempo dela: dá para ver o que o mapa mostra, e quando troca. A resposta nova faz
 * crossfade (8.4)
 */
function LinhaDoAgora({ rotulo, texto, noMapa, duracaoMs }: { rotulo: string; texto: string; noMapa: boolean; duracaoMs: number | null }) {
  return (
    <div className="relative pl-4">
      <Trilho acesa={noMapa && duracaoMs != null} duracaoMs={duracaoMs ?? 0} />
      <div className="flex items-baseline gap-3 py-1">
        <p className={`w-28 flex-none text-sm transition-colors duration-500 ${noMapa ? "font-medium text-foreground" : "text-muted-foreground"}`}>{rotulo}</p>
        <div className="grid min-w-0 flex-1">
          <AnimatePresence initial={false}>
            <motion.p
              key={texto}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="col-start-1 row-start-1 text-sm leading-snug text-foreground"
            >
              {texto}
            </motion.p>
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}

/**
 * A cena da chuva responde duas perguntas, um bloco para cada (pedido: "o card de chuva tá poluído, exige pensar demais"):
 *   Agora: uma frase grande diz se está chovendo, em palavras (sem mm por hora). Embaixo, duas linhas iguais: quanto choveu nas
 *   últimas 24 horas, com o horário, e o que o satélite vê. O mapa mostra os círculos das 24 horas e depois as nuvens passam; a
 *   linha do que está no mapa acende. A régua da cor fica uma vez só, na legenda do mapa (TelaTV).
 *   Previsão: a frase do próximo dia com chuva e os dias em barras. Não está no mapa.
 */
function CenaTempo({ dados, hoje, satelite, fase, duracaoMs }: { dados: DadosTela; hoje: Date; satelite: SateliteDaCena; fase: FaseChuva; duracaoMs: number }) {
  const p = dados.previsao
  const vai = vaiChover(p?.horas, p?.dias, hoje)
  const dias = (p?.dias ?? []).filter((d) => differenceInCalendarDays(dia(d.data), hoje) >= 0).slice(0, 5)

  const temEstacoes = dados.clima.length > 0
  const dia24h = linhaDas24h(dados.clima, chuvaHoraAHora(dados.clima))
  // sem estação no município, quem fala do chão é a estimativa do modelo do tempo (o mapa mostra a mesma frase no meio dele)
  const modelo = chuva24h(p?.chuva24h)
  const agora = temEstacoes
    ? chuvaDeAgora(dados.clima)
    : { tom: modelo.tom, frase: modelo.frase, apoio: p?.chuva24h != null ? "Estimativa do modelo do tempo: não há estação no município" : null }

  const sat = typeof satelite === "object" ? satelite : null
  const textoSat = sat ? sat.frase : satelite === "carregando" ? "Procurando a imagem" : "Sem imagem nova"
  const tomAgora = [agora.tom, temEstacoes ? dia24h.tom : "neutro", sat?.tom ?? "neutro"].reduce(pior)
  return (
    <>
      <Bloco titulo="Agora" cor={COR.agua} tom={tomAgora} ordem={0}>
        <Frase frase={agora.frase} apoio={agora.apoio} />
        {(temEstacoes || satelite != null) && (
          <div className="mt-4 space-y-1">
            {temEstacoes && (
              <LinhaDoAgora
                rotulo="Últimas 24 horas"
                texto={dia24h.texto}
                noMapa={fase === "dia"}
                // sem imagem do satélite as nuvens não entram: os círculos ficam com a cena até o fim
                duracaoMs={sat ? ETAPA_MS.dia : duracaoMs}
              />
            )}
            {satelite != null && (
              <LinhaDoAgora rotulo="Satélite" texto={textoSat} noMapa={fase === "nuvens"} duracaoMs={sat ? duracaoMs - ETAPA_MS.dia : null} />
            )}
          </div>
        )}
      </Bloco>
      {p && (
        <Bloco titulo="Previsão" cor={COR.agua} tom={vai.tom} ordem={1}>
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
function LinhaImovel({ numero, nome, resumo, larguraResumo, ativa, duracaoMs, frase, apoio, detalhe, fechado = null }: {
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
  /** o que a linha diz embaixo do nome enquanto nenhuma está aberta (a visão dos rios); some quando outra abre */
  fechado?: React.ReactNode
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
      <Recolhe aberto={!ativa && fechado != null}>
        <div className="pb-1 pl-[26px]">{fechado}</div>
      </Recolhe>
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
  const pontos = pontosDosRios(dados.rios ?? [], dados.estacoes, hoje, dados.formoso)
  // a ordem dos passos é a do mapa (e do número no mapa); quem tem medida de agora e não tem ponto vem no fim, sem passo
  const idsDosPassos = (cena.passos ?? []).slice(1).map((p) => p.imovel)
  const recentes = pontos.filter((p) => p.estado.recente)
  const daVez = [...idsDosPassos.flatMap((id) => recentes.filter((p) => p.id === id)), ...recentes.filter((p) => !idsDosPassos.includes(p.id))]
  // o ponto sem medida de agora não ocupa uma linha dizendo "Sem coleta": uma nota embaixo diz desde quando
  const parados = pontos.filter((p) => !p.estado.recente)
  // o Formoso tem a previsão do turvamento no balneário (a planilha de lá é a régua dela)
  const turvamento = previsaoDoTurvamento(dados.formoso, dados.previsao, dados.clima, hoje)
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
              detalhe={<PainelDoRio p={p} turvamento={p.formoso ? turvamento : null} />}
              // na visão, cada rio diz como está numa linha (e o balneário, quando fechou ou reabriu)
              fechado={
                passo === 0 ? (
                  <>
                    <p className="text-sm leading-snug">{p.estado.frase}</p>
                    {p.balneario && <p className="mt-0.5 text-xs text-muted-foreground">{p.balneario.frase}</p>}
                    {/* a previsão só aparece na visão quando há risco: "não deve turvar" fica para a vez do rio */}
                    {p.formoso && turvamento && turvamento.tom !== "ok" && (
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium">
                        <span aria-hidden className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: TOM_COR[turvamento.tom] }} />
                        {turvamento.frase}
                      </p>
                    )}
                  </>
                ) : null
              }
            />
          )
        })}
      </div>
      {parados.length > 0 && (
        <div className="mt-5 space-y-1">
          {parados.map((p) => {
            const quando = p.estado.apoio ?? p.estado.frase
            return (
              <p key={p.id} className="text-xs text-muted-foreground">
                {p.titulo}: {quando.charAt(0).toLowerCase() + quando.slice(1)}
              </p>
            )
          })}
        </div>
      )}
    </Bloco>
  )
}

// ── Margens ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * As margens de rio sem mata acima dos passeios (pedido: o secretário "entender do turvamento dos rios melhor que todos da
 * cidade": onde a terra chega ao rio). Primeiro o município: quanto falta e quantas fazendas; depois o mapa aproxima uma fazenda de
 * cada vez, com as margens sem mata em ocre ao lado do rio, e a linha dela abre aqui: para onde a terra desce, o passeio rio abaixo e
 * duas ou três notas em palavras (quanto da margem, encosta, estrada de terra cruzando o rio).
 */
function CenaMargens({ cena, dados, passo }: { cena: Cena; dados: DadosTela; passo: number }) {
  const m = dados.margens
  if (!m) return null
  const ordem = (cena.passos ?? []).slice(1).flatMap((p) => m.fazendas.filter((f) => f.cod === p.imovel))
  const resto = m.fazendasAcimaDePasseio - ordem.length
  const restoHa = m.semMataAcimaDePasseioHa - ordem.reduce((s, f) => s + f.semMataHa, 0)
  const parte = parteDasFazendas(m)
  return (
    <>
      <Bloco titulo="Margem de rio sem mata" cor={COR.mata} tom={cena.tom} ordem={0}>
        <NumeroDoMes valor={num(m.semMataAcimaDePasseioHa)} zero={false} legenda="hectares acima dos passeios" />
        <p className="mt-3 text-xs text-muted-foreground">
          Em {plural(m.fazendasAcimaDePasseio, "fazenda", "fazendas")}{parte ? `. ${parte}` : ""}
        </p>
        {m.travessiasAcimaDePasseio > 0 && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            Estrada de terra cruza rio em {plural(m.travessiasAcimaDePasseio, "lugar", "lugares")} acima dos passeios
          </p>
        )}
      </Bloco>
      <ListaDeImoveis
        titulo="Onde recompor a mata"
        cor={COR.mata}
        vazio={{ frase: "Nenhuma fazenda acima de passeio", apoio: "Segundo o Cadastro Ambiental Rural" }}
        rodape={resto > 0 ? [`Mais ${plural(resto, "fazenda", "fazendas")}, com ${hectaresDaMargem(restoHa)}`] : []}
        linhas={ordem.map((f, i) => {
          const { frase, apoio } = fraseDaMargem(f)
          return (
            <LinhaImovel
              key={f.cod}
              numero={i + 1}
              nome={nomeCurtoDaMargem(f)}
              resumo={<><span className="tabular-nums">{num(f.semMataHa)}</span> {f.semMataHa === 1 ? "hectare" : "hectares"}</>}
              larguraResumo="w-24"
              ativa={passo === i + 1}
              duracaoMs={(cena.passos?.[i + 1]?.segundos ?? 0) * 1000}
              frase={frase}
              apoio={apoio}
              detalhe={
                <ul className="mt-3 space-y-1.5">
                  {notasDaMargem(f).map((n) => (
                    <li key={n} className="flex items-center gap-2 text-sm leading-snug">
                      <span aria-hidden className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: COR.mata }} />
                      {n}
                    </li>
                  ))}
                </ul>
              }
            />
          )
        })}
      />
    </>
  )
}

// ── Ações ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** a cor de cada prioridade, a mesma do ponto no mapa: imediata em vermelho, acompanhar em âmbar */
const COR_PRIORIDADE: Record<AcaoTela["prioridade"], string> = { imediata: "var(--color-crit)", acompanhar: "var(--color-warn)" }

/**
 * a cena das ações para o secretário (pedido: "ações que foram realizadas e identificadas, sugerindo ao secretário próximos
 * passos"), fazenda por fazenda (acoesDaCena). Na visão, quantos lugares e em que fazendas, com quantos de cada prioridade; depois
 * um lugar de cada vez: a prioridade (em cor e em palavra), a fazenda, o que a equipe viu, por que importa e o próximo passo, que é
 * o que o secretário leva da tela. A foto fica no mapa, ao lado do ponto (FotoDaAcao, TelaTV)
 */
function CenaAcoes({ cena, dados, hoje, passo }: { cena: Cena; dados: DadosTela; hoje: Date; passo: number }) {
  const lista = acoesDaCena(dados.acoes)
  const daVez = passo >= 1 ? lista[passo - 1] ?? null : null
  const cor = daVez ? COR_PRIORIDADE[daVez.prioridade] : cena.tom === "crit" ? COR_PRIORIDADE.imediata : COR_PRIORIDADE.acompanhar
  // os traços do andamento: a cor de cada lugar, e um respiro maior quando a fazenda muda
  const doGrupo = (a: AcaoTela) => a.fazenda?.cod ?? `p${a.id}`
  const tracos = lista.map((a, i) => ({ cor: COR_PRIORIDADE[a.prioridade], novaFazenda: i > 0 && doGrupo(a) !== doGrupo(lista[i - 1]) }))
  // quantos lugares a fazenda da vez tem, e qual deles é este
  const daFazenda = daVez ? lista.filter((a) => doGrupo(a) === doGrupo(daVez)) : []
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
        <Andamento tracos={tracos} atual={passo - 1} duracaoMs={duracaoMs} />
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={daVez?.id ?? "visao"}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="mt-4"
          >
            {daVez ? (
              <AcaoDaVez acao={daVez} hoje={hoje} naFazenda={daFazenda.length > 1 ? { este: daFazenda.indexOf(daVez) + 1, de: daFazenda.length } : null} />
            ) : (
              <Frase frase={cena.frase} apoio={quandoFoi} />
            )}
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
                  <li key={f.nome} className="flex min-h-[28px] items-center gap-3">
                    <span className={`min-w-0 flex-1 truncate text-sm ${f.nome === SEM_IMOVEL ? "text-muted-foreground" : "font-medium"}`}>
                      {f.nome}
                      {f.foraDoMunicipio && <span className="font-normal text-muted-foreground"> · fora do município</span>}
                    </span>
                    {/* quantos de cada prioridade, com o ponto da cor do mapa; cada uma na sua coluna em todas as linhas (6.2 regra 8) */}
                    <ContaDaPrioridade n={f.imediatas} cor={COR_PRIORIDADE.imediata} />
                    <ContaDaPrioridade n={f.acompanhar} cor={COR_PRIORIDADE.acompanhar} />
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

/** quantos lugares de uma prioridade a fazenda tem, com o ponto da cor; nenhum, a coluna fica vazia */
function ContaDaPrioridade({ n, cor }: { n: number; cor: string }) {
  return (
    <span className="flex w-8 flex-none items-center justify-end gap-1.5 text-xs tabular-nums text-muted-foreground">
      {n > 0 && (
        <>
          <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: cor }} />
          {n}
        </>
      )}
    </span>
  )
}

/** a prioridade do lugar da vez, em cor e em palavra (a cena junta as duas) */
const NOME_PRIORIDADE: Record<AcaoTela["prioridade"], string> = { imediata: "Ação imediata", acompanhar: "Para acompanhar" }

/**
 * o lugar da vez: a prioridade, a fazenda grande (é o que se procura na sala), quando foi visto e onde, o que se viu e por que
 * importa. Na fazenda com mais de um lugar, qual deles é este ("1 de 3 nesta fazenda")
 */
function AcaoDaVez({ acao, hoje, naFazenda }: { acao: AcaoTela; hoje: Date; naFazenda: { este: number; de: number } | null }) {
  const fazenda = nomeDaFazenda(acao.fazenda)
  const quando = diaDaAcao(acao.observadoEm, hoje)
  // fora de imóvel do CAR, o nome do ponto diz onde é ("dreno da São Francisco e Gramado"), quando diz alguma coisa
  const titulo = fazenda ?? nomeDoPonto(acao.titulo) ?? "Fora de imóvel rural"
  const onde = [quando ? `Visto em ${quando}` : null, !fazenda && titulo !== "Fora de imóvel rural" ? "fora de imóvel do CAR" : null]
    .filter(Boolean).join(", ")
  return (
    <>
      <p className="mb-2 flex items-center gap-2 text-xs">
        <span aria-hidden className="h-2 w-2 flex-none rounded-full" style={{ background: COR_PRIORIDADE[acao.prioridade] }} />
        <span className="font-semibold">{NOME_PRIORIDADE[acao.prioridade]}</span>
        {naFazenda && <span className="text-muted-foreground">· {naFazenda.este} de {naFazenda.de} nesta fazenda</span>}
      </p>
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

/**
 * um traço por lugar da cena, na cor da prioridade dele: os que passaram cheios, o de agora enchendo no tempo dele, os que faltam
 * apagados. Entre uma fazenda e outra o respiro é maior: os lugares da mesma fazenda ficam juntos
 */
function Andamento({ tracos, atual, duracaoMs }: { tracos: { cor: string; novaFazenda: boolean }[]; atual: number; duracaoMs: number }) {
  const reduzir = useReducedMotion()
  return (
    <div aria-hidden className="mt-1 flex gap-1">
      {tracos.map(({ cor, novaFazenda }, i) => (
        <span key={i} className={`relative h-[3px] flex-1 overflow-hidden rounded-full bg-border ${novaFazenda ? "ml-2" : ""}`}>
          {i < atual && <span className="absolute inset-0" style={{ background: cor }} />}
          {i === atual && (
            <motion.span
              key={`${i}-${duracaoMs}`}
              data-enche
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


export function CorpoDaCena({ cena, dados, hoje, satelite = null, fase = "dia", passo = 0 }: { cena: Cena; dados: DadosTela; hoje: Date; satelite?: SateliteDaCena; fase?: FaseChuva; passo?: number }) {
  switch (cena.id) {
    case "abertura": return <CenaAbertura dados={dados} hoje={hoje} />
    case "tempo": return <CenaTempo dados={dados} hoje={hoje} satelite={satelite} fase={fase} duracaoMs={cena.segundos * 1000} />
    case "focos": return <CenaFocos cena={cena} dados={dados} hoje={hoje} passo={passo} />
    case "desmatamento": return <CenaDesmatamento cena={cena} dados={dados} hoje={hoje} passo={passo} />
    case "rios": return <CenaRios cena={cena} dados={dados} hoje={hoje} passo={passo} />
    case "margens": return <CenaMargens cena={cena} dados={dados} passo={passo} />
    case "acoes": return <CenaAcoes cena={cena} dados={dados} hoje={hoje} passo={passo} />
  }
}
