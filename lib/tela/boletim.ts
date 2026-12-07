// O boletim da tela (TV que fica ligada sozinha na sala de quem acompanha a região). Puro, para o teste: recebe o que o servidor
// juntou e devolve as frases da abertura e a fila de cenas. A TV não tem quem toque nela, então a tela decide tudo: o que vira cena,
// em que ordem e por quanto tempo. Assunto sem novidade não ocupa a TV: vira só uma linha da abertura.
import { differenceInCalendarDays, format, parseISO } from "date-fns"
import { ptBR } from "date-fns/locale"
import type { Geometry } from "geojson"
import { aguaDaColeta, quando } from "@/components/situacao/estado"
import type { LeituraNuvens } from "./nuvens"
import { cenaDasMargens, type MargensTela } from "./margens"
import { caixaDoPonto, pontosDosRios, type FormosoTela, type LinhaDeRio, type TelemetriaRio } from "./rios"

export type Tom = "ok" | "atencao" | "crit" | "neutro"
export type Bbox = [number, number, number, number]

export interface FocoTela {
  lat: number
  lon: number
  /** AAAA-MM-DD, o dia da passagem do satélite */
  data: string
  hora: string | null
  codImovel: string | null
}

/**
 * um imóvel rural do CAR onde caiu foco de calor ou alerta de desmatamento nos últimos 30 dias: só esses vêm (o mapa mostra os
 * de foco na cena dos focos, os de alerta na do desmatamento). O código do CAR liga o foco ao imóvel e nunca vai para a tela.
 */
export interface ImovelTela {
  cod: string
  /** o nome dado ao imóvel no Prisma; null quando ninguém deu nome (o CAR não tem) */
  nome: string | null
  areaHa: number | null
  bbox: Bbox
  /** um ponto dentro do imóvel, para o número dele no mapa [lon, lat] */
  centro: [number, number]
  geometria: Geometry | null
  /** os focos de cada ano dentro do imóvel, dos três últimos anos (o deste ano inclui os do mês); ano sem foco não vem */
  focosPorAno: { ano: number; focos: number }[]
  /**
   * os alertas de desmatamento dos últimos 30 dias que pegam o imóvel, com os hectares de cada um que caem DENTRO dele (o alerta não
   * vem ligado ao imóvel como o foco: a ligação é pelo desenho, e um alerta na divisa conta o pedaço de cada lado)
   */
  alertas: { id: string; ha: number }[]
  /** os hectares desmatados de cada ano dentro do imóvel, dos três últimos anos; ano sem alerta não vem */
  desmatePorAno: { ano: number; ha: number }[]
}

export interface AlertaTela {
  id: string
  ha: number
  /** AAAA-MM-DD, o dia da detecção */
  data: string
  centro: [number, number]
  geometria: Geometry | null
}

export interface EstacaoTela {
  chave: "formoso" | "prata" | "cure"
  nome: string
  /** AAAA-MM-DD da última leitura, ou null sem leitura */
  data: string | null
  turbidez: number | null
  visibilidade: string | null
  /** até que profundidade se vê o disco (Secchi vertical), em metros; null sem a medida */
  secchi?: number | null
  /** onde a estação fica [lon, lat], para o mapa; null quando o catálogo não tem o ponto */
  ponto?: [number, number] | null
}

/** uma estação de tempo do município (Weather Underground): temperatura agora e chuva medida nas últimas 24 horas */
export interface EstacaoClima {
  id: string
  ponto: [number, number]
  temperatura: number | null
  tMax24h: number | null
  tMin24h: number | null
  chuva24h: number | null
  /** a chuva de cada hora das últimas 24 horas, da mais velha para a mais nova (migration 0019); null antes dela */
  chuvaHoras?: { fim: string; mm: number }[] | null
  /** a intensidade da chuva na última leitura, em mm/h: está chovendo agora? null sem pluviômetro */
  chuvaAgora: number | null
  /** de onde o vento vem agora, em graus (0 = norte, 90 = leste); null sem leitura */
  ventoDe: number | null
  /** a velocidade do vento agora, em km/h */
  ventoKmh: number | null
  /** ISO, a última leitura */
  leituraEm: string
}

export interface DiaPrevisao {
  /** AAAA-MM-DD no fuso da região */
  data: string
  chuvaMm: number
  probabilidade: number | null
  tMax: number | null
  tMin: number | null
}

/** uma hora da previsão: a chuva que o modelo prevê entre `inicio` e uma hora depois */
export interface HoraPrevisao {
  /** AAAA-MM-DDTHH:00 no fuso da região: quando a hora começa */
  inicio: string
  chuvaMm: number
  probabilidade: number | null
}

export interface PrevisaoTela {
  /** chuva somada nas últimas 24 horas, em mm (estimada pelo modelo do tempo) */
  chuva24h: number | null
  /** hoje e os próximos dias */
  dias: DiaPrevisao[]
  /** as próximas horas, a partir da hora que está correndo (a primeira é a de agora) */
  horas: HoraPrevisao[]
}

/** a classe de uma unidade de conservação, que dá a cor dela no mapa */
export type ClasseUnidade = "parque" | "monumento" | "reserva"

/** uma unidade de conservação da área: parque nacional, monumento natural ou reserva particular (RPPN) */
export interface UnidadeTela {
  classe: ClasseUnidade
  geometria: Geometry
}

/** a fazenda (imóvel do CAR) onde a ação foi vista: achada pelo ponto, o menor imóvel que o contém */
export interface FazendaDaAcao {
  cod: string
  /** o nome no CAR, como veio ("Fazenda Vale Do Prata em Bonito - MS"); a tela limpa com nomeDaFazenda */
  nome: string | null
  areaHa: number | null
  bbox: Bbox
  geometria: Geometry | null
}

/**
 * uma ação para o secretário (monitoramento.tela_acoes, migration 0023): o que a equipe viu em campo, por que importa e o
 * próximo passo sugerido, com a foto do lugar. "imediata" pede fiscalização, embargo ou notificação; "acompanhar", verificar
 */
export interface AcaoTela {
  id: number
  /** o código do ponto no levantamento ("BJ 08") */
  codigo: string
  prioridade: "imediata" | "acompanhar"
  /** o nome do ponto em campo ("gado na área de reserva") */
  titulo: string
  oQueSeVe: string
  porQueImporta: string | null
  proximoPasso: string
  /** o que a equipe já fez no lugar e se está resolvendo */
  mitigacao: string | null
  mitigacaoEstado: "funcionando" | "incompleta" | null
  fotoUrl: string | null
  /** ISO, quando a equipe viu */
  observadoEm: string | null
  ponto: [number, number]
  /** o ponto cai fora do município da tela: o rio é o mesmo, o encaminhamento é com o vizinho */
  foraDoMunicipio: boolean
  /** null quando o ponto não cai em imóvel do CAR (no rio, num dreno) */
  fazenda: FazendaDaAcao | null
}

export interface DadosTela {
  /** a área que a tela mostra: o município da região (Bonito), não a região inteira */
  regiao: {
    id: number; nome: string; uf: string | null; brasaoUrl: string | null; bbox: Bbox; centro: [number, number]; contorno: Geometry | null
    /** os limites dos municípios vizinhos, em linhas, sem o trecho colado no contorno; null sem a tabela ou sem vizinho */
    vizinhos: Geometry | null
    /** as unidades de conservação (parque, monumentos, RPPNs); vazia sem a camada */
    unidades: UnidadeTela[]
  }
  focos: FocoTela[]
  /** os imóveis rurais com foco nos últimos 30 dias; vazia sem foco em imóvel ou com erro na leitura */
  imoveis: ImovelTela[]
  /** AAAA-MM-DD do foco mais antigo que temos da região: o histórico por ano não começa antes dele (ano sem dado não é zero) */
  focosDesde: string | null
  alertas: AlertaTela[]
  /** AAAA-MM-DD do alerta mais antigo que temos da região: o mesmo cuidado do `focosDesde`, para o histórico do desmatamento */
  desmatamentoDesde: string | null
  /**
   * os alertas de exemplo: só fora de produção, sem alerta no mês, o mais recente entra como se fosse de 3 dias atrás, para ver a
   * cena montada (a tela diz que é exemplo). Em produção nunca vem
   */
  alertasDeExemplo?: string[]
  estacoes: EstacaoTela[]
  /** o nível dos rios pela telemetria da ANA (o Miranda); vazia sem leitura */
  rios?: TelemetriaRio[]
  /** o Formoso dia a dia (a planilha do Balneário Municipal) e o normal de cada mês; null sem a planilha */
  formoso?: FormosoTela | null
  /** as linhas dos rios com medição, para o mapa acender o rio da vez; vazia sem a camada dos rios */
  linhasDosRios?: LinhaDeRio[]
  /** estações de tempo dentro do município; vazia sem a chave do Weather Underground ou sem estação ligada */
  clima: EstacaoClima[]
  previsao: PrevisaoTela | null
  /** as nuvens das duas últimas horas, prontas no Supabase (tela-nuvens-sync); null sem nenhuma imagem */
  nuvens: NuvensTela | null
  /** as ações em aberto para o secretário; vazia sem a tabela (migration 0023) ou sem ação */
  acoes?: AcaoTela[]
  /** as margens de rio sem mata acima dos passeios (lib/tela/margens.ts); só Bonito tem o cálculo, os outros vêm sem */
  margens?: MargensTela | null
  geradoEm: string
}

/** as imagens das nuvens do satélite sobre o município: a TV só mostra */
export interface NuvensTela {
  /** os cantos das imagens no mapa: cima-esquerda, cima-direita, baixo-direita, baixo-esquerda ([lon, lat]) */
  cantos: [[number, number], [number, number], [number, number], [number, number]]
  /** de 20 em 20 minutos, da mais velha para a mais nova */
  quadros: { quando: string; url: string; leitura: LeituraNuvens }[]
}

export type Assunto = "chuva" | "previsao" | "focos" | "desmatamento" | "rios"

export const NOME_ASSUNTO: Record<Assunto, string> = { chuva: "Chuva", previsao: "Previsão", focos: "Fogo", desmatamento: "Desmatamento", rios: "Rios" }

export interface Manchete {
  assunto: Assunto
  tom: Tom
  frase: string
}

export type CenaId = "abertura" | "tempo" | "focos" | "desmatamento" | "rios" | "margens" | "acoes"

export interface Linha {
  tom: Tom
  titulo: string
  frase: string
  apoio?: string | null
}

export interface Cena {
  id: CenaId
  titulo: string
  tom: Tom
  /** a frase grande da cena */
  frase: string
  /** de onde vem o dado, em palavras */
  fonte: string | null
  linhas: Linha[]
  /** o que o mapa enquadra durante a cena (o mapa desenha tudo o que temos o tempo todo; a cena só muda o enquadramento) */
  enquadrar: Bbox
  segundos: number
  /** a cena que anda por partes (os focos: a visão dos 30 dias, depois um imóvel de cada vez); a soma dá `segundos` */
  passos?: PassoCena[]
}

export interface PassoCena {
  /** o que o passo aproxima: o imóvel (o código do CAR), o ponto do rio (PontoDeRio.id) ou a ação (AcaoTela.id); null na visão geral */
  imovel: string | null
  enquadrar: Bbox
  segundos: number
}

export interface Boletim {
  manchetes: Manchete[]
  cenas: Cena[]
}

const SEGUNDOS_ABERTURA = 20
const SEGUNDOS_CENA = 15
/** a cena dos focos sem nenhum foco no mês (e a do desmatamento sem alerta): diz o zero e segue */
const SEGUNDOS_SEM_FOCOS = 8
/**
 * a cena da chuva vai com calma, uma coisa de cada vez no mapa: a chuva por hora nas estações (9 s), a das últimas 24 horas (9 s),
 * e as nuvens das duas últimas horas, que passam uma vez, devagar, até a mais nova (components/tela/cenas.tsx, ETAPA_MS)
 */
const SEGUNDOS_TEMPO = 32
/** leitura de estação mais velha que isso não descreve o rio de agora */
const DIAS_ESTACAO = 30

const PESO: Record<Tom, number> = { crit: 0, atencao: 1, ok: 2, neutro: 3 }
const mm = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 })} mm`
const ha = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 })} hectares`
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`
const dia = (iso: string) => parseISO(`${iso.slice(0, 10)}T00:00:00`)
const diasAtras = (iso: string, hoje: Date) => differenceInCalendarDays(hoje, dia(iso))

/** "hoje", "amanhã", "na sexta-feira": o dia da previsão em palavras, sem data para a pessoa contar */
export function diaDaPrevisao(iso: string, hoje: Date): string {
  const d = differenceInCalendarDays(dia(iso), hoje)
  if (d <= 0) return "hoje"
  if (d === 1) return "amanhã"
  const semana = format(dia(iso), "EEEE", { locale: ptBR })
  return semana.startsWith("sábado") || semana.startsWith("domingo") ? `no ${semana}` : `na ${semana}`
}

// ── Chuva ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A régua da chuva no dia, a mesma para a que caiu e para a prevista: até 25 mm é chuva comum; de 25 a 50, volumosa (atenção);
 * de 50 para cima, forte (crítico), o ponto em que o INMET começa a alertar por acumulado no dia. "Forte" de verdade é medida
 * por hora; no total do dia, 22 mm é chuva moderada.
 */
const CHUVA_VOLUMOSA = 25
const CHUVA_FORTE = 50

export function forcaDaChuva(v: number): { tom: Tom; nome: "volumosa" | "forte" } | null {
  if (v >= CHUVA_FORTE) return { tom: "crit", nome: "forte" }
  if (v >= CHUVA_VOLUMOSA) return { tom: "atencao", nome: "volumosa" }
  return null
}

export function chuva24h(v: number | null | undefined): { tom: Tom; frase: string } {
  if (v == null || !Number.isFinite(v)) return { tom: "neutro", frase: "Sem leitura de chuva" }
  if (v < 0.2) return { tom: "ok", frase: "Não choveu nas últimas 24 horas" }
  const f = forcaDaChuva(v)
  if (f) return { tom: f.tom, frase: `Chuva ${f.nome} nas últimas 24 horas: ${mm(v)}` }
  if (v < 5) return { tom: "ok", frase: `Chuva fraca nas últimas 24 horas: ${mm(v)}` }
  return { tom: "ok", frase: `Choveu ${mm(v)} nas últimas 24 horas` }
}

/** um dia "tem chuva" quando o modelo prevê pelo menos 1 mm e acha provável (ou não diz a chance) */
const temChuva = (d: DiaPrevisao) => d.chuvaMm >= 1 && (d.probabilidade == null || d.probabilidade >= 50)

export function previsao(dias: DiaPrevisao[] | null | undefined, hoje: Date): { tom: Tom; frase: string } {
  if (!dias || dias.length === 0) return { tom: "neutro", frase: "Sem previsão do tempo" }
  const proximos = dias.filter((d) => diasAtras(d.data, hoje) <= 0).slice(0, 4)
  // o dia mais grave primeiro: chuva forte em qualquer dia vem antes de volumosa num dia mais perto
  const grave = proximos.find((d) => temChuva(d) && forcaDaChuva(d.chuvaMm)?.nome === "forte")
    ?? proximos.find((d) => temChuva(d) && forcaDaChuva(d.chuvaMm))
  const f = grave && forcaDaChuva(grave.chuvaMm)
  if (grave && f) return { tom: f.tom, frase: `Chuva ${f.nome} prevista ${diaDaPrevisao(grave.data, hoje)}: ${mm(grave.chuvaMm)}` }
  const primeiro = proximos.find(temChuva)
  if (primeiro) return { tom: "ok", frase: `Previsão de chuva ${diaDaPrevisao(primeiro.data, hoje)}: ${mm(primeiro.chuvaMm)}` }
  return { tom: "ok", frase: "Sem previsão de chuva nos próximos dias" }
}

/** a hora "tem chuva" quando o modelo prevê pelo menos meio milímetro e acha provável (ou não diz a chance) */
const horaComChuva = (h: HoraPrevisao) => h.chuvaMm >= 0.5 && (h.probabilidade == null || h.probabilidade >= 50)
/** a chuva de uma hora que já é forte (o INMET chama de forte de 10 mm/h para cima) */
const CHUVA_FORTE_HORA = 10
/** até onde a tela olha hora a hora; depois disso, quem fala são os dias */
export const HORAS_A_FRENTE = 12

/**
 * Vai chover nas próximas horas? A primeira chuva prevista e até quando ela vai: "Chuva prevista a partir das 15h", "Chuva forte
 * prevista agora, até as 18h". Null sem a previsão por hora (aí quem responde é a dos dias).
 */
export function proximasHoras(horas: HoraPrevisao[] | null | undefined, hoje: Date): { tom: Tom; frase: string } | null {
  if (!horas || horas.length === 0) return null
  const janela = horas.slice(0, HORAS_A_FRENTE)
  const i = janela.findIndex(horaComChuva)
  if (i < 0) return { tom: "ok", frase: "Sem chuva prevista nas próximas horas" }
  let j = i
  while (j + 1 < janela.length && horaComChuva(janela[j + 1])) j++
  const forte = janela.slice(i, j + 1).some((h) => h.chuvaMm >= CHUVA_FORTE_HORA)
  const oQue = forte ? "Chuva forte prevista" : "Chuva prevista"
  const tom: Tom = forte ? "atencao" : "ok"
  // "as 15h", "a 1h", "a meia-noite"; e "as 2h de amanhã" quando passa da meia-noite
  const hora = (iso: string) => {
    const h = Number(iso.slice(11, 13))
    if (h === 0) return { artigo: "a", texto: "meia-noite" }
    const texto = `${h}h${differenceInCalendarDays(dia(iso), hoje) >= 1 ? " de amanhã" : ""}`
    return { artigo: h === 1 ? "a" : "as", texto }
  }
  if (i === 0) {
    if (j === janela.length - 1) return { tom, frase: `${oQue} agora e nas próximas horas` }
    const fim = hora(janela[j + 1].inicio)
    return { tom, frase: `${oQue} agora, até ${fim.artigo} ${fim.texto}` }
  }
  const inicio = hora(janela[i].inicio)
  return { tom, frase: `${oQue} a partir d${inicio.artigo} ${inicio.texto}` }
}

/**
 * "Vai chover?" numa frase que diz o DIA, e qual barra dos dias acende: sempre o dia de que a frase fala (correção: "fala a partir
 * das 3h de amanhã e destaca sábado, fica confuso"). Primeiro as próximas horas (é o que quem olha a TV quer saber); sem chuva
 * nelas, o primeiro dia com chuva; o dia de chuva forte que não é o da frase vira o apoio, para o alerta não sumir.
 */
export function vaiChover(
  horas: HoraPrevisao[] | null | undefined,
  dias: DiaPrevisao[] | null | undefined,
  hoje: Date,
): { tom: Tom; frase: string; apoio: string | null; destaque: string | null } {
  const proximos = (dias ?? []).filter((d) => diasAtras(d.data, hoje) <= 0).slice(0, 5)
  const grave = proximos.find((d) => temChuva(d) && forcaDaChuva(d.chuvaMm)?.nome === "forte") ?? proximos.find((d) => temChuva(d) && forcaDaChuva(d.chuvaMm))
  const alerta = (destaque: string | null) => {
    if (!grave || grave.data === destaque) return null
    return `Chuva ${forcaDaChuva(grave.chuvaMm)?.nome} prevista ${diaDaPrevisao(grave.data, hoje).replace(/-feira$/, "")}: ${mm(grave.chuvaMm)}`
  }
  const tomDoDia = (d: DiaPrevisao | undefined) => (d && forcaDaChuva(d.chuvaMm)?.tom) || "ok"
  const comAlerta = (tom: Tom, destaque: string | null) => (grave && grave.data !== destaque ? (PESO[tomDoDia(grave)] < PESO[tom] ? tomDoDia(grave) : tom) : tom)

  const janela = (horas ?? []).slice(0, HORAS_A_FRENTE)
  const i = janela.findIndex(horaComChuva)
  if (i >= 0) {
    let j = i
    while (j + 1 < janela.length && horaComChuva(janela[j + 1])) j++
    const forte = janela.slice(i, j + 1).some((h) => h.chuvaMm >= CHUVA_FORTE_HORA)
    const oQue = forte ? "Chuva forte" : "Chuva"
    const destaque = janela[i].inicio.slice(0, 10)
    const tom = comAlerta(forte ? "atencao" : "ok", destaque)
    // "as 15h", "a 1h", "a meia-noite"
    const as = (iso: string) => {
      const h = Number(iso.slice(11, 13))
      return h === 0 ? "a meia-noite" : h === 1 ? "a 1h" : `as ${h}h`
    }
    const quando = differenceInCalendarDays(dia(janela[i].inicio), hoje)
    let frase: string
    if (i === 0) {
      if (j === janela.length - 1) frase = `${oQue} agora e nas próximas horas`
      else {
        const fim = janela[j + 1].inicio
        frase = `${oQue} agora, até ${as(fim)}${differenceInCalendarDays(dia(fim), hoje) >= 1 ? " de amanhã" : ""}`
      }
    } else if (quando >= 1) frase = `${oQue} amanhã, a partir d${as(janela[i].inicio)}`
    else frase = `${oQue} hoje, a partir d${as(janela[i].inicio)}`
    return { tom, frase, apoio: alerta(destaque), destaque }
  }

  // sem chuva nas próximas horas: o primeiro dia com chuva. Hoje é só o que falta dele até a meia-noite (lerResposta), e entra
  // quando a chuva vem depois das horas que a frase olha
  const porHora = !!horas && horas.length > 0
  const primeiro = proximos.find(temChuva)
  if (primeiro) {
    const quando = diaDaPrevisao(primeiro.data, hoje).replace(/-feira$/, "")
    const frase = `${porHora ? "Próxima chuva" : "Chuva prevista"} ${quando}: ${mm(primeiro.chuvaMm)}`
    return { tom: comAlerta(tomDoDia(primeiro), primeiro.data), frase, apoio: alerta(primeiro.data), destaque: primeiro.data }
  }
  if (!dias || dias.length === 0) return { tom: "neutro", frase: "Sem previsão do tempo", apoio: null, destaque: null }
  return { tom: "ok", frase: "Sem chuva nos próximos dias", apoio: null, destaque: null }
}

/** o que o satélite disse, já em frase (lib/tela/nuvens.ts, fraseDoSatelite), para a linha do satélite em "Agora" */
export interface SateliteAgora {
  tom: Tom
  frase: string
  /** a chuva provável cai dentro do município */
  chuvaNoMunicipio: boolean
}

/** a chuva por hora que já é moderada (INMET: de 2,5 mm/h; forte de 10, CHUVA_FORTE_HORA) */
const CHUVA_MODERADA_HORA = 2.5
const horaCheia = (d: Date) => `${d.getHours()}h`

/** a resposta de uma etapa da chuva: a frase, o apoio embaixo */
export interface RespostaChuva {
  tom: Tom
  frase: string
  apoio: string | null
}

/**
 * "Está chovendo?", a frase grande do "Agora" (pedido: "exige pensar demais pra compreender"): em palavras, sem mm por hora. A
 * força vem da maior intensidade medida (INMET); o apoio diz onde e de quando é a leitura
 */
export function chuvaDeAgora(clima: EstacaoClima[]): RespostaChuva {
  const lidas = clima.filter((e) => e.chuvaAgora != null && Number.isFinite(e.chuvaAgora))
  if (lidas.length === 0) return { tom: "neutro", frase: "Sem leitura de chuva agora", apoio: null }
  const quando = new Date(lidas.reduce((m, e) => (e.leituraEm > m ? e.leituraEm : m), lidas[0].leituraEm))
  const chovendo = lidas.filter((e) => (e.chuvaAgora as number) > 0)
  if (chovendo.length === 0) return { tom: "ok", frase: "Não está chovendo", apoio: `Na leitura das ${horaCheia(quando)}` }
  const maior = Math.max(...chovendo.map((e) => e.chuvaAgora as number))
  const nome = maior >= CHUVA_FORTE_HORA ? "forte" : maior >= CHUVA_MODERADA_HORA ? "moderada" : "fraca"
  const onde = lidas.length > 1 ? `Em ${chovendo.length} de ${lidas.length} estações` : "Na estação"
  return { tom: nome === "forte" ? "atencao" : "ok", frase: `Chuva ${nome} agora`, apoio: `${onde}, na leitura das ${horaCheia(quando)}` }
}

/** as últimas 24 horas numa linha só: quanto choveu e, com a série hora a hora, entre que horas ("Choveu até 1 mm, das 2h às 4h") */
export function linhaDas24h(clima: EstacaoClima[], serie: HoraDaSerie[] | null): { tom: Tom; texto: string } {
  const r = chuvaDas24hNasEstacoes(clima, serie)
  const h = r.tom === "neutro" || r.frase === "Não choveu" ? null : horasDaChuva(serie)
  return { tom: r.tom, texto: h ? `${r.frase}, das ${h.de} às ${h.ate}` : r.frase }
}

/** a primeira e a última hora com chuva na série ("2h" e "4h": das 2h às 4h); null sem série ou sem chuva nela */
function horasDaChuva(serie: HoraDaSerie[] | null): { de: string; ate: string } | null {
  const comChuva = (serie ?? []).filter((h) => (h.mm ?? 0) >= 0.2)
  if (comChuva.length === 0) return null
  return { de: horaCheia(comChuva[0].inicio), ate: horaCheia(new Date(comChuva[comChuva.length - 1].inicio.getTime() + HORA_MS)) }
}

/** uma hora da série do município: quando ela começou e o maior registro entre as estações (null: nenhuma estação leu essa hora) */
export interface HoraDaSerie {
  inicio: Date
  mm: number | null
}

const HORA_MS = 3600_000

/**
 * A chuva hora a hora no município, nas últimas 24 horas: em cada hora, o maior registro entre as estações (a chuva é desigual e o
 * que importa é onde choveu mais, como no total). As estações fecham a hora em minutos diferentes; a hora vale pelo começo dela,
 * arredondado. Null sem as horas guardadas (antes da migration 0019).
 */
export function chuvaHoraAHora(clima: EstacaoClima[]): HoraDaSerie[] | null {
  const todas = clima.flatMap((e) => e.chuvaHoras ?? [])
  if (todas.length === 0) return null
  const porHora = new Map<number, number>()
  for (const h of todas) {
    const k = Math.round((new Date(h.fim).getTime() - HORA_MS) / HORA_MS) * HORA_MS
    porHora.set(k, Math.max(porHora.get(k) ?? 0, h.mm))
  }
  const ultima = Math.max(...porHora.keys())
  return Array.from({ length: 24 }, (_, i) => {
    const k = ultima - (23 - i) * HORA_MS
    return { inicio: new Date(k), mm: porHora.get(k) ?? null }
  })
}

/**
 * A etapa "Últimas 24 horas": quanto choveu (o maior registro entre as estações, o que os círculos mostram) e, com a série hora a
 * hora, entre que horas choveu.
 */
export function chuvaDas24hNasEstacoes(clima: EstacaoClima[], serie: HoraDaSerie[] | null): RespostaChuva {
  const medidas = clima.map((e) => e.chuva24h).filter((v): v is number => v != null && Number.isFinite(v))
  if (medidas.length === 0) return { tom: "neutro", frase: "Sem leitura de chuva", apoio: null }
  const maior = Math.max(...medidas)
  if (maior < 0.2) return { tom: "ok", frase: "Não choveu", apoio: medidas.length > 1 ? `Em nenhuma das ${medidas.length} estações` : null }
  const f = forcaDaChuva(maior)
  const ate = medidas.length > 1 ? "até " : ""
  const frase = f ? `Chuva ${f.nome}: ${ate}${mm(maior)}` : `Choveu ${ate}${mm(maior)}`
  const h = horasDaChuva(serie)
  const apoio = h ? `Entre ${h.de} e ${h.ate}` : medidas.length > 1 ? `O maior registro entre ${medidas.length} estações` : null
  return { tom: f?.tom ?? "ok", frase, apoio }
}

/** cada dia da previsão numa linha curta: "Amanhã · 12 mm, chance alta · 31° e 22°" */
export function linhaDoDia(d: DiaPrevisao, hoje: Date): Linha {
  const nome = diaDaPrevisao(d.data, hoje).replace(/^(na|no) /, "")
  const titulo = nome.charAt(0).toUpperCase() + nome.slice(1)
  const chance = d.probabilidade == null ? "" : d.probabilidade >= 70 ? ", chance alta" : d.probabilidade >= 40 ? ", chance média" : ", chance baixa"
  const frase = d.chuvaMm >= 1 ? `${mm(d.chuvaMm)} de chuva${chance}` : "Sem chuva"
  const temp = d.tMax != null && d.tMin != null ? `Máxima de ${Math.round(d.tMax)}°, mínima de ${Math.round(d.tMin)}°` : null
  const tom: Tom = d.chuvaMm >= 20 && temChuva(d) ? "atencao" : "neutro"
  return { tom, titulo, frase, apoio: temp }
}

/**
 * A chuva das últimas 24 horas: a MEDIDA nas estações quando há (o maior registro: a chuva é desigual e o que importa é onde
 * choveu mais), senão a estimada pelo modelo do tempo.
 */
export function chuvaDoDia(d: DadosTela): { valor: number | null; origem: "estacoes" | "modelo" | null; estacoes: number } {
  const medidas = d.clima.map((e) => e.chuva24h).filter((v): v is number => v != null && Number.isFinite(v))
  if (medidas.length) return { valor: Math.max(...medidas), origem: "estacoes", estacoes: medidas.length }
  const modelo = d.previsao?.chuva24h
  if (modelo != null && Number.isFinite(modelo)) return { valor: modelo, origem: "modelo", estacoes: 0 }
  return { valor: null, origem: null, estacoes: 0 }
}

// ── A cor do círculo da estação no mapa ──────────────────────────────────────────────────────────────────────────────

/** abaixo disso o círculo fica no vermelho mais leve; daí para cima esquenta até o vermelho cheio */
const CALOR_LEVE = 20
const CALOR_CHEIO = 36
/** a chuva que já pinta o círculo de azul cheio */
const CHUVA_CHEIA = 25

const entre0e1 = (v: number) => Math.min(1, Math.max(0, v))

/** 0 (leve) a 1 (cheio): quanto o círculo da estação é vermelho; null sem leitura */
export function intensidadeCalor(t: number | null): number | null {
  if (t == null || !Number.isFinite(t)) return null
  return entre0e1((t - CALOR_LEVE) / (CALOR_CHEIO - CALOR_LEVE))
}

/**
 * 0 (seco) a 1 (cheio): quanto o círculo da estação é azul; null sem leitura. Raiz, e não reta: 2 mm já é chuva que se nota, e
 * 25 mm ou 60 mm são os dois "muita chuva".
 */
export function intensidadeChuva(mm: number | null): number | null {
  if (mm == null || !Number.isFinite(mm)) return null
  if (mm < 0.2) return 0
  return entre0e1(Math.sqrt(mm / CHUVA_CHEIA))
}

/**
 * As estações na ordem em que se leem no mapa, da esquerda (oeste) para a direita (leste): o painel e o mapa contam na mesma
 * ordem (correção: "no mapa você lê da esquerda pra direita, na sidebar está invertido"). Quem escolhe QUAIS entram continua
 * sendo a distância da cidade (a lista chega da mais perto para a mais longe); isto só ordena as escolhidas.
 */
export function daEsquerdaParaDireita<T extends { ponto: [number, number] }>(estacoes: T[]): T[] {
  return [...estacoes].sort((a, b) => a.ponto[0] - b.ponto[0])
}

/** abaixo disso o vento não tem direção que valha: "Calmo" */
const VENTO_CALMO_KMH = 2
const RUMO_DO_VENTO = ["norte", "nordeste", "leste", "sudeste", "sul", "sudoeste", "oeste", "noroeste"]

/**
 * O vento de uma estação para a tela: a seta aponta para ONDE o vento vai (é o que se vê na fumaça e no fogo), por isso gira
 * 180° do "de onde vem" que a estação mede; o rumo em palavras é o de onde vem, como se fala ("vento norte"). Null sem leitura.
 */
export function vento(de: number | null, kmh: number | null): { giro: number | null; texto: string; rumo: string | null } | null {
  if (kmh == null || !Number.isFinite(kmh)) return null
  if (kmh < VENTO_CALMO_KMH) return { giro: null, texto: "Calmo", rumo: null }
  const texto = `${Math.round(kmh)} km/h`
  if (de == null || !Number.isFinite(de)) return { giro: null, texto, rumo: null }
  return { giro: (((de + 180) % 360) + 360) % 360, texto, rumo: `vem do ${RUMO_DO_VENTO[Math.round((((de % 360) + 360) % 360) / 45) % 8]}` }
}

// ── Focos de calor ────────────────────────────────────────────────────────────────────────────────────────────────────

export function contarFocos(focos: FocoTela[], hoje: Date) {
  const idade = focos.map((f) => diasAtras(f.data, hoje))
  return {
    // o satélite passa de madrugada e à tarde, e o dia é o de Greenwich: "desde ontem" é o honesto para "últimas 24 horas"
    desdeOntem: idade.filter((d) => d <= 1).length,
    semana: idade.filter((d) => d <= 7).length,
    mes: idade.filter((d) => d <= 30).length,
    ultimo: focos.reduce<string | null>((u, f) => (!u || f.data > u ? f.data : u), null),
  }
}

export function estadoFocos(focos: FocoTela[], hoje: Date): { tom: Tom; frase: string; apoio: string | null } {
  const c = contarFocos(focos, hoje)
  if (c.desdeOntem > 0) return { tom: "crit", frase: `${plural(c.desdeOntem, "foco de calor", "focos de calor")} desde ontem`, apoio: `${plural(c.semana, "foco", "focos")} nos últimos 7 dias` }
  if (c.semana > 0) return { tom: "atencao", frase: `${plural(c.semana, "foco de calor", "focos de calor")} nos últimos 7 dias`, apoio: c.ultimo ? `Último foco ${quando(c.ultimo, hoje)}` : null }
  if (c.mes > 0) return { tom: "ok", frase: "Nenhum foco de calor nos últimos 7 dias", apoio: `${plural(c.mes, "foco", "focos")} nos últimos 30 dias` }
  return { tom: "ok", frase: "Nenhum foco de calor nos últimos 30 dias", apoio: null }
}

/** a janela da cena dos focos: os últimos 30 dias (o mesmo "no mês" de contarFocos) */
export const DIAS_FOCOS = 30
/** quantos imóveis a cena aproxima, um de cada vez; os outros ficam contados numa linha (a TV não passa um minuto num assunto) */
export const MAX_IMOVEIS_CENA = 4
/** a visão dos 30 dias e cada imóvel aproximado, em segundos (dá tempo de o mapa voar, 2,4 s, e de ler o histórico) */
export const SEGUNDOS_PASSO = { visao: 8, imovel: 9, rio: 16, imediata: 15, acompanhar: 10 } as const

/** um número por dia, de 30 dias atrás até hoje (31 traços: a janela inclui o dia de 30 dias atrás) */
export function focosPorDia(focos: FocoTela[], hoje: Date): number[] {
  const n = Array.from({ length: DIAS_FOCOS + 1 }, () => 0)
  for (const f of focos) {
    const d = diasAtras(f.data, hoje)
    if (d >= 0 && d <= DIAS_FOCOS) n[DIAS_FOCOS - d]++
  }
  return n
}

export interface FocosDoImovel {
  imovel: ImovelTela
  /** quantos focos caíram nele nos últimos 30 dias */
  focos: number
  /** AAAA-MM-DD do último */
  ultimo: string
  porDia: number[]
}

/**
 * Os focos dos últimos 30 dias, por imóvel rural: o que tem mais focos primeiro; no empate, o do foco mais novo. `fora` conta os
 * que não caíram em imóvel do CAR. O foco ligado a um imóvel que não veio (sem desenho) não entra em nenhum dos dois.
 */
export function focosPorImovel(focos: FocoTela[], imoveis: ImovelTela[], hoje: Date): { imoveis: FocosDoImovel[]; fora: number } {
  const doMes = focos.filter((f) => diasAtras(f.data, hoje) <= DIAS_FOCOS)
  const porCod = new Map<string, FocoTela[]>()
  let fora = 0
  for (const f of doMes) {
    if (!f.codImovel) {
      fora++
      continue
    }
    porCod.set(f.codImovel, [...(porCod.get(f.codImovel) ?? []), f])
  }
  const lista = imoveis.flatMap((imovel) => {
    const seus = porCod.get(imovel.cod)
    if (!seus?.length) return []
    return [{ imovel, focos: seus.length, ultimo: seus.reduce((u, f) => (f.data > u ? f.data : u), seus[0].data), porDia: focosPorDia(seus, hoje) }]
  })
  lista.sort((a, b) => b.focos - a.focos || b.ultimo.localeCompare(a.ultimo))
  return { imoveis: lista, fora }
}

/** o nome do imóvel na tela: o nome dado a ele, senão o tamanho ("Imóvel de 1.240 hectares"); nunca o código do CAR */
export function nomeDoImovel(i: ImovelTela): string {
  if (i.nome) return i.nome
  return i.areaHa != null && i.areaHa > 0 ? `Imóvel de ${ha(i.areaHa)}` : "Imóvel rural sem nome"
}

/** a frase do imóvel aproximado: quantos focos e quando foi o último; o tamanho embaixo, se o nome já não o disse */
export function fraseDoImovel(g: FocosDoImovel, hoje: Date): { frase: string; apoio: string | null } {
  const ultimo = quando(g.ultimo, hoje) ?? ""
  const frase = g.focos === 1 ? `1 foco de calor, ${ultimo}` : `${g.focos} focos de calor, o último ${ultimo}`
  return { frase, apoio: g.imovel.nome && g.imovel.areaHa != null && g.imovel.areaHa > 0 ? `Imóvel de ${ha(g.imovel.areaHa)}` : null }
}

export interface AnoDoHistorico {
  ano: number
  valor: number
  atual: boolean
}

/**
 * o histórico do imóvel, um número por ano: os três últimos anos, sem começar antes do primeiro dado que temos da região (antes
 * dele não sabemos, e um zero ali mentiria). O deste ano fica marcado.
 */
function historico(valor: (ano: number) => number, desdeIso: string | null, hoje: Date): AnoDoHistorico[] {
  const atual = hoje.getFullYear()
  const desde = Math.max(atual - 2, desdeIso ? Number(desdeIso.slice(0, 4)) : atual - 2)
  return Array.from({ length: Math.max(1, atual - desde + 1) }, (_, k) => {
    const ano = Math.min(atual, desde + k)
    return { ano, valor: valor(ano), atual: ano === atual }
  })
}

/** os focos de cada ano no imóvel */
export const historicoDeFocos = (i: ImovelTela, focosDesde: string | null, hoje: Date) =>
  historico((ano) => i.focosPorAno.find((a) => a.ano === ano)?.focos ?? 0, focosDesde, hoje)

/** os hectares desmatados de cada ano no imóvel */
export const historicoDeDesmate = (i: ImovelTela, desmatamentoDesde: string | null, hoje: Date) =>
  historico((ano) => i.desmatePorAno.find((a) => a.ano === ano)?.ha ?? 0, desmatamentoDesde, hoje)

/**
 * os passos de uma cena por imóvel: a visão dos 30 dias (o que aconteceu e os imóveis inteiros) e depois um imóvel de cada vez,
 * no máximo MAX_IMOVEIS_CENA; sem imóvel, nenhum passo
 */
function passosPorImovel(visao: Bbox, imoveis: ImovelTela[]): PassoCena[] | undefined {
  const daVez = imoveis.slice(0, MAX_IMOVEIS_CENA)
  if (!daVez.length) return undefined
  return [
    { imovel: null, enquadrar: visao, segundos: SEGUNDOS_PASSO.visao },
    ...daVez.map((i) => ({ imovel: i.cod, enquadrar: caixaComFolga(i.bbox), segundos: SEGUNDOS_PASSO.imovel })),
  ]
}

/** a caixa do imóvel com folga em volta: o imóvel inteiro à vista, com um pouco do vizinho para se situar */
export function caixaComFolga([x0, y0, x1, y1]: Bbox, fracao = 0.15, minimo = 0.004): Bbox {
  const f = Math.max(minimo, fracao * Math.max(x1 - x0, y1 - y0))
  return [x0 - f, y0 - f, x1 + f, y1 + f]
}

const unirCaixas = (caixas: (Bbox | null)[]): Bbox | null => {
  const v = caixas.filter((c): c is Bbox => c != null)
  if (!v.length) return null
  return [Math.min(...v.map((c) => c[0])), Math.min(...v.map((c) => c[1])), Math.max(...v.map((c) => c[2])), Math.max(...v.map((c) => c[3]))]
}

// ── Desmatamento ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** a janela da cena do desmatamento: os últimos 30 dias, como a dos focos e o "último mês" de estadoDesmatamento */
export const DIAS_DESMATAMENTO = 30

export interface DesmateDoImovel {
  imovel: ImovelTela
  /** os alertas do mês que pegam o imóvel, do mais novo ao mais velho, com os hectares dentro dele */
  alertas: { id: string; ha: number; data: string }[]
  /** os hectares desmatados dentro dele no mês */
  ha: number
  /** AAAA-MM-DD do alerta mais novo */
  ultimo: string
}

/** o pedaço do alerta que conta: menos que isso é o fio da divisa (as duas malhas não batem ponto a ponto), não desmatamento no imóvel */
const HA_MINIMO_NO_IMOVEL = 0.05

/**
 * Os alertas de desmatamento dos últimos 30 dias, por imóvel rural: o de mais hectares primeiro; no empate, o do alerta mais novo.
 * `fora` conta os alertas que não pegam imóvel nenhum, com a área deles.
 */
export function alertasPorImovel(alertas: AlertaTela[], imoveis: ImovelTela[], hoje: Date): { imoveis: DesmateDoImovel[]; fora: { alertas: number; ha: number } } {
  const doMes = new Map(alertas.filter((a) => diasAtras(a.data, hoje) <= DIAS_DESMATAMENTO).map((a) => [a.id, a]))
  const emImovel = new Set<string>()
  const lista = imoveis.flatMap((imovel) => {
    const seus = (imovel.alertas ?? []).flatMap((x) => {
      const a = doMes.get(x.id)
      return a && x.ha >= HA_MINIMO_NO_IMOVEL ? [{ id: x.id, ha: x.ha, data: a.data }] : []
    })
    if (!seus.length) return []
    seus.forEach((x) => emImovel.add(x.id))
    seus.sort((a, b) => b.data.localeCompare(a.data))
    return [{ imovel, alertas: seus, ha: seus.reduce((s, x) => s + x.ha, 0), ultimo: seus[0].data }]
  })
  lista.sort((a, b) => b.ha - a.ha || b.ultimo.localeCompare(a.ultimo))
  const fora = [...doMes.values()].filter((a) => !emImovel.has(a.id))
  return { imoveis: lista, fora: { alertas: fora.length, ha: fora.reduce((s, a) => s + a.ha, 0) } }
}

/** a frase do imóvel aproximado na cena do desmatamento: quanto e quando; o tamanho do imóvel embaixo, se o nome não o disse */
export function fraseDoDesmate(g: DesmateDoImovel, hoje: Date): { frase: string; apoio: string | null } {
  const ultimo = quando(g.ultimo, hoje) ?? ""
  const frase = g.alertas.length === 1
    ? `${ha(g.ha)} desmatados, ${ultimo}`
    : `${ha(g.ha)} em ${g.alertas.length} alertas, o último ${ultimo}`
  return { frase, apoio: g.imovel.nome && g.imovel.areaHa != null && g.imovel.areaHa > 0 ? `Imóvel de ${ha(g.imovel.areaHa)}` : null }
}

export function estadoDesmatamento(alertas: AlertaTela[], hoje: Date): { tom: Tom; frase: string; apoio: string | null; recentes: AlertaTela[] } {
  const recentes = alertas.filter((a) => diasAtras(a.data, hoje) <= 30)
  if (recentes.length > 0) {
    const total = recentes.reduce((s, a) => s + a.ha, 0)
    return {
      tom: "atencao",
      frase: `${plural(recentes.length, "alerta de desmatamento", "alertas de desmatamento")} no último mês`,
      apoio: `${ha(total)} no total`,
      recentes,
    }
  }
  const ultimo = alertas.reduce<AlertaTela | null>((u, a) => (!u || a.data > u.data ? a : u), null)
  if (ultimo) return { tom: "ok", frase: "Nenhum alerta de desmatamento no último mês", apoio: `Último alerta ${quando(ultimo.data, hoje)}, com ${ha(ultimo.ha)}`, recentes }
  return { tom: "ok", frase: "Nenhum alerta de desmatamento no último ano", apoio: null, recentes }
}

// ── Rios ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function estadoEstacao(e: EstacaoTela, hoje: Date): Linha & { recente: boolean } {
  const recente = e.data != null && diasAtras(e.data, hoje) <= DIAS_ESTACAO
  const r = aguaDaColeta(e)
  if (!e.data) return { tom: "neutro", titulo: e.nome, frase: "Sem coletas", apoio: null, recente }
  if (!recente) return { tom: "neutro", titulo: e.nome, frase: "Sem coleta recente", apoio: `Última coleta ${quando(e.data, hoje)}`, recente }
  return { tom: r.tom, titulo: e.nome, frase: r.frase, apoio: `Coleta de ${quando(e.data, hoje)}`, recente }
}

// ── Últimas 24 horas (a abertura) ─────────────────────────────────────────────────────────────────────────────────────

/** o foco "das últimas 24 horas": o satélite passa de madrugada e à tarde e o dia é o de Greenwich, então conta desde ontem */
export const focoDesdeOntem = (f: FocoTela, hoje: Date) => diasAtras(f.data, hoje) <= 1
/** o alerta novo: detectado desde ontem */
export const alertaDesdeOntem = (a: AlertaTela, hoje: Date) => diasAtras(a.data, hoje) <= 1
/** o alerta do último mês: o mapa o pinta cheio; o mais velho, claro */
export const alertaDoMes = (a: AlertaTela, hoje: Date) => diasAtras(a.data, hoje) <= 30

export interface Placar {
  assunto: "chuva" | "focos" | "desmatamento"
  tom: Tom
  /** o número, já escrito; null quando não há leitura */
  valor: string | null
  unidade: string
  apoio: string | null
}

const numero = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 })
const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

/**
 * O que aconteceu nas últimas 24 horas, para ler de longe: uma frase (o que aconteceu primeiro, do mais grave ao mais calmo; o que
 * não aconteceu junto numa frase só) e um placar de três números.
 */
export function ultimas24h(d: DadosTela, hoje: Date): { frase: string; placar: Placar[] } {
  const lida = chuvaDoDia(d)
  const chuva = lida.valor ?? NaN
  const temChuvaLida = lida.valor != null
  const ate = lida.estacoes > 1 ? "até " : ""
  const focos = d.focos.filter((f) => focoDesdeOntem(f, hoje))
  const alertas = d.alertas.filter((a) => alertaDesdeOntem(a, hoje))
  const haAlertas = alertas.reduce((s, a) => s + a.ha, 0)
  const comCar = focos.filter((f) => f.codImovel).length

  const aconteceu: string[] = []
  const naoAconteceu: string[] = []
  if (focos.length) aconteceu.push(`${plural(focos.length, "foco de calor", "focos de calor")} desde ontem`)
  else naoAconteceu.push("nenhum foco de calor")
  if (alertas.length) aconteceu.push(`${plural(alertas.length, "alerta de desmatamento novo", "alertas de desmatamento novos")}, com ${ha(haAlertas)}`)
  else naoAconteceu.push("nenhum alerta de desmatamento")
  if (temChuvaLida) {
    const c = chuva24h(chuva)
    const f = forcaDaChuva(chuva)
    aconteceu.push(chuva < 0.2 ? "não choveu" : f ? `chuva ${f.nome}: ${ate}${mm(chuva)}` : `choveu ${ate}${mm(chuva)}`)
  }
  const frases = [...aconteceu, ...(naoAconteceu.length ? [naoAconteceu.join(" e ")] : [])]

  return {
    frase: frases.map((f) => `${maiuscula(f)}.`).join(" "),
    placar: [
      {
        assunto: "chuva",
        tom: temChuvaLida ? chuva24h(chuva).tom : "neutro",
        valor: temChuvaLida ? numero(chuva) : null,
        unidade: "mm",
        apoio: lida.origem === "estacoes"
          ? lida.estacoes > 1 ? `O maior registro entre ${lida.estacoes} estações` : "Medida na estação do tempo"
          : lida.origem === "modelo" ? "Estimativa do modelo do tempo" : null,
      },
      { assunto: "focos", tom: focos.length ? "crit" : "ok", valor: String(focos.length), unidade: focos.length === 1 ? "foco" : "focos", apoio: comCar ? `${comCar} em imóvel rural` : null },
      { assunto: "desmatamento", tom: alertas.length ? "atencao" : "ok", valor: String(alertas.length), unidade: alertas.length === 1 ? "alerta" : "alertas", apoio: alertas.length ? ha(haAlertas) : null },
    ],
  }
}

// ── Enquadramento ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** a caixa dos pontos com folga; um ponto só vira uma caixa pequena em volta dele (o mapa não aproxima até a rua) */
export function caixaDosPontos(pontos: [number, number][], folga = 0.04): Bbox | null {
  if (pontos.length === 0) return null
  const lons = pontos.map((p) => p[0])
  const lats = pontos.map((p) => p[1])
  return [Math.min(...lons) - folga, Math.min(...lats) - folga, Math.max(...lons) + folga, Math.max(...lats) + folga]
}

// ── Ações ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * o nome da fazenda na tela: o do CAR sem o "em Bonito - MS" que o cadastro repete no fim; sem nome, o tamanho; fora de imóvel,
 * null (a tela diz onde é de outro jeito)
 */
export function nomeDaFazenda(f: FazendaDaAcao | null): string | null {
  if (!f) return null
  const nome = f.nome?.replace(/\s+em\s+[^-]+-\s*[A-Z]{2}\s*$/, "").replace(/\s+/g, " ").trim()
  if (nome) return nome
  return f.areaHa != null && f.areaHa > 0 ? `Imóvel de ${ha(f.areaHa)}` : "Imóvel rural sem nome"
}

/**
 * a ordem da cena das ações, fazenda por fazenda (pedido: "algumas fazendas têm mais de um, aí passamos 1 crítico, depois os demais
 * e voltamos pra mesma fazenda"): todos os lugares de uma fazenda passam juntos, os de ação imediata antes dos de acompanhar. Na
 * frente, a fazenda com mais ação imediata; empatando, a com mais lugares; depois, a mais ao norte. O lugar fora de imóvel do CAR
 * (no rio, num dreno) entra sozinho, na vez da prioridade dele. Fora do município não vai para a TV (pedido: "entrou coisas de
 * Jardim, não precisamos mostrar")
 */
export function acoesDaCena(acoes: AcaoTela[] | null | undefined): AcaoTela[] {
  const grupos = new Map<string, AcaoTela[]>()
  for (const a of acoes ?? []) {
    if (a.foraDoMunicipio) continue
    const chave = a.fazenda ? `f${a.fazenda.cod}` : `p${a.id}`
    grupos.set(chave, [...(grupos.get(chave) ?? []), a])
  }
  const imediatas = (g: AcaoTela[]) => g.filter((a) => a.prioridade === "imediata").length
  const norte = (g: AcaoTela[]) => Math.max(...g.map((a) => a.ponto[1]))
  return [...grupos.values()]
    .map((g) => [...caminhoDasAcoes(g.filter((a) => a.prioridade === "imediata")), ...caminhoDasAcoes(g.filter((a) => a.prioridade === "acompanhar"))])
    .sort((a, b) => imediatas(b) - imediatas(a) || b.length - a.length || norte(b) - norte(a) || a[0].codigo.localeCompare(b[0].codigo))
    .flat()
}

/**
 * um caminho pelos lugares (pedido: "a gente sai lá de cima, vai lá pra baixo, sobe de novo depois desce de novo, não podemos ir
 * pro mais próximo?"): começa pelo mais ao norte e vai sempre para o mais perto dos que faltam
 */
export function caminhoDasAcoes(acoes: AcaoTela[]): AcaoTela[] {
  const faltam = [...acoes]
    // o desempate fixo (o código) deixa a ordem a mesma em toda volta
    .sort((a, b) => b.ponto[1] - a.ponto[1] || a.codigo.localeCompare(b.codigo))
  const caminho: AcaoTela[] = []
  let aqui = faltam.shift()
  while (aqui) {
    caminho.push(aqui)
    const de = aqui.ponto
    // a distância no chão: o grau de longitude encolhe com a latitude
    const kmLon = Math.cos((de[1] * Math.PI) / 180)
    const longe = (a: AcaoTela) => Math.hypot((a.ponto[0] - de[0]) * kmLon, a.ponto[1] - de[1])
    let i = -1
    faltam.forEach((a, k) => {
      if (i < 0 || longe(a) < longe(faltam[i])) i = k
    })
    aqui = i < 0 ? undefined : faltam.splice(i, 1)[0]
  }
  return caminho
}

/**
 * quanto o mapa enquadra em volta da ação: uns 2,5 km para cada lado, a fazenda inteira, os rios e as estradas em volta (pedido:
 * "o zoom está perto demais, é difícil se localizar assim"; 600 m mostrava só o mato em volta do ponto)
 */
const MEIA_CAIXA_ACAO = 0.025
/** a linha das ações que não caem em imóvel do CAR, na lista das fazendas */
export const SEM_IMOVEL = "Fora de imóvel do CAR"

/**
 * as fazendas de uma cena de ações, com quantas ações cada uma tem, na ordem da cena (a da primeira ação vem primeiro). As ações
 * fora de imóvel do CAR ficam juntas numa linha só, no fim
 */
export function fazendasDasAcoes(acoes: AcaoTela[]): FazendaDaCena[] {
  const porFazenda = new Map<string, FazendaDaCena>()
  const semImovel: FazendaDaCena = { nome: SEM_IMOVEL, imediatas: 0, acompanhar: 0, foraDoMunicipio: false }
  for (const a of acoes) {
    const f = a.fazenda
      ? porFazenda.get(a.fazenda.cod) ?? porFazenda.set(a.fazenda.cod, { nome: nomeDaFazenda(a.fazenda)!, imediatas: 0, acompanhar: 0, foraDoMunicipio: a.foraDoMunicipio }).get(a.fazenda.cod)!
      : semImovel
    if (a.prioridade === "imediata") f.imediatas++
    else f.acompanhar++
  }
  return [...porFazenda.values(), ...(semImovel.imediatas + semImovel.acompanhar ? [semImovel] : [])]
}

/** uma linha da lista das fazendas da cena: quantos lugares de cada prioridade */
export interface FazendaDaCena { nome: string; imediatas: number; acompanhar: number; foraDoMunicipio: boolean }

/** o próximo passo como frase: sem o "Prioridade 1:" do levantamento (a cena já diz a prioridade), com maiúscula e ponto final */
export function passoDaAcao(texto: string): string {
  const t = texto.replace(/^\s*prioridade\s*\d+\s*:\s*/i, "").trim()
  if (!t) return texto
  const frase = t.charAt(0).toUpperCase() + t.slice(1)
  return /[.!?]$/.test(frase) ? frase : `${frase}.`
}

/**
 * o nome do ponto em campo, quando diz alguma coisa: "área de atenção", "ponto de atenção" e "ponto de informação" são só a
 * etiqueta do aparelho de campo (pedido: "algumas informações não são necessárias, como 'ponto de informação'")
 */
export function nomeDoPonto(titulo: string): string | null {
  const t = titulo.trim()
  if (!t || /^(área|area|ponto)\s+de\s+(atenção|atencao|informação|informacao)$/i.test(t)) return null
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** a coordenada para quem quer achar o lugar, em latitude e longitude decimais (pedido): "Lat -20,98071 · Lon -56,58898" */
export function coordenada([lon, lat]: [number, number]): string {
  const g = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 5, maximumFractionDigits: 5 })
  return `Lat ${g(lat)} · Lon ${g(lon)}`
}

/** "4 de agosto", e o ano quando não é o deste ano */
export function diaDaAcao(iso: string | null, hoje: Date): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return format(d, d.getFullYear() === hoje.getFullYear() ? "d 'de' MMMM" : "d 'de' MMMM 'de' yyyy", { locale: ptBR })
}

/**
 * a cena das ações para o secretário, fazenda por fazenda (pedido: "talvez seja melhor mostrar por fazendas, dá mais noção das
 * fazendas prioritárias pra atuar"; antes eram duas cenas, a imediata e a de acompanhar, e a mesma fazenda voltava). A visão de
 * todos os lugares e depois um lugar de cada vez, com a foto, como antes; cada lugar com a cor e o tempo da prioridade dele (a
 * imediata fica mais). Sem ação, a cena não existe
 */
function cenasDasAcoes(acoes: AcaoTela[] | null | undefined): Cena[] {
  const lista = acoesDaCena(acoes)
  if (!lista.length) return []
  const visao = caixaDosPontos(lista.map((a) => a.ponto), 0.02)!
  const passos: PassoCena[] = [
    { imovel: null, enquadrar: visao, segundos: SEGUNDOS_PASSO.visao },
    ...lista.map((a) => ({ imovel: String(a.id), enquadrar: caixaDoPonto(a.ponto, MEIA_CAIXA_ACAO), segundos: SEGUNDOS_PASSO[a.prioridade] })),
  ]
  const imediatas = lista.filter((a) => a.prioridade === "imediata").length
  const acompanhar = lista.length - imediatas
  const fazendas = fazendasDasAcoes(lista).filter((f) => f.nome !== SEM_IMOVEL).length
  const partes = [
    imediatas ? `${plural(imediatas, "lugar pede", "lugares pedem")} ação imediata` : null,
    acompanhar ? (imediatas ? `${acompanhar} para verificar` : plural(acompanhar, "lugar para verificar", "lugares para verificar")) : null,
  ].filter(Boolean)
  const emFazendas = fazendas ? `${partes.length > 1 ? "," : ""} em ${plural(fazendas, "fazenda", "fazendas")}` : ""
  return [{
    id: "acoes",
    titulo: "Ações por fazenda",
    tom: imediatas ? "crit" : "atencao",
    frase: `${partes.join(", ")}${emFazendas}`,
    fonte: "Levantamento de campo",
    linhas: [],
    enquadrar: visao,
    segundos: passos.reduce((s, p) => s + p.segundos, 0),
    passos,
  }]
}

// ── Boletim ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export function montarBoletim(d: DadosTela, hoje: Date = new Date()): Boletim {
  const regiao = d.regiao.bbox
  const chuva = chuva24h(chuvaDoDia(d).valor)
  const prev = previsao(d.previsao?.dias, hoje)
  const focos = estadoFocos(d.focos, hoje)
  const desm = estadoDesmatamento(d.alertas, hoje)
  // os rios: o nível do Miranda (telemetria) e as coletas; o pior com medida de agora vai para a abertura
  const pontosRio = pontosDosRios(d.rios ?? [], d.estacoes, hoje, d.formoso)
  const rioPior = pontosRio.filter((p) => p.estado.recente).sort((a, b) => PESO[a.estado.tom] - PESO[b.estado.tom])
    .map((p) => ({ tom: p.estado.tom, titulo: p.titulo, frase: p.estado.frase }))[0]

  const manchetes: Manchete[] = [
    { assunto: "chuva" as const, ...chuva },
    { assunto: "previsao" as const, ...prev },
    { assunto: "focos" as const, tom: focos.tom, frase: focos.frase },
    { assunto: "desmatamento" as const, tom: desm.tom, frase: desm.frase },
    ...(rioPior ? [{ assunto: "rios" as const, tom: rioPior.tom, frase: `${rioPior.titulo}: ${rioPior.frase.charAt(0).toLowerCase()}${rioPior.frase.slice(1)}` }] : []),
  ].filter((m) => m.tom !== "neutro")

  const piorTom = (...t: Tom[]) => t.reduce((a, b) => (PESO[b] < PESO[a] ? b : a), "neutro" as Tom)

  const abertura: Cena = {
    id: "abertura",
    titulo: `${d.regiao.nome} agora`,
    tom: piorTom(...manchetes.map((m) => m.tom)),
    frase: ultimas24h(d, hoje).frase,
    fonte: null,
    linhas: manchetes.map((m) => ({ tom: m.tom, titulo: NOME_ASSUNTO[m.assunto], frase: m.frase })),
    enquadrar: regiao,
    segundos: SEGUNDOS_ABERTURA,
  }

  const cenas: Cena[] = []

  // a cena da chuva vale o ano inteiro: na seca, "não chove e não vai chover" também é o que se quer saber
  const horas = proximasHoras(d.previsao?.horas, hoje)
  cenas.push({
    id: "tempo",
    titulo: "Chuva e previsão",
    tom: piorTom(chuva.tom, prev.tom, horas?.tom ?? "neutro"),
    frase: chuva.frase,
    // numa linha só: a barra não tem espaço para duas
    fonte: `${d.clima.length ? "Weather Underground" : "Modelo do tempo"}, Open-Meteo e satélite GOES (NOAA, pela NASA)`,
    linhas: (d.previsao?.dias ?? []).filter((x) => diasAtras(x.data, hoje) <= 0).slice(0, 4).map((x) => linhaDoDia(x, hoje)),
    enquadrar: regiao,
    segundos: SEGUNDOS_TEMPO,
  })

  // a cena dos focos vale o ano inteiro, como a da chuva (pedido: "devemos mostrar mesmo se os focos forem 0"): "nenhum foco no
  // mês" também é o que se quer saber. Sem foco ela é curta, só o zero e o mês vazio
  const c = contarFocos(d.focos, hoje)
  {
    const doMes = d.focos.filter((f) => diasAtras(f.data, hoje) <= DIAS_FOCOS)
    const daSemana = d.focos.filter((f) => diasAtras(f.data, hoje) <= 7)
    const comCar = (daSemana.length ? daSemana : d.focos).filter((f) => f.codImovel).length
    // a visão dos 30 dias enquadra os focos e os imóveis inteiros; depois o mapa aproxima um imóvel de cada vez, os de mais focos
    const daVez = focosPorImovel(d.focos, d.imoveis ?? [], hoje).imoveis.slice(0, MAX_IMOVEIS_CENA).map((g) => g.imovel)
    const visao = unirCaixas([caixaDosPontos(doMes.map((f) => [f.lon, f.lat])), ...daVez.map((i) => i.bbox)]) ?? regiao
    const passos = passosPorImovel(visao, daVez)
    cenas.push({
      id: "focos",
      titulo: "Focos de calor",
      tom: focos.tom,
      frase: focos.frase,
      fonte: "Satélites da NASA (FIRMS)",
      linhas: [
        ...(focos.apoio ? [{ tom: "neutro" as Tom, titulo: "Contexto", frase: focos.apoio }] : []),
        ...(comCar ? [{ tom: "neutro" as Tom, titulo: "Imóveis", frase: `${plural(comCar, "foco caiu", "focos caíram")} dentro de imóvel rural do CAR` }] : []),
      ],
      enquadrar: visao,
      segundos: passos ? passos.reduce((s, p) => s + p.segundos, 0) : c.mes > 0 ? SEGUNDOS_CENA : SEGUNDOS_SEM_FOCOS,
      passos,
    })
  }

  // a cena do desmatamento vale o ano inteiro, como a dos focos (pedido: "vamos fazer o mesmo pra desmatamento dos últimos 30
  // dias"): a visão do mês e um imóvel de cada vez; sem alerta no mês, curta, só o zero
  {
    const maior = desm.recentes.reduce<AlertaTela | null>((m, a) => (!m || a.ha > m.ha ? a : m), null)
    const daVez = alertasPorImovel(d.alertas, d.imoveis ?? [], hoje).imoveis.slice(0, MAX_IMOVEIS_CENA).map((g) => g.imovel)
    const visao = unirCaixas([caixaDosPontos(desm.recentes.map((a) => a.centro)), ...daVez.map((i) => i.bbox)]) ?? regiao
    const passos = passosPorImovel(visao, daVez)
    cenas.push({
      id: "desmatamento",
      titulo: "Desmatamento",
      tom: desm.tom,
      frase: desm.frase,
      fonte: "Alertas do MapBiomas",
      linhas: [
        ...(desm.apoio ? [{ tom: "neutro" as Tom, titulo: "Área", frase: desm.apoio }] : []),
        ...(maior ? [{ tom: "neutro" as Tom, titulo: "Maior alerta", frase: `${ha(maior.ha)}, detectado ${quando(maior.data, hoje)}` }] : []),
      ],
      enquadrar: visao,
      segundos: passos ? passos.reduce((s, p) => s + p.segundos, 0) : desm.recentes.length > 0 ? SEGUNDOS_CENA : SEGUNDOS_SEM_FOCOS,
      passos,
    })
  }

  // os rios (pedido: "uma visão tipo o zoom do desmatamento: status do Miranda, do Formoso, com o que tiver de dados"): a visão do
  // município com todos os pontos, depois o mapa aproxima o trecho de cada rio onde se mede. Aparece com uma medida de agora
  if (pontosRio.some((p) => p.estado.recente)) {
    // o ponto sem medida de agora (a Ponte do Cure sem coleta há meses) não ganha a vez no mapa: o painel diz desde quando
    const comPonto = pontosRio.filter((p) => p.ponto && p.estado.recente)
    const passos: PassoCena[] = [
      { imovel: null, enquadrar: regiao, segundos: SEGUNDOS_PASSO.visao },
      ...comPonto.map((p) => ({ imovel: p.id, enquadrar: caixaDoPonto(p.ponto!), segundos: SEGUNDOS_PASSO.rio })),
    ]
    cenas.push({
      id: "rios",
      titulo: "Rios",
      tom: rioPior?.tom ?? "neutro",
      frase: rioPior ? `${rioPior.titulo}: ${rioPior.frase.charAt(0).toLowerCase()}${rioPior.frase.slice(1)}` : "Sem medida recente",
      fonte: pontosRio.some((p) => p.telemetria) ? "Telemetria da ANA e coletas de campo" : "Coletas de campo",
      linhas: pontosRio.map((p) => ({ tom: p.estado.tom, titulo: p.titulo, frase: p.estado.frase, apoio: p.estado.apoio })),
      enquadrar: regiao,
      segundos: passos.length > 1 ? passos.reduce((s, p) => s + p.segundos, 0) : SEGUNDOS_CENA,
      passos: passos.length > 1 ? passos : undefined,
    })
  }

  // onde a terra chega ao rio (a fase 2 do turvamento): depois dos rios de agora, as margens que pedem mata, fazenda por fazenda
  const margens = cenaDasMargens(d.margens, regiao)
  if (margens) cenas.push(margens)

  cenas.push(...cenasDasAcoes(d.acoes))

  // ordem fixa, a mesma em toda volta (pedido: "a ordem é agora, chuva, desmatamento e focos de calor"); os rios por último.
  // A gravidade não reordena: quem olha a TV sabe o que vem depois, e o tom já diz o que é grave. As ações para o secretário
  // fecham a volta: depois de ver o município, o que fazer
  const ordenadas = ORDEM_DAS_CENAS.flatMap((id) => cenas.filter((c) => c.id === id))
  return { manchetes, cenas: [abertura, ...ordenadas] }
}

/** a ordem das cenas depois da abertura ("agora") */
export const ORDEM_DAS_CENAS = ["tempo", "desmatamento", "focos", "rios", "margens", "acoes"] as const

/** até quando o dado da tela vale: passado isso, a tela diz que está desatualizada em vez de mostrar o velho como se fosse de agora */
export const MINUTOS_VALIDADE = 60

export function desatualizado(geradoEm: string, agora: Date = new Date()): boolean {
  return agora.getTime() - new Date(geradoEm).getTime() > MINUTOS_VALIDADE * 60_000
}

