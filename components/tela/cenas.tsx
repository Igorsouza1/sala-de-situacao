"use client"

import { motion, useReducedMotion } from "framer-motion"
import type { LucideIcon } from "lucide-react"
import { ArrowUp, CloudRain, Flame, LayoutGrid, Thermometer, TreePine, Waves } from "lucide-react"
import { differenceInCalendarDays, parseISO, subDays, format } from "date-fns"
import { TOM_COR, TOM_PALAVRA, quando } from "@/components/situacao/estado"
import {
  chuva24h,
  chuvaDoDia,
  chuvaNasEstacoes,
  proximasHoras,
  respostaAgora,
  type SateliteAgora,
  contarFocos,
  diaDaPrevisao,
  estadoDesmatamento,
  estadoEstacao,
  estadoFocos,
  intensidadeCalor,
  previsao,
  daEsquerdaParaDireita,
  ultimas24h,
  vento,
  type Placar,
  type Cena,
  type CenaId,
  type DadosTela,
  type Tom,
} from "@/lib/tela/boletim"
import { corDoClima } from "./cor-clima"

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

/** o número grande do cartão, sempre com o que ele conta ao lado (6.2 regra 14) */
function Numero({ valor, unidade, legenda }: { valor: string; unidade?: string; legenda: string }) {
  return (
    <div>
      <p className="flex items-baseline gap-1.5">
        <span className="font-mono text-4xl font-medium tabular-nums leading-none tracking-tight">{valor}</span>
        {unidade && <span className="font-mono text-base text-muted-foreground">{unidade}</span>}
      </p>
      <p className="mt-1.5 text-sm text-muted-foreground">{legenda}</p>
    </div>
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
function SerieDias({ valores, cor }: { valores: number[]; cor: string }) {
  const max = Math.max(1, ...valores)
  return (
    <div className="flex h-10 items-end gap-[2px]" aria-hidden>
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
  const prev = dados.previsao ? previsao(dados.previsao.dias, hoje) : null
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

/** o que o satélite disse para a cena da chuva: a frase pronta, ou ainda procurando, ou sem imagem nova */
export type SateliteDaCena = SateliteAgora | "carregando" | "sem-imagem" | null

const PESO_TOM: Record<Tom, number> = { crit: 0, atencao: 1, ok: 2, neutro: 3 }
const pior = (a: Tom, b: Tom) => (PESO_TOM[b] < PESO_TOM[a] ? b : a)

/**
 * A cena da chuva responde, em ordem: está chovendo agora, e onde? (as estações no chão e o satélite no município inteiro), quanto
 * choveu (o medido), e vai chover? (as próximas horas, depois os dias). No mapa, as nuvens das últimas duas horas passam.
 */
function CenaTempo({ dados, hoje, satelite }: { dados: DadosTela; hoje: Date; satelite: SateliteDaCena }) {
  const p = dados.previsao
  const c = chuva24h(chuvaDoDia(dados).valor)
  const prev = previsao(p?.dias, hoje)
  const horas = proximasHoras(p?.horas, hoje)
  const agora = respostaAgora(chuvaNasEstacoes(dados.clima, hoje), satelite)
  const dias = (p?.dias ?? []).filter((d) => differenceInCalendarDays(dia(d.data), hoje) >= 0).slice(0, 5)
  const maior = dias.reduce((m, d) => Math.max(m, d.chuvaMm), 0)
  const medidas = dados.clima.filter((e) => e.chuva24h != null)
  const maisChuva = medidas.reduce<(typeof medidas)[number] | null>((m, e) => (!m || (e.chuva24h as number) > (m.chuva24h as number) ? e : m), null)
  return (
    <>
      <Cartao titulo="Agora" icone={CloudRain} tom={agora.tom} ordem={0} compacto>
        <Frase frase={agora.frase} apoio={agora.apoio} />
      </Cartao>
      {maisChuva ? (
        <Cartao titulo="Chuva medida nas últimas 24 horas" icone={CloudRain} tom={c.tom} ordem={1} compacto>
          {(maisChuva.chuva24h as number) < 0.2 ? (
            <Frase frase="Não choveu" apoio={medidas.length > 1 ? `Em nenhuma das ${medidas.length} estações` : "Na estação do município"} />
          ) : (
            <Numero
              valor={num(maisChuva.chuva24h as number)}
              unidade="mm"
              legenda={medidas.length > 1 ? `o maior registro entre ${medidas.length} estações` : "medido na estação do município"}
            />
          )}
          {medidas.length > 1 && (
            <div className="mt-3">
              <Barras
                cor="var(--color-water)"
                altura={28}
                // sem nome (C41): cada barra é um círculo do mapa, na mesma ordem (oeste para leste) e com o mesmo valor
                itens={daEsquerdaParaDireita(medidas).map((e) => {
                  const v = e.chuva24h as number
                  return { valor: v, texto: v >= 0.2 ? `${num(v)} mm` : "seco", destaque: v > 0 && e.id === maisChuva.id }
                })}
              />
            </div>
          )}
        </Cartao>
      ) : p && (
      <Cartao titulo="Últimas 24 horas" icone={CloudRain} tom={c.tom} ordem={1} compacto>
        {p.chuva24h == null ? (
          <Frase frase="Sem leitura de chuva" />
        ) : p.chuva24h < 0.2 ? (
          <Frase frase="Não choveu" apoio="Nas últimas 24 horas" />
        ) : (
          <Numero valor={num(p.chuva24h)} unidade="mm" legenda="de chuva nas últimas 24 horas, estimada" />
        )}
      </Cartao>
      )}
      {p && (
      <Cartao titulo="Próximas horas e dias" icone={CloudRain} tom={horas ? pior(horas.tom, prev.tom) : prev.tom} ordem={2} compacto>
        {/* primeiro as horas (é o "vai chover?" de quem olha a TV agora), os dias embaixo e nas barras */}
        <Frase frase={horas?.frase ?? prev.frase} apoio={horas ? prev.frase : null} />
        <div className="mt-3">
          <Barras
            cor="var(--color-water)"
            altura={36}
            itens={dias.map((d) => {
              const nome = diaDaPrevisao(d.data, hoje).replace(/^(na|no) /, "").replace(/-feira$/, "")
              return {
                rotulo: nome.charAt(0).toUpperCase() + nome.slice(1),
                valor: d.chuvaMm,
                texto: d.chuvaMm >= 1 ? `${num(d.chuvaMm)} mm` : "seco",
                destaque: maior >= 1 && d.chuvaMm === maior,
              }
            })}
          />
        </div>
      </Cartao>
      )}
    </>
  )
}

function CenaFocos({ dados, hoje }: { dados: DadosTela; hoje: Date }) {
  const c = contarFocos(dados.focos, hoje)
  const e = estadoFocos(dados.focos, hoje)
  const porDia = Array.from({ length: 30 }, (_, i) => format(subDays(hoje, 29 - i), "yyyy-MM-dd")).map(
    (d) => dados.focos.filter((f) => f.data === d).length,
  )
  const comCar = dados.focos.filter((f) => f.codImovel && differenceInCalendarDays(hoje, dia(f.data)) <= 7).length
  return (
    <>
      <Cartao titulo="Focos de calor" icone={Flame} tom={e.tom} ordem={0}>
        <Numero valor={String(c.semana)} legenda={c.semana === 1 ? "foco nos últimos 7 dias" : "focos nos últimos 7 dias"} />
        {e.apoio && <p className="mt-0.5 text-xs text-muted-foreground">{e.apoio}</p>}
      </Cartao>
      <Cartao titulo="Últimos 30 dias" icone={Flame} ordem={1}>
        <SerieDias valores={porDia} cor="var(--color-crit)" />
        <p className="mt-2 text-xs text-muted-foreground">
          <span className="font-mono tabular-nums">{c.mes}</span> {c.mes === 1 ? "foco" : "focos"} no mês, um traço por dia
        </p>
      </Cartao>
      {comCar > 0 && (
        <Cartao titulo="Onde caíram" icone={Flame} ordem={2}>
          <Frase frase={`${comCar} ${comCar === 1 ? "foco caiu" : "focos caíram"} dentro de imóvel rural`} apoio="Imóveis do Cadastro Ambiental Rural" />
        </Cartao>
      )}
    </>
  )
}

function CenaDesmatamento({ dados, hoje }: { dados: DadosTela; hoje: Date }) {
  const e = estadoDesmatamento(dados.alertas, hoje)
  const total = e.recentes.reduce((s, a) => s + a.ha, 0)
  const lista = [...e.recentes].sort((a, b) => b.ha - a.ha).slice(0, 4)
  const max = Math.max(...lista.map((a) => a.ha), 1)
  return (
    <>
      <Cartao titulo="Desmatamento no último mês" icone={TreePine} tom={e.tom} ordem={0}>
        <Numero valor={num(total)} unidade="hectares" legenda={`em ${e.recentes.length} ${e.recentes.length === 1 ? "alerta" : "alertas"}`} />
      </Cartao>
      <Cartao titulo="Maiores alertas" icone={TreePine} ordem={1}>
        <ul className="space-y-3">
          {lista.map((a) => (
            <li key={a.id}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-mono text-sm tabular-nums">{num(a.ha)} hectares</span>
                <span className="text-xs text-muted-foreground">Detectado {quando(a.data, hoje)}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-muted">
                <div className="h-full rounded-full" style={{ width: `${(a.ha / max) * 100}%`, background: "var(--color-warn)" }} />
              </div>
            </li>
          ))}
        </ul>
      </Cartao>
    </>
  )
}

function CenaRios({ dados, hoje }: { dados: DadosTela; hoje: Date }) {
  return (
    <>
      {dados.estacoes.map((s, i) => {
        const e = estadoEstacao(s, hoje)
        return (
          <Cartao key={s.chave} titulo={s.nome} icone={Waves} tom={e.tom} ordem={i}>
            <Frase frase={e.frase} apoio={e.apoio} />
          </Cartao>
        )
      })}
    </>
  )
}

export function CorpoDaCena({ cena, dados, hoje, satelite = null }: { cena: Cena; dados: DadosTela; hoje: Date; satelite?: SateliteDaCena }) {
  switch (cena.id) {
    case "abertura": return <CenaAbertura dados={dados} hoje={hoje} />
    case "tempo": return <CenaTempo dados={dados} hoje={hoje} satelite={satelite} />
    case "focos": return <CenaFocos dados={dados} hoje={hoje} />
    case "desmatamento": return <CenaDesmatamento dados={dados} hoje={hoje} />
    case "rios": return <CenaRios dados={dados} hoje={hoje} />
  }
}
