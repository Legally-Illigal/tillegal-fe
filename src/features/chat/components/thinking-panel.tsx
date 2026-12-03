import * as React from 'react'
import { ChevronDown, Loader2 } from 'lucide-react'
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

/**
 * Panel "thinking" kiểu GPT: hiển thị các bước hệ thống đang làm với chữ mờ,
 * tự thu gọn sau khi hoàn tất, bấm để mở/đóng lại.
 */
export function ThinkingPanel({
  steps,
  active,
  durationMs,
  className,
}: ThinkingPanelProps) {
  const [open, setOpen] = React.useState(active)
  const listRef = React.useRef<HTMLDivElement>(null)

  // Mở lại khi stream bắt đầu, thu gọn khi kết thúc
  React.useEffect(() => {
    setOpen(active)
  }, [active])

  // Cuộn tới step mới nhất khi đang mở
  React.useEffect(() => {
    if (open && active && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [steps.length, open, active])

  if (steps.length === 0) return null
  const current = steps[steps.length - 1]

  return (
    <div className={cn('mb-2', className)}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="text-muted-foreground/80 hover:text-muted-foreground flex items-center gap-1.5 text-xs italic transition-colors"
        aria-expanded={open}
      >
        {active ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <ChevronDown
            className={cn('size-3.5 transition-transform', open && 'rotate-180')}
          />
        )}
        <span>
          {active
            ? (current?.label ?? 'Đang xử lý…')
            : `Đã suy nghĩ trong ${formatDuration(durationMs ?? 0)}`}
        </span>
        {!active && (
          <ChevronDown
            className={cn('size-3 transition-transform', open && 'rotate-180')}
          />
        )}
      </button>

      {open && (
        <div
          ref={listRef}
          className="text-muted-foreground/75 mt-1.5 max-h-48 space-y-1.5 overflow-y-auto pl-4 text-xs italic"
        >
          {steps.map((step, index) => {
            const isCurrent = active && index === steps.length - 1
            return (
              <div key={`${step.at}-${index}`} className="flex items-start gap-1.5">
                {isCurrent ? (
                  <Loader2 className="mt-0.5 size-3 shrink-0 animate-spin" />
                ) : (
                  <span className="mt-1.5 size-1 shrink-0 rounded-full bg-current opacity-50" />
                )}
                <span>{step.label}</span>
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
