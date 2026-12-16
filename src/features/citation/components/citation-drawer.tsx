import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Info,
  Scale,
  ShieldCheck,
} from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import {
  type CitationItem,
  getCitationDisplayTitle,
  getCitationDocumentNumber,
  getCitationReference,
  getCitationValidityMeta,
} from '../types/citation.types'
import { CitationCard } from './citation-card'

export interface CitationDrawerProps {
  citation: CitationItem | null
  citations?: CitationItem[]
  onSelectCitation?: (citation: CitationItem) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}

function isSameCitation(a: CitationItem, b: CitationItem): boolean {
  if (a.id && b.id) {
    return a.id === b.id
  }
  return a.index === b.index
}

export function CitationDrawer({
  citation,
  citations,
  onSelectCitation,
  open,
  onOpenChange,
}: CitationDrawerProps) {
  const [copied, setCopied] = React.useState(false)
  const [localActiveCitation, setLocalActiveCitation] =
    React.useState<CitationItem | null>(citation)
  const detailTopRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    setLocalActiveCitation(citation)
  }, [citation])

  const allCitations = React.useMemo(() => {
    const base = Array.isArray(citations) && citations.length > 0 ? [...citations] : []
    if (citation && !base.some((item) => isSameCitation(item, citation))) {
      base.push(citation)
    }
    return base.sort((a, b) => a.index - b.index)
  }, [citations, citation])

  const activeCitation = localActiveCitation ?? citation ?? allCitations[0] ?? null

  if (!activeCitation) {
    return null
  }

  const title = getCitationDisplayTitle(activeCitation)
  const documentNumber = getCitationDocumentNumber(activeCitation)
  const reference = getCitationReference(activeCitation)
  const validity = getCitationValidityMeta(activeCitation.validityStatus)

  const handleSelectItem = (item: CitationItem) => {
    setLocalActiveCitation(item)
    onSelectCitation?.(item)
    detailTopRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }

  const handleCopy = async () => {
    const textToCopy = [
      title,
      reference ? `Căn cứ: ${reference}` : '',
      `Hiệu lực: ${validity.label}`,
      activeCitation.citedText ? `Trích đoạn: "${activeCitation.citedText}"` : '',
      activeCitation.sourceUrl ? `Nguồn: ${activeCitation.sourceUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n')

    try {
      await navigator.clipboard.writeText(textToCopy)
      setCopied(true)
      toast.success('Đã sao chép căn cứ điều luật')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Không thể sao chép vào bộ nhớ tạm')
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col justify-between p-0 sm:max-w-lg"
      >
        <div className="flex h-full min-h-0 flex-col">
          <SheetHeader className="border-border/60 shrink-0 border-b p-6">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="bg-primary/5 text-primary border-primary/20 text-[11px] font-semibold"
              >
                Căn cứ trích dẫn [{activeCitation.index}]
              </Badge>
              <Badge
                variant="secondary"
                className={cn(
                  'gap-1 text-[10px] font-normal',
                  validity.tone === 'active' &&
                    'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
                  validity.tone === 'amended' &&
                    'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
                  validity.tone === 'expired' &&
                    'bg-destructive/10 text-destructive dark:bg-destructive/20',
                  validity.tone === 'unknown' && 'bg-muted text-muted-foreground',
                )}
              >
                {validity.tone === 'expired' || validity.tone === 'amended' ? (
                  <AlertTriangle className="size-3" />
                ) : validity.tone === 'unknown' ? (
                  <Info className="size-3" />
                ) : (
                  <ShieldCheck className="size-3" />
                )}
                {validity.label}
              </Badge>
            </div>
            <SheetTitle className="text-foreground text-lg leading-snug font-bold">
              {title}
            </SheetTitle>
            {reference && (
              <SheetDescription className="text-muted-foreground mt-1 flex items-center gap-1.5 text-xs font-medium">
                <Scale className="text-primary size-3.5 shrink-0" />
                <span>{reference}</span>
              </SheetDescription>
            )}
          </SheetHeader>

          {/* Thanh chuyển nhanh giữa các trích dẫn trong cùng phản hồi */}
          {allCitations.length > 1 && (
            <div className="border-border/60 bg-muted/25 shrink-0 border-b px-6 py-2.5">
              <div className="text-muted-foreground mb-1.5 flex items-center justify-between text-[11px] font-medium">
                <span>Trích dẫn trong phản hồi này</span>
                <span className="tabular-nums">{allCitations.length} căn cứ</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {allCitations.map((item) => {
                  const isActive = isSameCitation(item, activeCitation)
                  const itemTitle = getCitationDisplayTitle(item)
                  return (
                    <button
                      key={item.id || `cit-tab-${item.index}`}
                      type="button"
                      onClick={() => handleSelectItem(item)}
                      title={itemTitle}
                      className={cn(
                        'inline-flex max-w-[200px] cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                        isActive
                          ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                          : 'border-border/70 bg-background text-foreground hover:border-primary/40 hover:bg-primary/5',
                      )}
                    >
                      <span className="shrink-0 font-bold">[{item.index}]</span>
                      <span className="truncate">{itemTitle}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <ScrollArea className="min-h-0 flex-1 p-6">
            <div ref={detailTopRef} className="space-y-6">
              {/* Information Grid */}
              <div className="bg-muted/40 border-border/50 grid grid-cols-2 gap-3 rounded-lg border p-3 text-xs">
                <div>
                  <span className="text-muted-foreground block text-[10px] font-semibold uppercase">
                    Số hiệu văn bản
                  </span>
                  <span className="text-foreground font-medium">
                    {documentNumber || 'Đang cập nhật'}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] font-semibold uppercase">
                    Điều khoản căn cứ
                  </span>
                  <span className="text-foreground font-medium">
                    {activeCitation.articleReference || 'Toàn văn bản'}
                  </span>
                </div>
                <div className="border-border/50 col-span-2 border-t pt-2">
                  <span className="text-muted-foreground block text-[10px] font-semibold uppercase">
                    Tình trạng hiệu lực
                  </span>
                  <span className="text-foreground font-medium">{validity.label}</span>
                </div>
              </div>

              {/* Cited text */}
              <div>
                <h4 className="text-muted-foreground mb-2 flex items-center justify-between text-xs font-semibold tracking-wider uppercase">
                  <span>Toàn văn trích đoạn điều luật</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 text-xs"
                    onClick={handleCopy}
                  >
                    {copied ? (
                      <Check className="size-3 text-emerald-600" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                    <span>{copied ? 'Đã chép' : 'Sao chép'}</span>
                  </Button>
                </h4>

                {activeCitation.citedText ? (
                  <div className="border-primary/20 bg-primary/5 text-foreground/90 rounded-lg border p-4 font-sans text-xs leading-relaxed whitespace-pre-wrap">
                    {activeCitation.citedText}
                  </div>
                ) : (
                  <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-center text-xs italic">
                    Trích đoạn chi tiết đang được AI đồng bộ từ cơ sở dữ liệu văn bản gốc.
                  </p>
                )}
              </div>

              {/* Source link */}
              {activeCitation.sourceUrl && (
                <div className="border-border bg-card flex items-center justify-between gap-3 rounded-lg border p-4">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">Cổng tra cứu chính thức</p>
                    <p className="text-muted-foreground truncate text-[11px]">
                      {activeCitation.sourceUrl}
                    </p>
                  </div>
                  <a
                    href={activeCitation.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0"
                  >
                    <Button size="sm" variant="outline" className="gap-1.5 text-xs">
                      Tra cứu gốc
                      <ExternalLink className="size-3" />
                    </Button>
                  </a>
                </div>
              )}

              {/* Disclaimer */}
              <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-[11px] text-amber-900 dark:text-amber-200">
                <Info className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <p className="leading-relaxed">
                  Trích dẫn được trích xuất tự động qua mô hình AI phục vụ đối chiếu tình
                  huống pháp lý. Vui lòng kiểm tra hiệu lực sửa đổi, bổ sung mới nhất tại
                  cơ quan có thẩm quyền.
                </p>
              </div>

              {/* Toàn bộ danh sách căn cứ của đoạn chat */}
              {allCitations.length > 1 && (
                <div className="border-border/60 border-t pt-5">
                  <div className="mb-3 flex items-center justify-between">
                    <div className="text-foreground flex items-center gap-1.5 text-xs font-semibold">
                      <Scale className="text-primary size-3.5" />
                      <span>Tất cả căn cứ pháp lý viện dẫn</span>
                      <Badge
                        variant="secondary"
                        className="h-4 px-1.5 py-0 text-[10px] font-normal"
                      >
                        {allCitations.length}
                      </Badge>
                    </div>
                    <span className="text-muted-foreground text-[10px]">
                      Chọn để xem chi tiết
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {allCitations.map((item) => (
                      <CitationCard
                        key={item.id || `drawer-cit-${item.index}`}
                        citation={item}
                        isActive={isSameCitation(item, activeCitation)}
                        onSelect={handleSelectItem}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </ScrollArea>
        </div>
      </SheetContent>
    </Sheet>
  )
}
