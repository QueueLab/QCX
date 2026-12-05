import type { ToolStatusResult } from './tool-status'

export type ActionTraceStatus = 'active' | 'complete' | 'error'

export interface ActionTraceStep {
  id: string
  label: string
  detail?: string
  status: ActionTraceStatus
  toolStatus?: ToolStatusResult
}

export interface ActionTrace {
  steps: ActionTraceStep[]
  completed: boolean
  hasError?: boolean
}

export type ActionTraceEvent =
  | { type: 'tool-start'; toolCallId: string; toolName: string }
  | { type: 'tool-complete'; toolCallId: string; toolStatus?: ToolStatusResult }
  | { type: 'response-start' }
