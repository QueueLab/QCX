export type ToolStatus = 'pending' | 'success' | 'error' | 'unconfigured'
export type ToolStatusCode =
  | 'MISSING_API_KEY'
  | 'MISSING_COLLECTION'
  | 'UNKNOWN_COLLECTION'
  | 'COLLECTION_BOUNDS'
  | 'VALIDATION_ERROR'
  | 'INVALID_REQUEST'
  | 'INVALID_COORDINATES'
  | 'PROVIDER_ERROR'

export interface ToolStatusResult {
  status: ToolStatus
  code?: ToolStatusCode
  message?: string
}
