"use client"

import { useEffect, useState } from "react"
import { useReducedMotion } from "framer-motion"
import type { Geometry } from "geojson"
import type { Bbox } from "@/lib/tela/boletim"
import { areaDasNuvens, horarioAnterior, type AreaNuvens, type LeituraNuvens } from "@/lib/tela/nuvens"
import { rgbDoToken } from "./cor-token"
import type { PedidoNuvens, RespostaNuvens } from "./nuvens.worker"

// As nuvens das últimas duas horas, sempre prontas. Como fica guardado:
// - quem baixa é a TV, direto da NASA (nada passa pelo nosso servidor, nem conta em cota nossa); quem desenha é o worker;
// - cada imagem é baixada UMA vez e fica na memória da página (um blob) enquanto ela estiver aberta: a animação e cada volta da
//   cena da chuva reusam as mesmas; os ladrilhos crus ficam também no cache do navegador, para a recarga de 6 em 6 horas;
// - a TV prepara tudo em segundo plano assim que abre (a mais nova primeiro, para já ter o que mostrar) e, depois, de 20 em 20
//   minutos busca só a imagem nova e solta a mais velha.
// Peso (correção: "podemos ser menos eloquentes nas atualizações"): ~0,4 MB por imagem (4 ladrilhos); ~2,6 MB na abertura e
// ~1,3 MB por hora depois. A NASA publica de 10 em 10 minutos; de 20 em 20 a nuvem ainda se vê andando.

/** duas horas de imagens, de 20 em 20 minutos */
const QUADROS = 6
const ESPACO_MIN = 20
const RENOVAR_MS = ESPACO_MIN * 60_000
/** a imagem chega à NASA com uns 30 minutos de atraso: procura a partir de 20 minutos atrás, até 2 horas */
const PROCURA_DE = 2
const PROCURA_ATE = 12
/** sem imagem nova há mais que isso, a tela não mostra a nuvem como se fosse de agora */
export const NUVEM_VELHA_MS = 100 * 60_000
/** a NASA publica com uns 30 minutos de atraso; passou de uma hora, o horário não vem mais */
const ATRASO_MAX_MS = 60 * 60_000
/** o espaço entre as imagens, para a conta de "vindo para cá" */
export const ESPACO_NUVENS_MIN = ESPACO_MIN

export interface QuadroNuvens {
  quando: Date
  /** a imagem pronta (blob:) */
  url: string
  leitura: LeituraNuvens
}

export interface Nuvens {
  estado: "carregando" | "pronto" | "sem-imagem"
  /** do mais velho para o mais novo */
  quadros: QuadroNuvens[]
  cantos: AreaNuvens["cantos"] | null
  /** todas as imagens das duas horas chegaram: a animação pode começar */
  completo: boolean
}

export interface RegiaoNuvens {
  bbox: Bbox
  contorno: Geometry | null
  centro: [number, number]
}

const VAZIO: Nuvens = { estado: "carregando", quadros: [], cantos: null, completo: false }

export function useNuvens(regiao: RegiaoNuvens | null): Nuvens {
  const [nuvens, setNuvens] = useState<Nuvens>(VAZIO)
  const chave = regiao ? regiao.bbox.join(",") : null

  useEffect(() => {
    if (!regiao) return
    let vivo = true
    const area = areaDasNuvens(regiao.bbox)
    const worker = new Worker(new URL("./nuvens.worker.ts", import.meta.url))
    const enviar = (p: PedidoNuvens) => worker.postMessage(p)
    enviar({
      tipo: "preparar",
      area,
      contorno: regiao.contorno,
      centro: regiao.centro,
      cores: { agua: rgbDoToken("--color-water"), crit: rgbDoToken("--color-crit"), card: rgbDoToken("--color-card"), grafite: rgbDoToken("--color-foreground") },
    })

    let seq = 0
    const esperando = new Map<number, (r: RespostaNuvens) => void>()
    worker.onmessage = (e: MessageEvent<RespostaNuvens>) => {
      esperando.get(e.data.id)?.(e.data)
      esperando.delete(e.data.id)
    }
    worker.onerror = (e) => console.error("Nuvens: o worker falhou", e)
    const pedir = (quando: Date) =>
      new Promise<RespostaNuvens>((ok) => {
        const id = ++seq
        esperando.set(id, ok)
        enviar({ tipo: "quadro", id, quando: quando.toISOString() })
      })

    let quadros: QuadroNuvens[] = []
    let completo = false
    const publicar = () => {
      if (!vivo) return
      setNuvens({ estado: quadros.length ? "pronto" : "sem-imagem", quadros: [...quadros], cantos: area.cantos, completo })
    }
    const guardar = (quando: Date, r: Extract<RespostaNuvens, { tipo: "quadro" }>) => {
      quadros = [...quadros, { quando, url: URL.createObjectURL(r.imagem), leitura: r.leitura }].sort((a, b) => a.quando.getTime() - b.quando.getTime())
    }
    // só as duas últimas horas ficam; a imagem que sai devolve a memória
    const podar = () => {
      const limite = quadros[quadros.length - 1].quando.getTime() - (QUADROS - 1) * ESPACO_MIN * 60_000
      for (const q of quadros) if (q.quando.getTime() < limite) URL.revokeObjectURL(q.url)
      quadros = quadros.filter((q) => q.quando.getTime() >= limite)
    }

    const comecar = async () => {
      let ultimo: Date | null = null
      for (let p = PROCURA_DE; p <= PROCURA_ATE && vivo && !ultimo; p++) {
        const quando = horarioAnterior(new Date(), p)
        const r = await pedir(quando)
        if (r.tipo === "quadro") {
          guardar(quando, r)
          ultimo = quando
        }
      }
      if (!vivo) return
      if (!ultimo) return publicar()
      publicar()
      // as outras, da mais nova para a mais velha; a que faltar (a NASA pula um horário às vezes) fica de fora
      for (let k = 1; k < QUADROS && vivo; k++) {
        const quando = new Date(ultimo.getTime() - k * ESPACO_MIN * 60_000)
        const r = await pedir(quando)
        if (r.tipo === "quadro") {
          guardar(quando, r)
          publicar()
        }
      }
      completo = true
      publicar()
    }

    const renovar = async () => {
      if (quadros.length === 0) return comecar()
      let proxima = new Date(quadros[quadros.length - 1].quando.getTime() + ESPACO_MIN * 60_000)
      let novas = 0
      while (vivo && proxima.getTime() <= Date.now()) {
        const r = await pedir(proxima)
        // o horário que já devia estar publicado e não está, a NASA pulou: segue para o próximo (senão a TV ficaria presa nele);
        // o que ainda não chegou, ou a falha de conexão, espera a próxima volta
        const pulado = r.tipo === "sem-imagem" && Date.now() - proxima.getTime() > ATRASO_MAX_MS
        if (r.tipo === "quadro") {
          guardar(proxima, r)
          novas++
        } else if (!pulado) break
        proxima = new Date(proxima.getTime() + ESPACO_MIN * 60_000)
      }
      if (novas > 0) {
        podar()
        publicar()
      }
    }

    comecar()
    const relogio = setInterval(renovar, RENOVAR_MS)
    return () => {
      vivo = false
      clearInterval(relogio)
      worker.terminate()
      for (const q of quadros) URL.revokeObjectURL(q.url)
      setNuvens(VAZIO)
    }
    // a região muda pela caixa; o contorno e o centro andam junto com ela
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave])

  return nuvens
}

/** quanto tempo cada imagem fica na animação, e quanto a mais nova fica parada antes de recomeçar */
const QUADRO_MS = 900
const SEGURA_MS = 2500

/**
 * A animação das nuvens: ao entrar na cena, a imagem mais nova (a de agora) primeiro, parada; depois as duas horas passam até
 * ela de novo, e recomeça. Fora da cena, ou com movimento reduzido, fica na mais nova.
 */
export function useQuadroDaAnimacao(total: number, ativo: boolean, completo: boolean): number {
  const reduzir = useReducedMotion()
  const [indice, setIndice] = useState(Math.max(0, total - 1))
  useEffect(() => {
    const ultimo = Math.max(0, total - 1)
    setIndice(ultimo)
    if (!ativo || !completo || total < 2 || reduzir) return
    let k = ultimo
    let espera: ReturnType<typeof setTimeout>
    const passo = () => {
      espera = setTimeout(() => {
        k = (k + 1) % total
        setIndice(k)
        passo()
      }, k === ultimo ? SEGURA_MS : QUADRO_MS)
    }
    passo()
    return () => clearTimeout(espera)
  }, [ativo, completo, total, reduzir])
  return indice
}
