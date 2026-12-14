import * as React from 'react'
import { cn } from '@/lib/utils'
import type { ConversationMessage } from '../types/chat.types'

export interface ChatCheckpointsProps {
  messages: ConversationMessage[]
  scrollContainerRef: React.RefObject<HTMLDivElement | null>
  className?: string
}

/**
 * Thanh checkpoint nổi bên phải vùng chat (kiểu DeepSeek):
 * mặc định hiển thị các vạch ngắn đại diện từng câu hỏi của người dùng;
 * di chuột hoặc bấm để mở popup danh sách câu hỏi và nhảy nhanh tới tin nhắn tương ứng.
 */
export function ChatCheckpoints({
  messages,
  scrollContainerRef,
  className,
}: ChatCheckpointsProps) {
  const checkpoints = React.useMemo(
    () =>
      Array.isArray(messages)
        ? messages.filter((m) => m && m.role === 'user' && m.id)
        : [],
    [messages],
  )

  const [isOpen, setIsOpen] = React.useState(false)
  const [activeId, setActiveId] = React.useState<string | null>(
    () => checkpoints[checkpoints.length - 1]?.id ?? null,
  )

  // Đồng bộ activeId khi danh sách tin nhắn thay đổi
  React.useEffect(() => {
    if (checkpoints.length === 0) {
      setActiveId(null)
      return
    }
    setActiveId((prev) => {
      if (prev && checkpoints.some((c) => c.id === prev)) return prev
      return checkpoints[checkpoints.length - 1]?.id ?? null
    })
  }, [checkpoints])

  // Theo dõi vị trí cuộn để highlight checkpoint đang xem
  React.useEffect(() => {
    const container = scrollContainerRef.current
    if (!container || checkpoints.length === 0) return

    const updateActive = () => {
      const { scrollTop, clientHeight, scrollHeight } = container
      if (scrollTop + clientHeight >= scrollHeight - 24) {
        setActiveId(checkpoints[checkpoints.length - 1]?.id ?? null)
        return
      }

      const containerTop = container.getBoundingClientRect().top
      const nodes = container.querySelectorAll<HTMLElement>('[data-message-role="user"]')
      let currentId = checkpoints[0]?.id ?? null

      nodes.forEach((node) => {
        const msgId = node.getAttribute('data-message-id')
        if (!msgId) return
        const rect = node.getBoundingClientRect()
        if (rect.top - containerTop <= 96) {
          currentId = msgId
        }
      })

      if (currentId) {
        setActiveId(currentId)
      }
    }

    updateActive()
    container.addEventListener('scroll', updateActive, { passive: true })
    return () => container.removeEventListener('scroll', updateActive)
  }, [checkpoints, scrollContainerRef])

  const handleSelectCheckpoint = (messageId: string) => {
    setActiveId(messageId)
    const container = scrollContainerRef.current
    if (!container) return

    const nodes = container.querySelectorAll<HTMLElement>('[data-message-id]')
    for (const node of nodes) {
      if (node.getAttribute('data-message-id') === messageId) {
        node.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
        break
      }
    }
  }

  if (checkpoints.length === 0) return null

  return (
    <nav
      aria-label="Điều hướng câu hỏi"
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
      className={cn(
        'pointer-events-auto absolute top-1/2 right-3 z-20 hidden -translate-y-1/2 md:flex md:items-center',
        className,
      )}
    >
      {/* Popup danh sách checkpoint khi hover / mở */}
      {isOpen ? (
        <div
          role="list"
          className="border-border/80 bg-popover/95 text-popover-foreground animate-in fade-in-0 zoom-in-95 max-h-72 w-60 overflow-y-auto rounded-xl border p-1.5 shadow-lg backdrop-blur-md duration-150"
        >
          {checkpoints.map((msg) => {
            const isActive = msg.id === activeId
            const totalBranches = msg.branches?.length ?? 0
            const activeBranchIndex = msg.activeBranchIndex ?? 0
            const hasBranches = totalBranches > 1

            return (
              <button
                key={msg.id}
                type="button"
                role="listitem"
                aria-current={isActive ? 'true' : undefined}
                onClick={() => handleSelectCheckpoint(msg.id)}
                className={cn(
                  'group flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors',
                  isActive
                    ? 'bg-primary/10 text-primary font-medium'
                    : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                )}
                title={msg.content}
              >
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  {hasBranches && (
                    <span
                      className={cn(
                        'shrink-0 rounded px-1 py-0.5 text-[10px] leading-none font-medium tabular-nums',
                        isActive
                          ? 'bg-primary/20 text-primary'
                          : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {activeBranchIndex + 1}/{totalBranches}
                    </span>
                  )}
                  <span className="truncate">{msg.content}</span>
                </div>

                <span
                  className={cn(
                    'h-0.5 w-2.5 shrink-0 rounded-full transition-colors',
                    isActive
                      ? 'bg-primary'
                      : 'bg-muted-foreground/30 group-hover:bg-muted-foreground/60',
                  )}
                />
              </button>
            )
          })}
        </div>
      ) : (
        /* Thanh vạch thu gọn bên phải */
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          onFocus={() => setIsOpen(true)}
          aria-label="Mở danh sách checkpoint câu hỏi"
          className="hover:bg-muted/60 flex flex-col items-end gap-2 rounded-lg px-2 py-2.5 transition-colors"
        >
          {checkpoints.map((msg) => {
            const isActive = msg.id === activeId
            return (
              <span
                key={msg.id}
                className={cn(
                  'h-0.5 rounded-full transition-all',
                  isActive ? 'bg-primary w-4' : 'bg-muted-foreground/35 w-2.5',
                )}
              />
            )
          })}
        </button>
      )}
    </nav>
  )
}
