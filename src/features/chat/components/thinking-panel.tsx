import * as React from 'react'
import { Atom, ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CompletedThinking, ThinkingStep } from '../hooks/use-chat'

interface ThinkingPanelProps {
  /** Các bước đang chạy (streaming) hoặc đã hoàn tất */
  steps: ThinkingStep[]
  /** Panel đang chạy: step cuối có spinner; false = đã xong, hiện tổng thời gian */
  active: boolean
  /** Thời gian tổng (hoàn tất) */
  durationMs?: number
  className?: string
}

function formatDuration(durationMs: number): string {
  const seconds = Math.max(1, Math.round(durationMs / 1000))
  if (seconds < 60) return `${seconds} giây`
  const minutes = Math.floor(seconds / 60)
  return `${minutes} phút ${seconds % 60} giây`
}

/** Mục con bấm sổ được: hiện tiêu đề gọn, mở ra xem nội dung đầy đủ (kiểu tool call). */
function DetailItemRow({ item }: { item: { title: string; body: string } }) {
  const [open, setOpen] = React.useState(false)
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="text-muted-foreground/80 hover:text-muted-foreground flex w-full items-start gap-1 text-left transition-colors"
        aria-expanded={open}
      >
        <ChevronRight
          className={cn(
            'mt-0.5 size-3 shrink-0 transition-transform duration-150',
            open && 'rotate-90',
          )}
        />
        <span className="min-w-0 flex-1 break-words">{item.title}</span>
      </button>
      {open && (
        <div className="bg-muted/40 border-border/50 mt-0.5 ml-4 max-h-72 overflow-y-auto rounded-sm border px-2 py-1.5 text-[11px] leading-relaxed break-words whitespace-pre-wrap">
          {item.body}
        </div>
      )}
    </div>
  )
}

/**
 * Panel "thinking" kiểu Claude: mặc định thu gọn, bấm để sổ xuống xem toàn bộ
 * các bước suy nghĩ của Agent mà không tạo thanh cuộn bên trong box tin nhắn.
 */
export function ThinkingPanel({
  steps,
  active,
  durationMs,
  className,
}: ThinkingPanelProps) {
  const [open, setOpen] = React.useState(false)

  // Tự thu gọn khi Agent suy nghĩ xong
  React.useEffect(() => {
    if (!active) {
      setOpen(false)
    }
  }, [active])

  if (steps.length === 0) return null
  const current = steps[steps.length - 1]

  return (
    <div className={cn('mb-1', className)}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="text-muted-foreground/80 hover:text-muted-foreground flex items-center gap-1.5 text-xs italic transition-colors"
        aria-expanded={open}
      >
        {active ? (
          <Loader2 className="text-primary size-3.5 shrink-0 animate-spin" />
        ) : (
          <Atom className="text-primary/80 size-3.5 shrink-0" />
        )}
        <span className="font-medium not-italic">
          {active
            ? (current?.label ?? 'Đang suy nghĩ…')
            : `Đã suy nghĩ trong ${formatDuration(durationMs ?? 0)}`}
        </span>
        <ChevronDown
          className={cn(
            'size-3.5 shrink-0 transition-transform duration-200',
            open && 'rotate-180',
          )}
        />
      </button>

      {open && (
        <div className="border-border/70 text-muted-foreground/85 mt-2.5 ml-1.5 space-y-1.5 border-l-2 pl-3 text-xs leading-relaxed">
          {steps.map((step, index) => {
            const isCurrent = active && index === steps.length - 1
            return (
              <div key={`${step.at}-${index}`}>
                <div className="flex items-start gap-1.5">
                  {isCurrent ? (
                    <Loader2 className="mt-0.5 size-3 shrink-0 animate-spin" />
                  ) : (
                    <span className="mt-1.5 size-1 shrink-0 rounded-full bg-current opacity-50" />
                  )}
                  <span>{step.label}</span>
                </div>
                {step.details && step.details.length > 0 && (
                  <div className="text-muted-foreground/70 mt-0.5 ml-[18px] space-y-0.5">
                    {step.details.map((line, lineIndex) => (
                      <div key={`${step.at}-${index}-${lineIndex}`}>{line}</div>
                    ))}
                  </div>
                )}
                {step.items && step.items.length > 0 && (
                  <div className="text-muted-foreground/75 mt-1 ml-[18px] space-y-0.5">
                    {step.items.map((item, itemIndex) => (
                      <DetailItemRow
                        key={`${step.at}-${index}-${itemIndex}-${item.title}`}
                        item={item}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Wrapper tiện dùng cho trạng thái đã hoàn tất. */
export function CompletedThinkingPanel({
  thinking,
  className,
}: {
  thinking: CompletedThinking
  className?: string
}) {
  return (
    <ThinkingPanel
      steps={thinking.steps}
      active={false}
      durationMs={thinking.durationMs}
      className={className}
    />
  )
}
