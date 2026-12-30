import {
  AlertCircle,
  Bot,
  HelpCircle,
  Loader2,
  RotateCcw,
  Scale,
  Sparkles,
} from 'lucide-react'
import * as React from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { CitationItem } from '@/features/citation'
import type { ConversationMessage } from '../types/chat.types'
import type { CompletedThinking, StreamingState } from '../hooks/use-chat'
import { ThinkingPanel } from './thinking-panel'
import { MessageItem } from './message-item'

export interface MessageListProps {
  messages: ConversationMessage[]
  isLoading: boolean
  /** Trạng thái luồng SSE hiện tại (hiển thị bubble tiến trình/lỗi) */
  streaming?: StreamingState | null
  /** Bảng thinking của lượt trả lời vừa hoàn tất */
  completedThinking?: CompletedThinking | null
  /** Bản đồ thinking theo từng assistant message ID */
  thinkingByMessageId?: Record<string, CompletedThinking>
  /** Gửi lại câu hỏi sau khi luồng lỗi hoặc khi nhánh hiện tại chưa có phản hồi */
  onRetryStream?: (targetMessage?: ConversationMessage) => void
  onSelectCitation?: (citation: CitationItem, allCitations?: CitationItem[]) => void
  onSelectScenario?: (query: string) => void
  onEditMessage?: (messageId: string, newContent: string) => Promise<void>
  onEditInPlace?: (messageId: string, newContent: string) => Promise<void>
  onSwitchBranch?: (messageId: string, branchIndex: number) => void
  userInitial?: string
  isLawyer?: boolean
}

const DEFAULT_SUGGESTIONS = [
  {
    tag: 'Nhãn hiệu & Sở hữu công nghiệp',
    query:
      'Thủ tục đăng ký nhãn hiệu cho sản phẩm của doanh nghiệp theo Luật Sở hữu trí tuệ?',
  },
  {
    tag: 'Quyền tác giả & Tác phẩm',
    query:
      'Quyền tác giả được bảo hộ như thế nào và thời hạn bảo hộ theo quy định hiện hành?',
  },
  {
    tag: 'Sáng chế & Kiểu dáng',
    query:
      'Điều kiện bảo hộ sáng chế và thủ tục nộp đơn đăng ký sáng chế tại Cục Sở hữu trí tuệ?',
  },
  {
    tag: 'Xâm phạm & Xử phạt',
    query:
      'Mức xử phạt hành chính đối với hành vi xâm phạm quyền sở hữu trí tuệ là bao nhiêu?',
  },
]

const LAWYER_SUGGESTIONS = [
  {
    tag: 'Tranh chấp Nhãn hiệu',
    query:
      'Chiến lược giải quyết tranh chấp xâm phạm quyền nhãn hiệu và căn cứ xác định mức bồi thường thiệt hại?',
  },
  {
    tag: 'Bảo hộ Quốc tế (PCT/Madrid)',
    query:
      'Chiến lược đăng ký bảo hộ sáng chế và nhãn hiệu quốc tế theo Hiệp định PCT và Madrid cho doanh nghiệp Việt Nam?',
  },
  {
    tag: 'Chuyển giao & Cấp phép',
    query:
      'Thẩm định rủi ro pháp lý của hợp đồng chuyển giao quyền sử dụng sáng chế và biện pháp bảo đảm quyền lợi bên cấp phép?',
  },
  {
    tag: 'Hàng giả & Trách nhiệm hình sự',
    query:
      'Đánh giá cấu thành tội phạm sản xuất, buôn bán hàng giả nhãn hiệu chế tác và chứng cứ khởi kiện vụ án hình sự?',
  },
]

export function MessageList({
  messages,
  isLoading,
  streaming,
  completedThinking,
  thinkingByMessageId,
  onRetryStream,
  onSelectCitation,
  onSelectScenario,
  onEditMessage,
  onEditInPlace,
  onSwitchBranch,
  userInitial,
  isLawyer = false,
}: MessageListProps) {
  const bottomRef = React.useRef<HTMLDivElement>(null)

  const safeMessages = React.useMemo(() => {
    if (!Array.isArray(messages)) return []
    return messages.filter((m): m is ConversationMessage =>
      Boolean(m && typeof m === 'object' && m.id),
    )
  }, [messages])

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' })
  }, [safeMessages, isLoading, streaming])

  const lastAssistantId = React.useMemo(() => {
    for (let i = safeMessages.length - 1; i >= 0; i -= 1) {
      if (safeMessages[i]?.role === 'assistant') {
        return safeMessages[i]?.id ?? null
      }
    }
    return null
  }, [safeMessages])

  const completedThinkingTargetExists = React.useMemo(() => {
    if (!completedThinking?.messageId) return false
    const targetId = completedThinking.messageId.toLowerCase()
    return safeMessages.some(
      (m) => m.role === 'assistant' && m.id.toLowerCase() === targetId,
    )
  }, [completedThinking, safeMessages])

  const suggestions = isLawyer ? LAWYER_SUGGESTIONS : DEFAULT_SUGGESTIONS

  if (safeMessages.length === 0 && !isLoading) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-4 text-center sm:p-8">
        <div className="bg-primary/10 border-primary/20 mb-4 flex size-14 items-center justify-center rounded-2xl border shadow-xs">
          <Scale className="text-primary size-7" />
        </div>

        {isLawyer && (
          <Badge
            variant="outline"
            className="border-primary/40 bg-primary/10 text-primary mb-2.5 px-2.5 py-0.5 text-xs font-medium"
          >
            Chế độ Phân tích Chuyên sâu dành cho Luật sư
          </Badge>
        )}

        <h3 className="text-foreground text-xl font-bold tracking-tight sm:text-2xl">
          {isLawyer
            ? 'Trợ lý AI Pháp luật Đa Tác tử (Multi-Agent)'
            : 'Trợ lý AI Pháp luật Việt Nam'}
        </h3>
        <p className="text-muted-foreground mt-2 max-w-md text-xs leading-relaxed sm:text-sm">
          {isLawyer
            ? 'Hệ thống phối hợp nhiều tác tử AI chuyên trách: rà soát quy định, đối chiếu tiền lệ, bóc tách rủi ro đa chiều và hỗ trợ xây dựng luận cứ pháp lý vững chắc.'
            : 'Tra cứu quy định, giải đáp tình huống và đối chiếu điều khoản văn bản quy phạm pháp luật minh bạch, chính xác.'}
        </p>

        <div className="mt-8 w-full max-w-2xl">
          <div className="text-muted-foreground mb-3 flex items-center justify-center gap-1.5 text-xs font-medium">
            <Sparkles className="text-primary size-3.5" />
            <span>
              {isLawyer
                ? 'Tình huống chuyên sâu đề xuất cho Luật sư:'
                : 'Tình huống gợi ý phổ biến:'}
            </span>
          </div>

          <div className="grid gap-2.5 text-left sm:grid-cols-2">
            {suggestions.map((item, idx) => (
              <Card
                key={idx}
                onClick={() => onSelectScenario?.(item.query)}
                className="group border-border/70 hover:border-primary/50 bg-card cursor-pointer transition-all hover:shadow-xs"
              >
                <CardContent className="flex h-full flex-col justify-between p-3.5">
                  <div>
                    <Badge variant="secondary" className="mb-1.5 text-[10px] font-normal">
                      {item.tag}
                    </Badge>
                    <p className="text-foreground group-hover:text-primary text-xs leading-snug font-medium transition-colors">
                      {item.query}
                    </p>
                  </div>
                  <div className="text-muted-foreground group-hover:text-primary mt-2 flex items-center gap-1 text-[11px]">
                    <HelpCircle className="size-3" />
                    <span>Hỏi tình huống này</span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 space-y-2 p-4 sm:p-6 md:pr-12">
      {safeMessages.map((message) => {
        const messageThinking =
          message.role === 'assistant'
            ? (thinkingByMessageId?.[message.id] ??
              thinkingByMessageId?.[message.id.toLowerCase()] ??
              (completedThinking &&
              (completedThinking.messageId?.toLowerCase() === message.id.toLowerCase() ||
                (!completedThinkingTargetExists && message.id === lastAssistantId))
                ? completedThinking
                : null))
            : null

        return (
          <MessageItem
            key={message.id}
            message={message}
            thinking={messageThinking}
            onSelectCitation={onSelectCitation}
            onEditMessage={onEditMessage}
            onEditInPlace={onEditInPlace}
            onSwitchBranch={onSwitchBranch}
            userInitial={userInitial}
            isLawyer={isLawyer}
          />
        )
      })}

      {/* Streaming assistant bubble: tiến trình SSE / lỗi / đã dừng */}
      {streaming && (
        <div className="flex w-full gap-3 py-4">
          <div className="ring-border bg-card text-foreground flex size-8 shrink-0 items-center justify-center rounded-full shadow-xs ring-1">
            {isLawyer ? (
              <Sparkles className="text-primary size-4 animate-pulse" />
            ) : (
              <Bot className="text-primary size-4 animate-pulse" />
            )}
          </div>

          <div className="flex max-w-[88%] flex-col gap-1.5 sm:max-w-[80%]">
            <div className="text-muted-foreground flex items-center gap-2 px-1 text-[11px]">
              <span className="text-primary font-semibold">
                {isLawyer ? 'Hệ thống Multi-Agent Luật sư' : 'Trợ lý Tillegal AI'}
              </span>
              <span>
                •{' '}
                {streaming.status === 'connecting'
                  ? 'Đang kết nối...'
                  : streaming.status === 'streaming'
                    ? 'Đang xử lý...'
                    : streaming.status === 'error'
                      ? 'Đã xảy ra lỗi'
                      : 'Đã dừng'}
              </span>
            </div>

            <div className="border-border/80 bg-card rounded-2xl rounded-tl-xs border p-4 shadow-xs">
              {streaming.status === 'error' ? (
                <div className="space-y-2">
                  <div className="text-destructive flex items-start gap-2 text-xs font-medium">
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{streaming.error || 'Không thể nhận phản hồi từ máy chủ'}</span>
                  </div>
                  {onRetryStream && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => onRetryStream()}
                      className="h-7 gap-1.5 px-2.5 text-xs"
                    >
                      <RotateCcw className="size-3" />
                      Thử lại
                    </Button>
                  )}
                </div>
              ) : streaming.status === 'stopped' ? (
                <div className="text-muted-foreground flex items-center gap-2 text-xs font-medium">
                  <span className="inline-block size-2 rounded-full bg-zinc-400" />
                  <span>Đã dừng. Không có phản hồi nào được lưu.</span>
                </div>
              ) : streaming.steps.length === 0 ? (
                <div className="text-foreground flex items-center gap-2 text-xs font-medium">
                  <Loader2 className="text-primary size-4 animate-spin" />
                  <span>
                    {isLawyer
                      ? 'Đang điều phối các Agent chuyên trách phân tích vụ việc...'
                      : 'Đang xử lý câu hỏi...'}
                  </span>
                </div>
              ) : (
                <ThinkingPanel steps={streaming.steps} active />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bubble báo lỗi & thử lại khi nhánh đang xem kết thúc bằng tin nhắn user chưa có phản hồi */}
      {!streaming &&
        !isLoading &&
        safeMessages.length > 0 &&
        safeMessages[safeMessages.length - 1]?.role === 'user' && (
          <div className="flex w-full gap-3 py-4">
            <div className="ring-border bg-card text-foreground flex size-8 shrink-0 items-center justify-center rounded-full shadow-xs ring-1">
              {isLawyer ? (
                <Sparkles className="text-primary size-4" />
              ) : (
                <Bot className="text-primary size-4" />
              )}
            </div>

            <div className="flex max-w-[88%] flex-col gap-1.5 sm:max-w-[80%]">
              <div className="text-muted-foreground flex items-center gap-2 px-1 text-[11px]">
                <span className="text-primary font-semibold">
                  {isLawyer ? 'Hệ thống Multi-Agent Luật sư' : 'Trợ lý Tillegal AI'}
                </span>
                <span>• Đã xảy ra lỗi</span>
              </div>

              <div className="border-border/80 bg-card space-y-2 rounded-2xl rounded-tl-xs border p-4 shadow-xs">
                <div className="text-destructive flex items-start gap-2 text-xs font-medium">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>Không thể nhận phản hồi từ máy chủ cho câu hỏi này.</span>
                </div>
                {onRetryStream && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => onRetryStream(safeMessages[safeMessages.length - 1])}
                    className="h-7 gap-1.5 px-2.5 text-xs"
                  >
                    <RotateCcw className="size-3" />
                    Thử lại
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

      {/* Typing / Loading indicator */}
      {isLoading && !streaming && (
        <div className="flex w-full gap-3 py-4">
          <div className="ring-border bg-card text-foreground flex size-8 shrink-0 items-center justify-center rounded-full shadow-xs ring-1">
            {isLawyer ? (
              <Sparkles className="text-primary size-4 animate-spin" />
            ) : (
              <Bot className="text-primary size-4 animate-pulse" />
            )}
          </div>

          <div className="flex max-w-[88%] flex-col gap-1.5 sm:max-w-[80%]">
            <div className="text-muted-foreground flex items-center gap-2 px-1 text-[11px]">
              <span className="text-primary font-semibold">
                {isLawyer ? 'Hệ thống Multi-Agent Luật sư' : 'Trợ lý Tillegal AI'}
              </span>
              <span>
                • {isLawyer ? 'Đang điều phối quy trình đa tác tử...' : 'Đang xử lý...'}
              </span>
            </div>

            <div className="border-border/80 bg-card space-y-2.5 rounded-2xl rounded-tl-xs border p-4 shadow-xs">
              <div className="text-foreground flex items-center gap-2 text-xs font-medium">
                <Loader2 className="text-primary size-4 animate-spin" />
                <span>
                  {isLawyer
                    ? 'Đang điều phối các Agent chuyên trách phân tích vụ việc...'
                    : 'Đang tra cứu cơ sở dữ liệu luật & phân tích căn cứ điều khoản...'}
                </span>
              </div>

              {isLawyer && (
                <div className="border-border/50 text-muted-foreground grid gap-1.5 border-t pt-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="inline-block size-1.5 animate-pulse rounded-full bg-emerald-500" />
                    <span>
                      Agent 1: Rà soát & truy xuất văn bản quy phạm pháp luật liên quan
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-block size-1.5 animate-pulse rounded-full bg-blue-500" />
                    <span>
                      Agent 2: Phân tích đa chiều, phản biện rủi ro & tình huống áp dụng
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-block size-1.5 animate-pulse rounded-full bg-purple-500" />
                    <span>
                      Agent Tổng hợp: Kiểm chứng trích dẫn & hoàn thiện bản tư vấn chuyên
                      sâu
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div ref={bottomRef} className="h-1" />
    </div>
  )
}
