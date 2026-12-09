import { createContext, useContext, type MutableRefObject } from 'react'

export type PlacementCenter = () => { x: number; y: number } | null

export const PlacementContext = createContext<MutableRefObject<PlacementCenter | null> | null>(null)

export function usePlacementContext(): MutableRefObject<PlacementCenter | null> | null {
  return useContext(PlacementContext)
}
