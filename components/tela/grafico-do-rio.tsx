"use client"

import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { format, parseISO } from "date-fns"
import { ptBR } from "date-fns/locale"
import { TOM_COR, type Tom } from "@/components/situacao/estado"
import type { PrevisaoTurvamento } from "@/lib/tela/turvamento"
import {
  DIAS_GRAFICO,
  chuvaPorDiaNaEstacao,
  diasDoGrafico,
  diasFechados,
  metros,
  normalDoFormoso,
  normalDoMiranda,
  serieDoFormoso,
  type FaixaNormal,
  type PontoDeRio,
  type ValorDoDia,
} from "@/lib/tela/rios"

// O mês do rio da vez (pedidos: "aquele gráfico feioso pequeno é a forma correta de mostrar?"; "é só um 1,70 em forma de texto?";
// "parece que estamos tentando mostrar um gráfico de maneira muito espremida"; "é difícil de ver o hoje"). O gráfico não cabe na
// barra da esquerda: vai para o mapa, num cartão grande ao lado do rio, como a foto das ações (o mapa reserva o espaço). Linhas
// empilhadas no mesmo eixo de dias: em cima o que o rio é (o nível, a transparência), com a faixa do normal do mês atrás; embaixo
// a chuva de cada dia. Lido de cima para baixo, conta a história: choveu, o rio subiu, a água turvou. Hoje é a última coluna,
// marcada, com o valor escrito ao lado do ponto; os dias de balneário fechado ficam em vermelho atrás de todas as linhas.

const DIA_MS = 86_400_000
/** a largura do cartão no desenho da tela (o mapa reserva esse espaço à esquerda do rio, ver TelaTV) */
export const LARGURA_GRAFICO = 580
const RESPIRO = 20
const INTERNO = LARGURA_GRAFICO - 2 * RESPIRO
/** a coluna da esquerda, onde a escala de cada linha é escrita com a unidade ("6 m", "40 mm") */
const EIXO_Y = 44
/** a calha da direita, onde o valor de hoje é escrito ao lado do ponto */
const CALHA = 64
const LARGURA_PLOT = INTERNO - EIXO_Y - CALHA

interface Ponto { t: number; v: number }
interface Faixa { t0: number; t1: number; de: number; ate: number }

interface LinhaDoGrafico {
  rotulo: string
  /** o que o rótulo diz a mais: "299 mm em 30 dias" */
  resumo?: string | null
  tipo: "linha" | "barras"
  pontos: Ponto[]
  /** a altura da linha no cartão */
  altura: number
  /** como o valor de hoje é escrito na calha */
  texto: (v: number) => string
  /** a escala da esquerda: quanto vale 1 da medida na unidade escrita (o nível da ANA vem em cm e é escrito em m) */
  fator: number
  unidade: "m" | "mm"
  /** o que separa dois trechos da linha: mais que isso sem medida corta a linha */
  buraco: number
  /** a faixa do normal (1 em 10 dias abaixo, 1 em 10 acima), de mês em mês */
  faixas?: Faixa[]
  /** o maior valor do período, marcado e escrito quando é notícia */
  pico?: { t: number; v: number; texto: string } | null
  /** para onde a linha caminha: da última medida (`desde`) às previstas, com a faixa do que costuma acontecer */
  previsao?: { desde: Ponto; pontos: { t: number; v: number; de: number; ate: number }[] } | null
  /** as colunas previstas (a chuva que a previsão diz até cada medida que vem) */
  previstas?: Ponto[]
}

interface GraficoDoRio {
  titulo: string
  linhas: LinhaDoGrafico[]
  inicio: number
  fim: number
  /** o começo de hoje: a coluna de hoje; depois dela, os dias da previsão (quando há) */
  hoje: number
  fechados: { t0: number; t1: number; como: string }[]
  fonte: string
  /** a hora da tela: a leitura de há pouco é "Agora" */
  agora: number
  /** onde fica o ponto de coleta, escrito ao lado da fonte: "20,7619° S, 56,0911° O" */
  coordenadas: string | null
}

const noMeioDoDia = (dia: string) => parseISO(`${dia}T12:00:00`).getTime()
const comecoDoDia = (dia: string) => parseISO(`${dia}T00:00:00`).getTime()
const diaCurto = (t: number) => format(new Date(t), "d 'de' MMM", { locale: ptBR }).replace(".", "")
/** a chuva em mm: menos de 1 mm com a casa decimal (0,4 mm não é "0 mm") */
const mm = (v: number) => `${v > 0 && v < 1 ? v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : Math.round(v).toLocaleString("pt-BR")} mm`
/** a régua do balneário anda de centímetro em centímetro: "1,39 m" */
const regua = (m: number) => `${m.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`

/** a faixa do normal ao longo dos dias, um trecho por mês (o normal de novembro não é o de dezembro) */
function faixasPorMes(dias: string[], normal: (dia: string) => FaixaNormal | null): Faixa[] {
  const out: Faixa[] = []
  for (const dia of dias) {
    const n = normal(dia)
    const t0 = comecoDoDia(dia)
    const ultimo = out[out.length - 1]
    if (n && ultimo && ultimo.de === n.p10 && ultimo.ate === n.p90 && ultimo.t1 === t0) ultimo.t1 = t0 + DIA_MS
    else if (n) out.push({ t0, t1: t0 + DIA_MS, de: n.p10, ate: n.p90 })
  }
  return out
}

/** o ponto de coleta em graus, como o GPS e o Google Maps aceitam: "20,7619° S, 56,0911° O" */
const coordenadas = (ponto: [number, number] | null) => {
  if (!ponto) return null
  const g = (v: number) => Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })
  return `${g(ponto[1])}° ${ponto[1] < 0 ? "S" : "N"}, ${g(ponto[0])}° ${ponto[0] < 0 ? "O" : "L"}`
}

const pontosDoDia = (s: ValorDoDia[]): Ponto[] => s.flatMap((d) => (d.valor == null ? [] : [{ t: noMeioDoDia(d.dia), v: d.valor }]))
const somaDoPeriodo = (s: ValorDoDia[]) => s.reduce((a, d) => a + (d.valor ?? 0), 0)
/** de quando é o gráfico: o mês inteiro, ou desde o primeiro dia que a estação mandou */
const periodo = (dias: string[]) => (dias.length >= DIAS_GRAFICO ? `nos últimos ${DIAS_GRAFICO} dias` : `desde ${diaCurto(comecoDoDia(dias[0]))}`)

/** o Rio Miranda pela ANA: o nível hora a hora com o normal do mês, e a chuva de cada dia na estação */
function graficoDoMiranda(p: PontoDeRio, hoje: Date): GraficoDoRio | null {
  const t = p.telemetria
  if (!t || t.leituras.length < 2) return null
  // a estação começou a gravar há menos de um mês: o gráfico começa no primeiro dia com leitura, sem um vazio à esquerda
  const primeiro = format(new Date(t.leituras[0].quando), "yyyy-MM-dd")
  const dias = diasDoGrafico(hoje).filter((d) => d >= primeiro)
  if (dias.length === 0) return null
  const inicio = comecoDoDia(dias[0])
  const nivel = t.leituras.filter((l) => new Date(l.quando).getTime() >= inicio).map((l) => ({ t: new Date(l.quando).getTime(), v: l.cm }))
  if (nivel.length < 2) return null
  const ultima = nivel[nivel.length - 1]
  const maior = nivel.reduce((m, x) => (x.v > m.v ? x : m), nivel[0])
  const chuva = chuvaPorDiaNaEstacao(t, hoje).filter((d) => d.dia >= dias[0])
  const temChuva = chuva.some((d) => d.valor != null)
  const linhas: LinhaDoGrafico[] = [
    {
      rotulo: "Nível do rio, em metros",
      tipo: "linha",
      pontos: nivel,
      altura: temChuva ? 200 : 260,
      texto: (v) => metros(v),
      fator: 0.01,
      unidade: "m",
      // a estação falha umas horas de vez em quando: só meio dia sem leitura corta a linha
      buraco: 12 * 3_600_000,
      faixas: faixasPorMes(dias, normalDoMiranda),
      // o pico só é notícia quando ficou bem acima de agora (meio metro)
      pico: maior.v - ultima.v >= 50 ? { ...maior, texto: `Pico de ${metros(maior.v)}, ${diaCurto(maior.t)}` } : null,
    },
  ]
  if (temChuva) {
    linhas.push({ rotulo: "Chuva na estação, em milímetros: uma coluna por dia", resumo: `${mm(somaDoPeriodo(chuva))} no período`, tipo: "barras", pontos: pontosDoDia(chuva), altura: 90, texto: mm, fator: 1, unidade: "mm", buraco: DIA_MS })
  }
  return { titulo: `${p.titulo} ${periodo(dias)}`, linhas, inicio, fim: comecoDoDia(dias[dias.length - 1]) + DIA_MS, hoje: comecoDoDia(dias[dias.length - 1]), fechados: [], fonte: `Medido pela ANA na ${p.onde}, de 15 em 15 minutos`, agora: hoje.getTime(), coordenadas: coordenadas(p.ponto) }
}

/**
 * o Rio Formoso pela planilha do balneário: a transparência e a régua com o normal do mês, e a chuva do pluviômetro. Com a
 * previsão do turvamento, a transparência continua tracejada pelas próximas medidas, com a faixa do que costuma acontecer, e a
 * chuva prevista entra em colunas claras (pedido: "não conseguimos mostrar isso no gráfico através de uma linha, previsão?")
 */
function graficoDoFormoso(p: PontoDeRio, hoje: Date, turvamento: PrevisaoTurvamento | null): GraficoDoRio | null {
  const f = p.formoso
  if (!f) return null
  const dias = diasDoGrafico(hoje)
  const transparencia = serieDoFormoso(f, hoje, "transparencia")
  const nivel = serieDoFormoso(f, hoje, "nivel")
  const chuva = serieDoFormoso(f, hoje, "chuva")
  const normal = (campo: "transparencia" | "nivel") => (dia: string) => normalDoFormoso(f, parseISO(`${dia}T12:00:00`))[campo]
  const caminho = turvamento?.caminho ?? null
  const todas: LinhaDoGrafico[] = [
    {
      rotulo: "Transparência, em metros: até onde se vê o fundo",
      tipo: "linha",
      pontos: pontosDoDia(transparencia),
      altura: 150,
      texto: (v) => metros(v * 100),
      fator: 1,
      unidade: "m",
      buraco: 2.5 * DIA_MS,
      faixas: faixasPorMes(dias, normal("transparencia")),
      previsao: caminho
        ? {
            desde: { t: noMeioDoDia(caminho.desde.dia), v: caminho.desde.transparencia },
            pontos: caminho.pontos.map((x) => ({ t: noMeioDoDia(x.dia), v: x.transparencia, de: x.de, ate: x.ate })),
          }
        : null,
    },
    { rotulo: "Régua do rio, em metros", tipo: "linha", pontos: pontosDoDia(nivel), altura: 84, texto: regua, fator: 1, unidade: "m", buraco: 2.5 * DIA_MS, faixas: faixasPorMes(dias, normal("nivel")) },
    { rotulo: "Chuva, em milímetros: uma coluna por dia", resumo: `${mm(somaDoPeriodo(chuva))} no período`, tipo: "barras", pontos: pontosDoDia(chuva), altura: 80, texto: mm, fator: 1, unidade: "mm", buraco: DIA_MS,
      previstas: caminho ? (turvamento?.dias ?? []).map((d) => ({ t: noMeioDoDia(d.dia), v: d.chuvaAteLa })) : [] },
  ]
  const linhas = todas.filter((l) => l.pontos.length > 0)
  if (linhas.length === 0) return null
  const ultimoPrevisto = caminho?.pontos[caminho.pontos.length - 1]?.dia
  const fimDoHistorico = comecoDoDia(dias[dias.length - 1]) + DIA_MS
  return {
    titulo: caminho ? `${p.titulo} no último mês e a previsão` : `${p.titulo} ${periodo(dias)}`,
    linhas,
    inicio: comecoDoDia(dias[0]),
    fim: ultimoPrevisto ? Math.max(fimDoHistorico, comecoDoDia(ultimoPrevisto) + DIA_MS) : fimDoHistorico,
    hoje: comecoDoDia(dias[dias.length - 1]),
    fechados: diasFechados(f, hoje).map((x) => ({ t0: comecoDoDia(x.de), t1: comecoDoDia(x.ate) + DIA_MS, como: x.como })),
    fonte: "Anotado todo dia pela equipe do Balneário Municipal",
    agora: hoje.getTime(),
    coordenadas: coordenadas(p.ponto),
  }
}

/** o gráfico do ponto, quando ele tem série (o Miranda pela ANA, o Formoso pela planilha); null para a coleta solta */
export function graficoDoRio(p: PontoDeRio | null, hoje: Date, turvamento: PrevisaoTurvamento | null = null): GraficoDoRio | null {
  if (!p) return null
  return p.telemetria ? graficoDoMiranda(p, hoje) : p.formoso ? graficoDoFormoso(p, hoje, turvamento) : null
}

/**
 * o que fica na barra da esquerda, embaixo da frase: uma linha por notícia, com o ponto da cor (pedido: "tá poluído, tem que bater
 * o olho e já saber ler"). O balneário, quando fechou ou reabriu há pouco, e no Formoso a previsão do turvamento
 * (lib/tela/turvamento.ts). A previsão só ganha a linha do porquê quando há risco: "não deve turvar" se lê sozinho
 */
export function PainelDoRio({ p, turvamento = null }: { p: PontoDeRio; turvamento?: PrevisaoTurvamento | null }) {
  if (!p.balneario && !turvamento) return null
  return (
    <div className="space-y-1.5 pt-3">
      {p.balneario && <Noticia tom={p.balneario.tom} frase={p.balneario.frase} />}
      {turvamento && <Noticia tom={turvamento.tom} frase={turvamento.frase} apoio={turvamento.tom === "ok" ? null : turvamento.apoio} />}
    </div>
  )
}

function Noticia({ tom, frase, apoio = null }: { tom: Tom; frase: string; apoio?: string | null }) {
  return (
    <div>
      <p className="flex items-center gap-2 text-sm font-medium leading-snug">
        <span aria-hidden className="h-2 w-2 flex-none rounded-full" style={{ background: TOM_COR[tom] }} />
        {frase}
      </p>
      {apoio && <p className="mt-0.5 pl-4 text-xs leading-snug text-muted-foreground">{apoio}</p>}
    </div>
  )
}

/**
 * o cartão do mês do rio da vez, no mapa à esquerda do ponto (o mapa reserva o espaço, ver `folga` na TelaTV). Entra crescendo e
 * sai encolhendo, em crossfade com o do próximo rio (8.1)
 */
export function GraficoNoMapa({ p, hoje, turvamento = null, esquerda, cima, baixo }: {
  p: PontoDeRio | null; hoje: Date; turvamento?: PrevisaoTurvamento | null; esquerda: number; cima: number; baixo: number
}) {
  const reduzir = useReducedMotion()
  const g = graficoDoRio(p, hoje, turvamento)
  const comPrevisao = g?.linhas.some((l) => l.previsao) ?? false
  return (
    <div className="absolute flex items-center" style={{ left: esquerda, top: cima, bottom: baixo, width: LARGURA_GRAFICO }}>
      <AnimatePresence mode="wait">
        {p && g && (
          <motion.figure
            key={p.id}
            initial={{ opacity: 0, scale: reduzir ? 1 : 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: reduzir ? 1 : 0.96 }}
            transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
            className="origin-left rounded-xl bg-card shadow-control"
            style={{ width: LARGURA_GRAFICO, padding: RESPIRO }}
          >
            <figcaption className="text-[15px] font-semibold leading-tight">{g.titulo}</figcaption>
            <div className="mt-4 space-y-5">
              {g.linhas.map((l, i) => (
                <LinhaDoRio key={l.rotulo} l={l} g={g} ordem={i} />
              ))}
            </div>
            <Eixo g={g} />
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs leading-none text-muted-foreground">
              {g.linhas.some((l) => l.faixas?.length) && (
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="h-3 w-4 rounded-[2px]" style={{ background: FUNDO_NORMAL }} />
                  O normal do mês
                </span>
              )}
              {comPrevisao && (
                <span className="flex items-center gap-1.5">
                  <svg aria-hidden width={16} height={12}>
                    <rect x={0} y={2} width={16} height={8} rx={2} style={{ fill: FAIXA_PREVISTA }} />
                    <line x1={1} x2={15} y1={6} y2={6} strokeDasharray="4 3" style={{ stroke: AGUA, strokeWidth: 2 }} />
                  </svg>
                  Previsão e o que costuma acontecer
                </span>
              )}
              {g.fechados.length > 0 && (
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="h-3 w-4 rounded-[2px]" style={{ background: FUNDO_FECHADO }} />
                  {/* a palavra que a equipe anotou: "interditado", "fechado" */}
                  Balneário {g.fechados.every((f) => f.como === "interditado") ? "interditado" : "fechado"}
                </span>
              )}
            </div>
            <p className="mt-3 text-[11px] leading-none text-muted-foreground">
              {g.fonte}
              {g.coordenadas && <> · ponto de coleta em {g.coordenadas}</>}
            </p>
          </motion.figure>
        )}
      </AnimatePresence>
    </div>
  )
}

const FUNDO_NORMAL = "color-mix(in srgb, var(--color-muted-foreground) 16%, transparent)"
const FUNDO_FECHADO = "color-mix(in srgb, var(--color-crit) 15%, transparent)"
const FUNDO_HOJE = "color-mix(in srgb, var(--color-primary) 10%, transparent)"
const AGUA = "var(--color-water)"
/** os dias que ainda vêm, num cinza bem leve: ali o gráfico é previsão */
const FUNDO_FUTURO = "color-mix(in srgb, var(--color-muted-foreground) 7%, transparent)"
/** a faixa da previsão e as colunas da chuva prevista: a água, clara */
const FAIXA_PREVISTA = "color-mix(in srgb, var(--color-water) 22%, transparent)"
const CHUVA_PREVISTA = "color-mix(in srgb, var(--color-water) 40%, transparent)"

/** a largura dos dias da previsão, à direita de hoje: com a mesma escala do mês, dois dias seriam um risco de 27 px */
const ZONA_PREVISAO = 84

/**
 * a posição de um instante na largura do desenho. Com previsão, o mês vai até o fim de hoje e os dias que vêm ganham a zona da
 * direita, separada e escrita "Previsão" no eixo
 */
const xDe = (g: GraficoDoRio) => {
  const fimDeHoje = g.hoje + DIA_MS
  if (g.fim <= fimDeHoje) return (t: number) => ((t - g.inicio) / (g.fim - g.inicio)) * LARGURA_PLOT
  const meio = LARGURA_PLOT - ZONA_PREVISAO
  return (t: number) => (t <= fimDeHoje ? ((t - g.inicio) / (fimDeHoje - g.inicio)) * meio : meio + ((t - fimDeHoje) / (g.fim - fimDeHoje)) * ZONA_PREVISAO)
}

/** a escala da esquerda: o menor passo redondo que dá no máximo 4 marcas entre `de` e `ate` (na unidade escrita) */
function marcasDaEscala(de: number, ate: number): { valores: number[]; casas: number } {
  const passos = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]
  for (const p of passos) {
    const i0 = Math.ceil(de / p - 1e-9)
    const n = Math.floor(ate / p + 1e-9) - i0 + 1
    if (n <= 4) {
      const casas = p >= 1 ? 0 : Number.isInteger(Math.round(p * 1000) / 100) ? 1 : 2
      return { valores: Array.from({ length: Math.max(0, n) }, (_, i) => Number(((i0 + i) * p).toFixed(6))), casas }
    }
  }
  return { valores: [], casas: 0 }
}

/** as semanas para trás a partir de hoje: as datas do eixo e as linhas finas atrás do desenho */
function semanas(g: GraficoDoRio): number[] {
  const out: number[] = []
  for (let t = g.hoje + DIA_MS / 2; t > g.inicio; t -= 7 * DIA_MS) out.push(t)
  return out
}

/** o eixo dos dias, embaixo da última linha: uma data por semana e "Hoje" na última coluna, em destaque */
function Eixo({ g }: { g: GraficoDoRio }) {
  const x = xDe(g)
  const marcas = semanas(g)
  return (
    <svg width={INTERNO} height={20} className="mt-1.5 block overflow-visible" aria-hidden>
      <g transform={`translate(${EIXO_Y},0)`}>
      {marcas.map((t, i) => (
        <text
          key={t}
          x={x(t)}
          y={14}
          textAnchor={i === 0 ? "middle" : x(t) < 24 ? "start" : "middle"}
          style={{ fontSize: i === 0 ? 12 : 11, fontWeight: i === 0 ? 600 : 400, fill: i === 0 ? "var(--color-primary)" : "var(--color-muted-foreground)" }}
        >
          {i === 0 ? "Hoje" : diaCurto(t)}
        </text>
      ))}
      {g.fim > g.hoje + DIA_MS && (
        <text x={(x(g.hoje + DIA_MS) + LARGURA_PLOT) / 2} y={14} textAnchor="middle" style={{ fontSize: 11, fontWeight: 500, fill: "var(--color-muted-foreground)" }}>
          Previsão
        </text>
      )}
      </g>
    </svg>
  )
}

/** uma linha do gráfico: o rótulo em cima, o desenho embaixo, o valor de hoje na calha. A linha se desenha; as barras crescem (8.1) */
function LinhaDoRio({ l, g, ordem }: { l: LinhaDoGrafico; g: GraficoDoRio; ordem: number }) {
  const reduzir = useReducedMotion()
  const x = xDe(g)
  const A = l.altura
  const valores = [
    ...l.pontos.map((p) => p.v),
    ...(l.faixas ?? []).flatMap((f) => [f.de, f.ate]),
    ...(l.previsao?.pontos ?? []).flatMap((p) => [p.de, p.ate]),
    ...(l.previstas ?? []).map((p) => p.v),
  ]
  const max = Math.max(...valores, l.tipo === "barras" ? 1 : -Infinity)
  const min = l.tipo === "barras" ? 0 : Math.min(...valores)
  const faixa = max - min || 1
  // em cima sobra lugar para o rótulo do pico; embaixo, um respiro para a linha não encostar no chão
  // nas barras, a maior leva o valor escrito em cima: sobra lugar para ele
  const teto = l.tipo === "barras" ? max * 1.22 : max + faixa * (l.pico ? 0.22 : 0.08)
  const chao = l.tipo === "barras" ? 0 : min - faixa * 0.08
  const y = (v: number) => A - ((v - chao) / (teto - chao)) * A
  const atraso = reduzir ? 0 : 0.2 + ordem * 0.15

  // trechos contínuos da linha: um buraco maior que `l.buraco` corta
  const trechos: Ponto[][] = []
  l.pontos.forEach((p, i) => {
    if (i === 0 || p.t - l.pontos[i - 1].t > l.buraco) trechos.push([])
    trechos[trechos.length - 1].push(p)
  })
  const caminho = (tr: Ponto[]) => tr.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("")
  const ultimo = l.pontos[l.pontos.length - 1]
  const hojeComeca = g.hoje
  const amanhaComeca = g.hoje + DIA_MS
  // o último valor e de quando ele é: a leitura de até 3 horas é "Agora"; senão "Hoje" ou "Ontem" (a coleta de ontem não é
  // escrita como se fosse de hoje); mais velho que ontem, a calha fica vazia
  const quando = !ultimo ? null
    : l.tipo === "linha" && g.agora - ultimo.t <= 3 * 3_600_000 ? "Agora"
      : ultimo.t >= hojeComeca ? "Hoje"
        : ultimo.t >= hojeComeca - DIA_MS ? "Ontem" : null
  const ultimoValor = quando ? ultimo : null
  const larguraBarra = Math.max(3, (x(g.hoje + DIA_MS) - x(g.hoje)) * 0.66)
  // o valor de hoje e, em cima dele, a palavra "Hoje"
  const yTexto = (v: number) => Math.min(A - 2, Math.max(26, y(v) + 5))
  const escala = marcasDaEscala(chao * l.fator, teto * l.fator)
  const daEscala = (v: number) => `${v.toLocaleString("pt-BR", { minimumFractionDigits: escala.casas, maximumFractionDigits: escala.casas })} ${l.unidade}`
  // a coluna mais alta da chuva, com o valor escrito em cima (o resto se lê pela escala)
  const maiorBarra = l.tipo === "barras" ? l.pontos.reduce<Ponto | null>((m, p) => (p.v > 0 && (!m || p.v > m.v) ? p : m), null) : null

  return (
    <div>
      <p className="text-[13px] leading-none">
        <span className="font-medium text-foreground">{l.rotulo}</span>
        {l.resumo && <span className="text-muted-foreground"> · {l.resumo}</span>}
      </p>
      <svg width={INTERNO} height={A} className="mt-2.5 block overflow-visible" aria-hidden>
        {/* a escala, com a unidade, na coluna da esquerda */}
        {escala.valores.map((v) => (
          <text key={`e${v}`} x={EIXO_Y - 8} y={y(v / l.fator) + 4} textAnchor="end" style={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}>
            {daEscala(v)}
          </text>
        ))}
        <g transform={`translate(${EIXO_Y},0)`}>
        {/* hoje: a última coluna, num azul bem leve, em todas as linhas */}
        <rect x={x(hojeComeca)} y={0} width={x(amanhaComeca) - x(hojeComeca)} height={A} style={{ fill: FUNDO_HOJE }} />
        {/* os dias da previsão, depois de hoje */}
        {g.fim > amanhaComeca && <rect x={x(amanhaComeca)} y={0} width={LARGURA_PLOT - x(amanhaComeca)} height={A} style={{ fill: FUNDO_FUTURO }} />}
        {g.fechados.map((f, i) => (
          <rect key={`f${i}`} x={x(f.t0)} y={0} width={Math.max(1, x(f.t1) - x(f.t0))} height={A} style={{ fill: FUNDO_FECHADO }} />
        ))}
        {semanas(g).slice(1).map((t) => (
          <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={A} style={{ stroke: "var(--color-border)", strokeWidth: 1 }} />
        ))}
        {escala.valores.map((v) => (
          <line key={`g${v}`} x1={0} x2={LARGURA_PLOT} y1={y(v / l.fator)} y2={y(v / l.fator)} strokeDasharray="2 4" style={{ stroke: "var(--color-border)", strokeWidth: 1 }} />
        ))}
        {(l.faixas ?? []).map((f, i) => (
          <rect key={`n${i}`} x={x(f.t0)} y={y(f.ate)} width={Math.max(1, x(f.t1) - x(f.t0))} height={Math.max(1, y(f.de) - y(f.ate))} style={{ fill: FUNDO_NORMAL }} />
        ))}
        <line x1={0} x2={LARGURA_PLOT} y1={A - 0.5} y2={A - 0.5} style={{ stroke: "var(--color-border)", strokeWidth: 1 }} />
        {l.tipo === "barras"
          ? l.pontos.map((p, i) =>
              p.v > 0 ? (
                <motion.rect
                  key={p.t}
                  x={x(p.t) - larguraBarra / 2}
                  y={y(p.v)}
                  width={larguraBarra}
                  height={Math.max(1, A - y(p.v))}
                  rx={1.5}
                  style={{ fill: AGUA, transformBox: "fill-box", transformOrigin: "bottom" }}
                  initial={{ scaleY: reduzir ? 1 : 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.5, delay: atraso + i * 0.012, ease: [0.2, 0.8, 0.2, 1] }}
                />
              ) : null,
            )
          : trechos.map((tr, i) => (
              <motion.path
                key={i}
                d={caminho(tr)}
                fill="none"
                style={{ stroke: AGUA, strokeWidth: 2.5, strokeLinejoin: "round", strokeLinecap: "round" }}
                initial={{ pathLength: reduzir ? 1 : 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 1, delay: atraso, ease: [0.2, 0.8, 0.2, 1] }}
              />
            ))}
        {/* o buraco na medida (a estação parou de mandar) é dito, não escondido: um tracejado cinza com "sem leitura" */}
        {l.tipo === "linha" &&
          trechos.slice(1).map((tr, i) => {
            const de = trechos[i][trechos[i].length - 1]
            const ate = tr[0]
            const largura = x(ate.t) - x(de.t)
            return (
              <motion.g key={`b${i}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, delay: atraso + 0.8 }}>
                <line x1={x(de.t)} y1={y(de.v)} x2={x(ate.t)} y2={y(ate.v)} strokeDasharray="3 4" style={{ stroke: "var(--color-muted-foreground)", strokeWidth: 1.5 }} />
                {largura > 70 && (
                  <text x={(x(de.t) + x(ate.t)) / 2} y={(y(de.v) + y(ate.v)) / 2 + 16} textAnchor="middle" style={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}>
                    sem leitura
                  </text>
                )}
              </motion.g>
            )
          })}
        {l.tipo === "linha" && l.pico && (
          <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, delay: atraso + 0.7 }}>
            <circle cx={x(l.pico.t)} cy={y(l.pico.v)} r={4} style={{ fill: "var(--color-card)", stroke: AGUA, strokeWidth: 2 }} />
            <text
              x={x(l.pico.t)}
              y={y(l.pico.v) - 10}
              textAnchor={x(l.pico.t) > LARGURA_PLOT * 0.8 ? "end" : x(l.pico.t) < LARGURA_PLOT * 0.2 ? "start" : "middle"}
              style={{ fontSize: 12, fontWeight: 500, fill: "var(--color-muted-foreground)" }}
            >
              {l.pico.texto}
            </text>
          </motion.g>
        )}
        {/* a previsão: a faixa do que costuma acontecer, a linha tracejada saindo da última medida e um anel em cada medida que vem */}
        {l.previsao && l.previsao.pontos.length > 0 && (
          <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5, delay: atraso + 1 }}>
            <path
              d={[
                `M${x(l.previsao.desde.t).toFixed(1)},${y(l.previsao.desde.v).toFixed(1)}`,
                ...l.previsao.pontos.map((p) => `L${x(p.t).toFixed(1)},${y(p.ate).toFixed(1)}`),
                ...[...l.previsao.pontos].reverse().map((p) => `L${x(p.t).toFixed(1)},${y(p.de).toFixed(1)}`),
                "Z",
              ].join("")}
              style={{ fill: FAIXA_PREVISTA }}
            />
            <path
              d={[l.previsao.desde, ...l.previsao.pontos].map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("")}
              fill="none"
              strokeDasharray="5 4"
              style={{ stroke: AGUA, strokeWidth: 2.5, strokeLinecap: "round" }}
            />
            {l.previsao.pontos.map((p) => (
              <circle key={p.t} cx={x(p.t)} cy={y(p.v)} r={3.5} style={{ fill: "var(--color-card)", stroke: AGUA, strokeWidth: 2 }} />
            ))}
          </motion.g>
        )}
        {(l.previstas ?? []).map((p, i) =>
          p.v > 0 ? (
            <motion.rect
              key={`p${p.t}`}
              x={x(p.t) - larguraBarra / 2}
              y={y(p.v)}
              width={larguraBarra}
              height={Math.max(1, A - y(p.v))}
              rx={1.5}
              style={{ fill: CHUVA_PREVISTA, transformBox: "fill-box", transformOrigin: "bottom" }}
              initial={{ scaleY: reduzir ? 1 : 0 }}
              animate={{ scaleY: 1 }}
              transition={{ duration: 0.5, delay: atraso + 1 + i * 0.05, ease: [0.2, 0.8, 0.2, 1] }}
            />
          ) : null,
        )}
        {maiorBarra && maiorBarra !== ultimoValor && (
          <motion.text
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3, delay: atraso + 0.6 }}
            x={x(maiorBarra.t)}
            y={y(maiorBarra.v) - 5}
            textAnchor={x(maiorBarra.t) < 16 ? "start" : "middle"}
            style={{ fontSize: 11, fontWeight: 500, fill: "var(--color-muted-foreground)" }}
          >
            {l.texto(maiorBarra.v)}
          </motion.text>
        )}
        {/* hoje: o ponto no fim da linha (ou a barra de hoje) e o valor escrito na calha, ao lado dele, com "Hoje" em cima */}
        {ultimoValor && (
          <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, delay: atraso + 0.9 }}>
            {l.tipo === "linha" && <circle cx={x(ultimoValor.t)} cy={y(ultimoValor.v)} r={5} style={{ fill: AGUA, stroke: "var(--color-card)", strokeWidth: 2 }} />}
            <text x={LARGURA_PLOT + 10} y={yTexto(ultimoValor.v) - 17} style={{ fontSize: 11, fontWeight: 600, fill: "var(--color-primary)" }}>
              {quando}
            </text>
            <text x={LARGURA_PLOT + 10} y={yTexto(ultimoValor.v)} style={{ fontSize: 15, fontWeight: 600, fill: "var(--color-foreground)" }}>
              {l.texto(ultimoValor.v)}
            </text>
          </motion.g>
        )}
        </g>
      </svg>
    </div>
  )
}
