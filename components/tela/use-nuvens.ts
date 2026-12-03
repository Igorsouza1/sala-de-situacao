"use client"

import { useEffect, useState } from "react"
import { useReducedMotion } from "framer-motion"
import type { NuvensTela } from "@/lib/tela/boletim"
import type { LeituraNuvens } from "@/lib/tela/nuvens"

// As nuvens das duas últimas horas na TV. As imagens vêm PRONTAS junto do boletim: a função tela-nuvens-sync do Supabase baixa o
// satélite da NASA, desenha de 20 em 20 minutos e guarda no Storage. A TV não baixa da NASA nem processa imagem (o processador
// da TV é fraco e disputaria com o mapa): só mostra. Cada imagem tem o horário no endereço e nunca muda, então o navegador baixa
// uma vez (~230 KB) e guarda; a animação e cada volta da cena da chuva reusam a mesma.

/** sem imagem nova há mais que isso, a tela não mostra a nuvem como se fosse de agora (a função parou, ou a NASA atrasou) */
export const NUVEM_VELHA_MS = 100 * 60_000

export interface QuadroNuvens {
  quando: Date
  url: string
  leitura: LeituraNuvens
}

export interface Nuvens {
  estado: "carregando" | "pronto" | "sem-imagem"
  /** do mais velho para o mais novo */
  quadros: QuadroNuvens[]
  cantos: NuvensTela["cantos"] | null
}

/** as nuvens que o boletim trouxe; "carregando" enquanto o boletim não chegou */
export function nuvensDoBoletim(n: NuvensTela | null | undefined, carregado: boolean): Nuvens {
  if (!carregado) return { estado: "carregando", quadros: [], cantos: null }
  if (!n || n.quadros.length === 0) return { estado: "sem-imagem", quadros: [], cantos: null }
  return { estado: "pronto", quadros: n.quadros.map((q) => ({ quando: new Date(q.quando), url: q.url, leitura: q.leitura })), cantos: n.cantos }
}

/** quanto tempo cada imagem fica na animação: devagar, para dar tempo de ver a nuvem andar (pedido: "as imagens das nuvens, com calma") */
export const PASSO_NUVENS_MS = 1500

/**
 * A animação das nuvens: quando elas entram no mapa, as duas horas passam UMA vez, da imagem mais velha até a mais nova, e param
 * nela (a de agora, a que a frase do painel descreve). Recomeçar em ciclo fazia o "agora" sumir a cada volta. Fora da vez delas,
 * ou com movimento reduzido, fica na mais nova.
 */
export function useQuadroDaAnimacao(total: number, ativo: boolean): number {
  const reduzir = useReducedMotion()
  const [indice, setIndice] = useState(Math.max(0, total - 1))
  useEffect(() => {
    const ultimo = Math.max(0, total - 1)
    if (!ativo || total < 2 || reduzir) {
      setIndice(ultimo)
      return
    }
    let k = 0
    setIndice(0)
    const t = setInterval(() => {
      k = Math.min(k + 1, ultimo)
      setIndice(k)
      if (k === ultimo) clearInterval(t)
    }, PASSO_NUVENS_MS)
    return () => clearInterval(t)
  }, [ativo, total, reduzir])
  return indice
}
