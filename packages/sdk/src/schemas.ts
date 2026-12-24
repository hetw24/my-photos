import { z } from 'zod'

export const ViewDtoSchema = z.object({
  refKey: z.string().min(1),
})
export type ViewDto = z.infer<typeof ViewDtoSchema>

export const ReactionDtoSchema = z.object({
  refKey: z.string().min(1),
  reaction: z.string().min(1).max(20),
  // Applause arrives in bursts; the client tallies locally and submits once.
  // This bound, not the client's combo cap, is the one that actually holds.
  count: z.coerce.number().int().min(1).max(50).default(1),
})
export type ReactionDto = z.infer<typeof ReactionDtoSchema>

export const AnalysisDtoSchema = z.object({
  refKey: z.string().min(1),
})
export type AnalysisDto = z.infer<typeof AnalysisDtoSchema>
