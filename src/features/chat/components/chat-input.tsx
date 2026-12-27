import { ArrowUp, Loader2, Square } from 'lucide-react'
import * as React from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

export interface ChatInputProps {
  onSend: (message: string) => void
  isLoading?: boolean
  disabled?: boolean
  placeholder?: string
  className?: string
  /** Dừng luồng SSE đang chạy (hiển thị nút Stop khi đang loading) */
  onStop?: () => void
  isLawyer?: boolean
}

export function ChatInput({
  onSend,
  isLoading = false,
  disabled = false,
  placeholder,
  className,
  onStop,
  isLawyer = false,
}: ChatInputProps) {
  const effectivePlaceholder =
    placeholder ||
    (isLawyer
      ? 'Mô tả vụ việc, yêu cầu tư vấn chuyên sâu hoặc chiến lược tranh tụng...'
      : 'Đặt câu hỏi hoặc mô tả tình huống pháp lý của bạn...')
  const [content, setContent] = React.useState('')
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const isSubmittingRef = React.useRef(false)

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault()
    const trimmed = content.trim()
    if (!trimmed || isLoading || disabled || isSubmittingRef.current) return

    isSubmittingRef.current = true
    onSend(trimmed)
    setContent('')

    // Reset textarea height
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }

    setTimeout(() => {
      isSubmittingRef.current = false
    }, 400)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      // Tránh gửi nhầm khi đang gõ dấu tiếng Việt (IME composing)
      if (e.nativeEvent.isComposing) return
      e.preventDefault()
      handleSubmit()
    }
  }

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setContent(e.target.value)
    // Auto grow textarea
    e.target.style.height = 'auto'
    e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`
  }

  return (
    <div className={cn('mx-auto w-full max-w-4xl px-4', className)}>
      {/* Main Input Box */}
      <form
        onSubmit={handleSubmit}
        className={cn(
          'border-border/80 bg-background focus-within:border-primary/60 focus-within:ring-primary/20 relative rounded-2xl border p-2 shadow-xs transition-all focus-within:ring-2',
        )}
      >
        <Textarea
          ref={textareaRef}
          value={content}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          placeholder={effectivePlaceholder}
          disabled={disabled || isLoading}
          rows={1}
          className="max-h-[160px] min-h-[44px] w-full resize-none border-0 bg-transparent px-2 py-2 text-xs leading-relaxed shadow-none focus-visible:ring-0 sm:text-sm"
        />

        <div className="border-border/40 flex items-center justify-between border-t px-1 pt-1.5">
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground hidden text-[10px] md:inline">
              Nhấn <kbd className="bg-muted rounded px-1 font-mono">Enter</kbd> để gửi,{' '}
              <kbd className="bg-muted rounded px-1 font-mono">Shift + Enter</kbd> để
              xuống dòng
            </span>
          </div>

          {isLoading && onStop ? (
            <Button
              type="button"
              size="icon-sm"
              variant="destructive"
              onClick={onStop}
              className="ml-auto rounded-xl shadow-xs transition-all"
              aria-label="Dừng tạo câu trả lời"
              title="Dừng tạo câu trả lời"
            >
              <Square className="size-3.5 fill-current" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-sm"
              disabled={!content.trim() || isLoading || disabled}
              className="ml-auto rounded-xl shadow-xs transition-all"
              aria-label="Gửi câu hỏi"
            >
              {isLoading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ArrowUp className="size-4" />
              )}
            </Button>
          )}
        </div>
      </form>
    </div>
  )
}
