'use client'

import { Section } from './section'
import { ToolBadge } from './tool-badge'
import { SearchSkeleton } from './search-skeleton'
import { SearchResultsImageSection } from './search-results-image'
import { MemoizedReactMarkdown } from './ui/markdown'
import rehypeExternalLinks from 'rehype-external-links'
import remarkGfm from 'remark-gfm'
import { StreamableValue, useStreamableValue } from 'ai/rsc'
import { cn } from '@/lib/utils'

export type LocationEmbeddingsSectionProps = {
  result?: StreamableValue<string>
  toolName?: 'locationEmbeddingsQuery' | 'legendGeoSearch'
}

export function LocationEmbeddingsSection({ result, toolName = 'locationEmbeddingsQuery' }: LocationEmbeddingsSectionProps) {
  const [data, error, pending] = useStreamableValue(result)

  let latitude: number | undefined
  let longitude: number | undefined
  let images: string[] = []
  let rawResultText = ''
  let hasError = false
  let parsedResultsList: any[] = []
  let isLegendGeo = toolName === 'legendGeoSearch'

  if (data) {
    try {
      const parsedJson = JSON.parse(data)
      isLegendGeo = isLegendGeo || parsedJson.provider === 'Legend Geo' || parsedJson.tenantId === 'Legend Geo'
      latitude = parsedJson.latitude
      longitude = parsedJson.longitude
      if (Array.isArray(parsedJson.images)) {
        images = parsedJson.images
      }

      if (parsedJson.error) {
        hasError = true
        rawResultText = parsedJson.error
      } else {
        const rawRes = parsedJson.results
        if (Array.isArray(rawRes)) {
          parsedResultsList = rawRes
        } else if (rawRes && typeof rawRes === 'object') {
          if (Array.isArray(rawRes.data)) parsedResultsList = rawRes.data
          else if (Array.isArray(rawRes.results)) parsedResultsList = rawRes.results
          else if (Array.isArray(rawRes.items)) parsedResultsList = rawRes.items
          else if (Array.isArray(rawRes.chips)) parsedResultsList = rawRes.chips
        }

        if (parsedResultsList.length > 0) {
          rawResultText = parsedResultsList
            .slice(0, 3)
            .map((item: any, idx: number) => {
              const chipId = item.chip_id || item.chipId || item.id || `Chip #${idx + 1}`
              const collection = item.collection ? String(item.collection) : 'N/A'
              const dt = typeof item.datetime === 'string' ? item.datetime.split('T')[0] : 'N/A'
              const score =
                typeof item.score === 'number' && Number.isFinite(item.score)
                  ? item.score.toFixed(4)
                  : item.score ? String(item.score) : 'N/A'

              const c0 = item.centroid?.coordinates?.[0]
              const c1 = item.centroid?.coordinates?.[1]
              const latStr = typeof c1 === 'number' && Number.isFinite(c1) ? c1.toFixed(4) : c1
              const lngStr = typeof c0 === 'number' && Number.isFinite(c0) ? c0.toFixed(4) : c0
              const coords = c0 !== undefined && c1 !== undefined ? `[${latStr}, ${lngStr}]` : 'N/A'

              return `**${idx + 1}. ${chipId}**  \n• **Collection**: ${collection} | **Date**: ${dt} | **Score**: ${score} | **Centroid**: ${coords}`
            })
            .join('\n\n')
        } else if (parsedJson.formattedResult) {
          rawResultText = parsedJson.formattedResult
        } else {
          rawResultText = 'No location embedding matches found.'
        }
      }
    } catch {
      rawResultText = data
    }
  }

  const pluginName = isLegendGeo ? 'Legend Geo' : 'Location Embeddings'
  const displayToolName = isLegendGeo ? 'legendGeoSearch' : toolName

  if (error) {
    return (
      <div>
        <Section size="sm" className="pt-2 pb-0">
          <ToolBadge tool={displayToolName}>{pluginName} Error</ToolBadge>
        </Section>
        <Section title="Error Details">
          <div className="text-destructive font-mono text-xs bg-destructive/10 p-3 rounded-lg border border-destructive/20">
            {(error as any).message || String(error)}
          </div>
        </Section>
      </div>
    )
  }

  const badgeText =
    latitude !== undefined && longitude !== undefined
      ? `${pluginName} (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`
      : `${pluginName} Search`

  return (
    <div>
      {!pending && data ? (
        <>
          <Section size="sm" className="pt-2 pb-0">
            <ToolBadge tool={displayToolName}>{badgeText}</ToolBadge>
          </Section>

          {images && images.length > 0 && (
            <Section title="Satellite Thumbnails">
              <SearchResultsImageSection
                images={images}
                query={`${pluginName} (${latitude}, ${longitude})`}
              />
            </Section>
          )}

          <Section title={isLegendGeo ? 'Legend Geo Results' : 'Embeddings Results'}>
            <div
              className={cn(
                'overflow-x-auto',
                hasError
                  ? 'text-destructive font-mono text-xs bg-destructive/10 p-3 rounded-lg border border-destructive/20'
                  : ''
              )}
            >
              <MemoizedReactMarkdown
                rehypePlugins={[[rehypeExternalLinks, { target: '_blank' }]]}
                remarkPlugins={[remarkGfm]}
                className="prose-sm prose-neutral prose-a:text-accent-foreground/50"
              >
                {rawResultText}
              </MemoizedReactMarkdown>
            </div>
          </Section>
        </>
      ) : (
        <Section className="pt-2 pb-0">
          <SearchSkeleton />
        </Section>
      )}
    </div>
  )
}
