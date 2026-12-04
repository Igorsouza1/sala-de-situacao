"use client"

import { motion, useReducedMotion } from "framer-motion"
import { format, parseISO } from "date-fns"
import { ptBR } from "date-fns/locale"
import { TOM_COR } from "@/components/situacao/estado"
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

// O rio da vez no painel (pedido: "aquele gráfico feioso pequeno é a forma correta de mostrar as informações?"; "é só um 1,70 em
// forma de texto?"). Um mês, em linhas empilhadas no mesmo eixo de dias: em cima o que o rio é (o nível, a transparência), cada um
// com a faixa do normal do mês atrás; embaixo a chuva de cada dia. Lido de cima para baixo, conta a história: choveu, o rio subiu,
// a água turvou. Os dias de balneário fechado ficam marcados atrás de todas as linhas.

const DIA_MS = 86_400_000
/** a largura do desenho (o SVG estica na largura do painel) e a altura da linha principal e das outras */
const L = 300
const ALTURA_PRINCIPAL = 72
const ALTURA = 40

interface Ponto { t: number; v: number }
interface Faixa { t0: number; t1: number; de: number; ate: number }

interface LinhaDoGrafico {
  rotulo: string
  /** o valor de agora, à direita do rótulo: "5,4 m", "172 mm em 30 dias" */
  valor: string | null
  tipo: "linha" | "barras"
  pontos: Ponto[]
  /** o que separa dois trechos da linha: mais que isso sem medida corta a linha */
  buraco: number
  /** a linha principal do rio (o nível do Miranda, a transparência do Formoso): mais alta, para a subida e a descida se verem */
  principal?: boolean
  /** a faixa do normal (1 em 10 dias abaixo, 1 em 10 acima), de mês em mês */
  faixas?: Faixa[]
  /** o maior valor do período, marcado e escrito quando é notícia */
  pico?: { t: number; v: number; texto: string } | null
}

const noMeioDoDia = (dia: string) => parseISO(`${dia}T12:00:00`).getTime()
const diaCurto = (t: number) => format(new Date(t), "d 'de' MMM", { locale: ptBR }).replace(".", "")
const mm = (v: number) => `${Math.round(v).toLocaleString("pt-BR")} mm`
/** a régua do balneário anda de centímetro em centímetro: "1,39 m" */
const regua = (m: number) => `${m.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`

/** a faixa do normal ao longo dos dias, um trecho por mês (o normal de novembro não é o de dezembro) */
function faixasPorMes(dias: string[], normal: (dia: string) => FaixaNormal | null): Faixa[] {
  const out: Faixa[] = []
  for (const dia of dias) {
    const n = normal(dia)
    const t0 = parseISO(`${dia}T00:00:00`).getTime()
    const ultimo = out[out.length - 1]
    if (n && ultimo && ultimo.de === n.p10 && ultimo.ate === n.p90 && ultimo.t1 === t0) ultimo.t1 = t0 + DIA_MS
    else if (n) out.push({ t0, t1: t0 + DIA_MS, de: n.p10, ate: n.p90 })
  }
  return out
}

const pontosDoDia = (s: ValorDoDia[]): Ponto[] => s.flatMap((d) => (d.valor == null ? [] : [{ t: noMeioDoDia(d.dia), v: d.valor }]))
const somaDoPeriodo = (s: ValorDoDia[]) => s.reduce((a, d) => a + (d.valor ?? 0), 0)
/** de quando é a soma da chuva: o mês inteiro, ou desde o primeiro dia que a estação mandou */
const desde = (inicio: number, dias: number) => (dias >= DIAS_GRAFICO ? `em ${DIAS_GRAFICO} dias` : `desde ${diaCurto(inicio)}`)

/** o Rio Miranda pela ANA: o nível hora a hora com o normal do mês, e a chuva de cada dia na estação */
function linhasDoMiranda(p: PontoDeRio, hoje: Date): { linhas: LinhaDoGrafico[]; inicio: number } | null {
  const t = p.telemetria
  if (!t || t.leituras.length < 2) return null
  const dias = diasDoGrafico(hoje)
  // a estação começou a gravar há menos de um mês: o gráfico começa no primeiro dia com leitura, sem um vazio à esquerda
  const primeiro = format(new Date(t.leituras[0].quando), "yyyy-MM-dd")
  const doPeriodo = dias.filter((d) => d >= primeiro)
  const inicio = parseISO(`${doPeriodo[0] ?? dias[0]}T00:00:00`).getTime()
  const nivel = t.leituras.filter((l) => new Date(l.quando).getTime() >= inicio).map((l) => ({ t: new Date(l.quando).getTime(), v: l.cm }))
  if (nivel.length < 2) return null
  const ultima = nivel[nivel.length - 1]
  const maior = nivel.reduce((m, x) => (x.v > m.v ? x : m), nivel[0])
  const chuva = chuvaPorDiaNaEstacao(t, hoje).filter((d) => d.dia >= (doPeriodo[0] ?? dias[0]))
  const linhas: LinhaDoGrafico[] = [
    {
      rotulo: "Nível do rio",
      valor: metros(ultima.v),
      tipo: "linha",
      pontos: nivel,
      principal: true,
      // a estação falha umas horas de vez em quando: só meio dia sem leitura corta a linha
      buraco: 12 * 3_600_000,
      faixas: faixasPorMes(doPeriodo, normalDoMiranda),
      // o pico só é notícia quando ficou bem acima de agora (meio metro); o dia dele está na frase de cima
      pico: maior.v - ultima.v >= 50 ? { ...maior, texto: `Pico de ${metros(maior.v)}` } : null,
    },
  ]
  if (chuva.some((d) => d.valor != null)) {
    linhas.push({ rotulo: "Chuva na estação", valor: `${mm(somaDoPeriodo(chuva))} ${desde(inicio, doPeriodo.length)}`, tipo: "barras", pontos: pontosDoDia(chuva), buraco: DIA_MS })
  }
  return { linhas, inicio }
}

/** o Rio Formoso pela planilha do balneário: a transparência e a régua com o normal do mês, e a chuva do pluviômetro */
function linhasDoFormoso(p: PontoDeRio, hoje: Date): { linhas: LinhaDoGrafico[]; inicio: number } | null {
  const f = p.formoso
  if (!f) return null
  const dias = diasDoGrafico(hoje)
  const inicio = parseISO(`${dias[0]}T00:00:00`).getTime()
  const transparencia = serieDoFormoso(f, hoje, "transparencia")
  const nivel = serieDoFormoso(f, hoje, "nivel")
  const chuva = serieDoFormoso(f, hoje, "chuva")
  const ultimo = (s: ValorDoDia[]) => [...s].reverse().find((d) => d.valor != null)?.valor ?? null
  const normal = (campo: "transparencia" | "nivel") => (dia: string) => normalDoFormoso(f, parseISO(`${dia}T12:00:00`))[campo]
  const t = ultimo(transparencia)
  const n = ultimo(nivel)
  const todas: LinhaDoGrafico[] = [
    {
      rotulo: "Transparência: até onde se vê o fundo",
      valor: t == null ? null : metros(t * 100),
      tipo: "linha",
      pontos: pontosDoDia(transparencia),
      principal: true,
      buraco: 2.5 * DIA_MS,
      faixas: faixasPorMes(dias, normal("transparencia")),
    },
    { rotulo: "Régua do rio", valor: n == null ? null : regua(n), tipo: "linha", pontos: pontosDoDia(nivel), buraco: 2.5 * DIA_MS, faixas: faixasPorMes(dias, normal("nivel")) },
    { rotulo: "Chuva no balneário", valor: `${mm(somaDoPeriodo(chuva))} ${desde(inicio, dias.length)}`, tipo: "barras", pontos: pontosDoDia(chuva), buraco: DIA_MS },
  ]
  const linhas = todas.filter((l) => l.pontos.length > 0)
  return linhas.length ? { linhas, inicio } : null
}

/**
 * O detalhe do rio aberto no painel: o balneário (quando fechado ou reaberto há pouco), o gráfico do mês e de onde vem a medida.
 */
export function PainelDoRio({ p, hoje }: { p: PontoDeRio; hoje: Date }) {
  const g = p.telemetria ? linhasDoMiranda(p, hoje) : p.formoso ? linhasDoFormoso(p, hoje) : null
  const fim = parseISO(`${format(hoje, "yyyy-MM-dd")}T23:59:59`).getTime()
  const fechados = p.formoso
    ? diasFechados(p.formoso, hoje).map((x) => ({ t0: parseISO(`${x.de}T00:00:00`).getTime(), t1: parseISO(`${x.ate}T00:00:00`).getTime() + DIA_MS }))
    : []
  const fonte = p.telemetria
    ? `Medido pela ANA na ${p.onde}, de 15 em 15 minutos`
    : p.formoso
      ? "Anotado todo dia pela equipe do Balneário Municipal"
      : `Coleta no ${p.onde}`
  return (
    <div className="pt-3">
      {p.balneario && (
        <p className="mb-4 flex items-center gap-2 text-sm font-medium">
          <span aria-hidden className="h-2 w-2 flex-none rounded-full" style={{ background: TOM_COR[p.balneario.tom] }} />
          {p.balneario.frase}
        </p>
      )}
      {g && <Grafico linhas={g.linhas} inicio={g.inicio} fim={fim} fechados={fechados} />}
      <p className="mt-3 text-[10px] leading-none text-muted-foreground">{fonte}</p>
    </div>
  )
}

/** as linhas empilhadas, o eixo dos dias embaixo e a legenda do que não se explica sozinho (a faixa, o vermelho) */
function Grafico({ linhas, inicio, fim, fechados }: { linhas: LinhaDoGrafico[]; inicio: number; fim: number; fechados: { t0: number; t1: number }[] }) {
  const x = (t: number) => ((t - inicio) / (fim - inicio)) * L
  const dias = Math.round((fim - inicio) / DIA_MS)
  return (
    <div>
      <div className="space-y-4">
        {linhas.map((l, i) => (
          <LinhaDoRio key={l.rotulo} l={l} x={x} inicio={inicio} fim={fim} fechados={fechados} ordem={i} />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] leading-none text-muted-foreground" aria-hidden>
        <span>{dias >= DIAS_GRAFICO ? `Há ${DIAS_GRAFICO} dias` : diaCurto(inicio)}</span>
        <span>Hoje</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] leading-none text-muted-foreground">
        {linhas.some((l) => l.faixas?.length) && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-3 rounded-[2px]" style={{ background: FUNDO_NORMAL }} />
            O normal do mês
          </span>
        )}
        {fechados.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-3 rounded-[2px]" style={{ background: FUNDO_FECHADO }} />
            Balneário fechado
          </span>
        )}
      </div>
    </div>
  )
}

const FUNDO_NORMAL = "color-mix(in srgb, var(--color-muted-foreground) 14%, transparent)"
const FUNDO_FECHADO = "color-mix(in srgb, var(--color-crit) 14%, transparent)"
const AGUA = "var(--color-water)"

/** uma linha do gráfico: o rótulo e o valor de agora em cima, o desenho embaixo. A linha se desenha; as barras crescem (8.1) */
function LinhaDoRio({ l, x, inicio, fim, fechados, ordem }: {
  l: LinhaDoGrafico
  x: (t: number) => number
  inicio: number
  fim: number
  fechados: { t0: number; t1: number }[]
  ordem: number
}) {
  const reduzir = useReducedMotion()
  const A = l.principal ? ALTURA_PRINCIPAL : ALTURA
  const valores = [...l.pontos.map((p) => p.v), ...(l.faixas ?? []).flatMap((f) => [f.de, f.ate])]
  const max = Math.max(...valores, l.tipo === "barras" ? 1 : -Infinity)
  const min = l.tipo === "barras" ? 0 : Math.min(...valores)
  const faixa = max - min || 1
  // em cima sobra lugar para o rótulo do pico; embaixo, um respiro para a linha não encostar no chão
  const teto = l.tipo === "barras" ? max : max + faixa * (l.pico ? 0.3 : 0.08)
  const chao = l.tipo === "barras" ? 0 : min - faixa * 0.08
  const y = (v: number) => A - ((v - chao) / (teto - chao)) * A
  const atraso = reduzir ? 0 : 0.15 + ordem * 0.12

  // trechos contínuos da linha: um buraco maior que `l.buraco` corta
  const trechos: Ponto[][] = []
  l.pontos.forEach((p, i) => {
    if (i === 0 || p.t - l.pontos[i - 1].t > l.buraco) trechos.push([])
    trechos[trechos.length - 1].push(p)
  })
  const caminho = (tr: Ponto[]) => tr.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("")
  const ultimo = l.pontos[l.pontos.length - 1]
  const larguraBarra = Math.max(2, (DIA_MS / (fim - inicio)) * L * 0.62)

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate text-[11px] leading-none text-muted-foreground">{l.rotulo}</p>
        {l.valor && <p className={`flex-none font-semibold leading-none tabular-nums ${l.principal ? "text-base" : "text-[13px]"}`}>{l.valor}</p>}
      </div>
      <div className="relative mt-2">
        <svg viewBox={`0 0 ${L} ${A}`} preserveAspectRatio="none" className="block w-full overflow-visible" style={{ height: A }} aria-hidden>
          {fechados.map((f, i) => (
            <rect key={`f${i}`} x={x(f.t0)} y={0} width={Math.max(1, x(f.t1) - x(f.t0))} height={A} style={{ fill: FUNDO_FECHADO }} />
          ))}
          {(l.faixas ?? []).map((f, i) => (
            <rect key={`n${i}`} x={x(f.t0)} y={y(f.ate)} width={Math.max(1, x(f.t1) - x(f.t0))} height={Math.max(1, y(f.de) - y(f.ate))} style={{ fill: FUNDO_NORMAL }} />
          ))}
          <line x1={0} x2={L} y1={A} y2={A} vectorEffect="non-scaling-stroke" style={{ stroke: "var(--color-border)", strokeWidth: 1 }} />
          {l.tipo === "barras"
            ? l.pontos.map((p, i) =>
                p.v > 0 ? (
                  <motion.rect
                    key={p.t}
                    x={x(p.t) - larguraBarra / 2}
                    y={y(p.v)}
                    width={larguraBarra}
                    height={Math.max(1, A - y(p.v))}
                    rx={1}
                    style={{ fill: AGUA, transformBox: "fill-box", transformOrigin: "bottom" }}
                    initial={{ scaleY: reduzir ? 1 : 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: 0.5, delay: atraso + i * 0.01, ease: [0.2, 0.8, 0.2, 1] }}
                  />
                ) : null,
              )
            : trechos.map((tr, i) => (
                <motion.path
                  key={i}
                  d={caminho(tr)}
                  fill="none"
                  vectorEffect="non-scaling-stroke"
                  style={{ stroke: AGUA, strokeWidth: l.principal ? 2.5 : 2, strokeLinejoin: "round", strokeLinecap: "round" }}
                  initial={{ pathLength: reduzir ? 1 : 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.9, delay: atraso, ease: [0.2, 0.8, 0.2, 1] }}
                />
              ))}
        </svg>
        {/* os pontos ficam fora do SVG esticado: assim são redondos. O de agora no fim da linha; o pico com o valor em cima */}
        {l.tipo === "linha" && ultimo && <Marca x={x(ultimo.t)} y={y(ultimo.v)} A={A} atraso={atraso + 0.8} />}
        {l.tipo === "linha" && l.pico && (
          <>
            <Marca x={x(l.pico.t)} y={y(l.pico.v)} A={A} atraso={atraso + 0.5} vazia />
            <motion.span
              className="absolute whitespace-nowrap text-[10px] font-medium leading-none text-muted-foreground"
              style={{
                left: `${(x(l.pico.t) / L) * 100}%`,
                top: `${(y(l.pico.v) / A) * 100}%`,
                // em cima do ponto; perto da borda, encostado para dentro
                transform: `translate(${x(l.pico.t) > L * 0.8 ? "-100%" : x(l.pico.t) < L * 0.2 ? "0%" : "-50%"}, calc(-100% - 7px))`,
              }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3, delay: atraso + 0.6 }}
            >
              {l.pico.texto}
            </motion.span>
          </>
        )}
      </div>
    </div>
  )
}

function Marca({ x, y, A, atraso, vazia = false }: { x: number; y: number; A: number; atraso: number; vazia?: boolean }) {
  const reduzir = useReducedMotion()
  return (
    <motion.span
      aria-hidden
      className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full"
      style={{
        left: `${(x / L) * 100}%`,
        top: `${(y / A) * 100}%`,
        background: vazia ? "var(--color-card)" : AGUA,
        boxShadow: vazia ? `inset 0 0 0 1.5px ${AGUA}` : "0 0 0 2px var(--color-card)",
      }}
      initial={{ opacity: 0, scale: reduzir ? 1 : 0.4 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3, delay: atraso }}
    />
  )
}
