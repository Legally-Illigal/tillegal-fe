import * as React from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/features/auth'
import type { CitationItem } from '@/features/citation'
import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { ApiError } from '@/lib/api/types'
import {
  chatApi,
  askQuestionStream,
  generateAssistantReply,
  normalizeMessage,
} from '../api/chat-api'
import type { ChatStreamDone } from '../api/chat-api'
import type {
  AttachmentUploadTask,
  Conversation,
  ConversationAttachment,
  ConversationMessage,
} from '../types/chat.types'
import {
  formatAttachmentErrorMessage,
  getAttachmentStatusMeta,
  validateAttachmentFile,
} from '../utils/attachment-helpers'
import { isLawyerUser } from '../utils/workflow-helpers'
import { buildMessageThread } from '../utils/message-tree'

export interface ThinkingStep {
  stage: string
  label: string
  /** Thời điểm nhận event (epoch ms) */
  at: number
}

export interface CompletedThinking {
  messageId?: string
  steps: ThinkingStep[]
  durationMs: number
}

export interface StreamingState {
  /** connecting: chưa nhận event nào; streaming: đang chạy workflow */
  status: 'connecting' | 'streaming' | 'error' | 'stopped'
  /** Nhãn tiến trình hiện tại từ event `status` (ví dụ "Đang tra cứu văn bản...") */
  label: string | null
  /** Thông báo lỗi khi status === 'error' */
  error: string | null
  /** Các bước hệ thống đã thực hiện / đang thực hiện (panel thinking) */
  steps: ThinkingStep[]
}

export interface UseChatReturn {
  conversations: Conversation[]
  activeConversationId: string | null
  activeConversation: Conversation | undefined
  messages: ConversationMessage[]
  attachments: ConversationAttachment[]
  isAttachmentsLoading: boolean
  uploadTasks: AttachmentUploadTask[]
  isUploadingAttachment: boolean
  deletingAttachmentIds: string[]
  downloadingAttachmentId: string | null
  isLoading: boolean
  error: string | null
  isLawyer: boolean
  workflowMode: 'single_agent' | 'multi_agent'
  selectedCitation: CitationItem | null
  selectedMessageCitations: CitationItem[]
  isCitationDrawerOpen: boolean
  setIsCitationDrawerOpen: (open: boolean) => void
  selectCitation: (citation: CitationItem, messageCitations?: CitationItem[]) => void
  sendMessage: (content: string) => Promise<void>
  /** Trạng thái luồng SSE hiện tại (null khi không streaming) */
  streaming: StreamingState | null
  /** Bảng thinking của lượt trả lời vừa hoàn tất (hiển thị thu gọn) */
  completedThinking: CompletedThinking | null
  /** Bản đồ thinking theo từng assistant message ID trong phiên hiện tại */
  thinkingByMessageId: Record<string, CompletedThinking>
  /** Dừng luồng SSE đang chạy */
  stopStreaming: () => void
  /** Gửi lại câu hỏi gần nhất (hoặc tin nhắn user chưa có phản hồi) sau khi lỗi */
  retryLastMessage: (targetMessage?: ConversationMessage) => void
  createNewChat: () => void
  selectConversation: (id: string) => Promise<void>
  deleteConversation: (id: string) => Promise<void>
  updateConversationTitle: (id: string, newTitle: string) => Promise<void>
  editMessage: (messageId: string, newContent: string) => Promise<void>
  editMessageInPlace: (messageId: string, newContent: string) => Promise<void>
  deleteMessage: (messageId: string) => Promise<void>
  switchMessageBranch: (messageId: string, branchIndex: number) => void
  forkConversation: (
    fromMessageId?: string | null,
    newPrompt?: string | null,
    newTitle?: string | null,
  ) => Promise<void>
  uploadAttachments: (files: FileList | File[]) => Promise<void>
  refreshAttachments: () => Promise<void>
  refreshAttachmentDetail: (
    attachmentId: string,
  ) => Promise<ConversationAttachment | null>
  deleteAttachment: (attachmentId: string) => Promise<void>
  downloadAttachment: (attachment: ConversationAttachment) => Promise<void>
  dismissUploadTask: (tempId: string) => void
  clearFailedUploadTasks: () => void
}

/**
 * Loại bỏ các tin nhắn trùng ID hoặc tin nhắn tạm (temp-) bị trùng với tin nhắn thật từ máy chủ
 */
export function deduplicateMessages(list: ConversationMessage[]): ConversationMessage[] {
  const seenIds = new Set<string>()
  const result: ConversationMessage[] = []

  // Tập hợp nội dung của các tin nhắn user thật đã có ID chính thức từ server
  const realUserContent = new Set<string>()
  for (const m of list) {
    if (m?.id && !m.id.startsWith('temp-') && m.role === 'user') {
      realUserContent.add(m.content.trim())
    }
  }

  const seenTempUserContent = new Set<string>()

  for (const msg of list) {
    if (!msg || !msg.id) continue

    if (seenIds.has(msg.id)) continue

    // Loại bỏ tin nhắn tạm thời nếu tin nhắn chính thức hoặc tin nhắn tạm cùng nội dung đã có mặt
    if (msg.id.startsWith('temp-') && msg.role === 'user') {
      const normalized = msg.content.trim()
      if (realUserContent.has(normalized) || seenTempUserContent.has(normalized)) {
        continue
      }
      seenTempUserContent.add(normalized)
    }

    seenIds.add(msg.id)
    result.push(msg)
  }

  return result
}

const THINKING_STORAGE_PREFIX = 'tillegal_thinking_by_message_'
const MAX_STORED_THINKING_ENTRIES = 50
const BRANCH_ORDER_STORAGE_PREFIX = 'tillegal_branch_order_'
const MAX_STORED_BRANCH_ORDER_ENTRIES = 100
const REPLACED_IDS_STORAGE_PREFIX = 'tillegal_replaced_message_ids_'
const MAX_STORED_REPLACED_IDS = 200

function loadStoredReplacedIds(userId?: string | null): Set<string> {
  try {
    const key = `${REPLACED_IDS_STORAGE_PREFIX}${userId || 'guest'}`
    const raw = localStorage.getItem(key)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? new Set(parsed.filter((id): id is string => typeof id === 'string'))
      : new Set()
  } catch {
    return new Set()
  }
}

function saveStoredReplacedIds(
  userId: string | null | undefined,
  ids: Set<string>,
): void {
  try {
    const key = `${REPLACED_IDS_STORAGE_PREFIX}${userId || 'guest'}`
    const arr = Array.from(ids)
    const trimmed =
      arr.length > MAX_STORED_REPLACED_IDS ? arr.slice(-MAX_STORED_REPLACED_IDS) : arr
    localStorage.setItem(key, JSON.stringify(trimmed))
  } catch {
    // Bỏ qua lỗi quota hoặc môi trường không có localStorage
  }
}

function loadStoredBranchOrder(userId?: string | null): Record<string, string> {
  try {
    const key = `${BRANCH_ORDER_STORAGE_PREFIX}${userId || 'guest'}`
    const raw = localStorage.getItem(key)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {}
  } catch {
    return {}
  }
}

function saveStoredBranchOrder(
  userId: string | null | undefined,
  map: Record<string, string>,
): void {
  try {
    const key = `${BRANCH_ORDER_STORAGE_PREFIX}${userId || 'guest'}`
    const entries = Object.entries(map)
    const trimmed =
      entries.length > MAX_STORED_BRANCH_ORDER_ENTRIES
        ? Object.fromEntries(entries.slice(-MAX_STORED_BRANCH_ORDER_ENTRIES))
        : map
    localStorage.setItem(key, JSON.stringify(trimmed))
  } catch {
    // Bỏ qua lỗi quota hoặc môi trường không có localStorage
  }
}

function loadStoredThinking(userId?: string | null): Record<string, CompletedThinking> {
  try {
    const key = `${THINKING_STORAGE_PREFIX}${userId || 'guest'}`
    const raw = localStorage.getItem(key)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, CompletedThinking>)
      : {}
  } catch {
    return {}
  }
}

function saveStoredThinking(
  userId: string | null | undefined,
  map: Record<string, CompletedThinking>,
): void {
  try {
    const key = `${THINKING_STORAGE_PREFIX}${userId || 'guest'}`
    const entries = Object.entries(map)
    const trimmed =
      entries.length > MAX_STORED_THINKING_ENTRIES
        ? Object.fromEntries(entries.slice(-MAX_STORED_THINKING_ENTRIES))
        : map
    localStorage.setItem(key, JSON.stringify(trimmed))
  } catch {
    // Bỏ qua lỗi quota hoặc môi trường không có localStorage
  }
}

export function useChat(initialConversationId?: string | null): UseChatReturn {
  const { user } = useAuth()
  const userId = user?.id
  const isLawyer = React.useMemo(() => isLawyerUser(user), [user])
  const workflowMode = isLawyer ? 'multi_agent' : 'single_agent'

  const isSendingRef = React.useRef(false)
  const skipFetchForConvIdRef = React.useRef<string | null>(null)

  const [conversations, setConversations] = React.useState<Conversation[]>(() =>
    chatApi.getLocalConversations(userId),
  )
  const [activeConversationId, setActiveConversationId] = React.useState<string | null>(
    initialConversationId ?? null,
  )
  const [messages, setMessages] = React.useState<ConversationMessage[]>([])
  const [attachments, setAttachments] = React.useState<ConversationAttachment[]>([])
  const [isAttachmentsLoading, setIsAttachmentsLoading] = React.useState(false)
  const [uploadTasks, setUploadTasks] = React.useState<AttachmentUploadTask[]>([])
  const [deletingAttachmentIds, setDeletingAttachmentIds] = React.useState<string[]>([])
  const [downloadingAttachmentId, setDownloadingAttachmentId] = React.useState<
    string | null
  >(null)
  const [isLoading, setIsLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  // Trạng thái luồng SSE khi gửi câu hỏi (null = không streaming)
  const [streaming, setStreaming] = React.useState<StreamingState | null>(null)
  // Bảng thinking của lượt vừa xong (hiển thị thu gọn tới khi hỏi câu mới)
  const [completedThinking, setCompletedThinking] =
    React.useState<CompletedThinking | null>(null)
  const [thinkingByMessageId, setThinkingByMessageId] = React.useState<
    Record<string, CompletedThinking>
  >(() => loadStoredThinking(userId))
  const streamAbortRef = React.useRef<(() => void) | null>(null)
  const lastQuestionRef = React.useRef<{
    content: string
    parentMessageId?: string | null
    truncateBeforeMessageId?: string | null
    replaceMessageId?: string | null
    replaceOriginalCreatedAt?: string | null
    isBranch?: boolean
    isRetry?: boolean
  } | null>(null)
  // Bản sao steps của stream đang chạy (đọc được trong handler sau khi setStreaming(null))
  const streamingStepsRef = React.useRef<ThinkingStep[]>([])

  // Danh sách toàn bộ tin nhắn gốc của cuộc hội thoại hiện tại (từ backend DB)
  const rawMessagesRef = React.useRef<ConversationMessage[]>([])
  // Bản đồ ghi nhớ nhánh đang chọn cho mỗi tin nhắn anh em (trong bộ nhớ phiên làm việc)
  const activeBranchMapRef = React.useRef<Record<string, number>>({})
  // Bản đồ ghi nhớ thời điểm gốc của nhánh khi thử lại để giữ nguyên vị trí nhánh
  const branchOrderMapRef = React.useRef<Record<string, string>>(
    loadStoredBranchOrder(userId),
  )
  // Tập ID tin nhắn user lỗi đã được thay thế sau khi thử lại thành công (tránh xuất hiện lại từ server)
  const replacedMessageIdsRef = React.useRef<Set<string>>(loadStoredReplacedIds(userId))

  const activeConversationIdRef = React.useRef<string | null>(activeConversationId)
  React.useEffect(() => {
    activeConversationIdRef.current = activeConversationId
  }, [activeConversationId])
  // Quản lý Citation Drawer
  const [selectedCitation, setSelectedCitation] = React.useState<CitationItem | null>(
    null,
  )
  const [selectedMessageCitations, setSelectedMessageCitations] = React.useState<
    CitationItem[]
  >([])
  const [isCitationDrawerOpen, setIsCitationDrawerOpen] = React.useState(false)

  // Đồng bộ danh sách hội thoại từ máy chủ khi user thay đổi hoặc khởi tạo
  React.useEffect(() => {
    let isMounted = true

    // Reset về trạng thái sạch sẽ cho đúng tài khoản hiện tại
    setActiveConversationId(null)
    rawMessagesRef.current = []
    activeBranchMapRef.current = {}
    setMessages([])
    setAttachments([])
    setUploadTasks([])
    setThinkingByMessageId(loadStoredThinking(userId))
    branchOrderMapRef.current = loadStoredBranchOrder(userId)
    replacedMessageIdsRef.current = loadStoredReplacedIds(userId)
    setConversations(chatApi.getLocalConversations(userId))

    chatApi
      .getConversations(userId)
      .then((serverList) => {
        if (isMounted && Array.isArray(serverList)) {
          setConversations(serverList)
        }
      })
      .catch((err) => {
        if (isMounted && err instanceof ApiError && err.status === 401) {
          setConversations([])
        }
      })

    return () => {
      isMounted = false
    }
  }, [userId])

  // Lắng nghe sự kiện phát hiện phiên đăng nhập không trùng khớp
  React.useEffect(() => {
    const handleSessionMismatch = () => {
      setActiveConversationId(null)
      rawMessagesRef.current = []
      activeBranchMapRef.current = {}
      setMessages([])
      setAttachments([])
      setUploadTasks([])
      setConversations([])
    }

    window.addEventListener('auth:session-mismatch', handleSessionMismatch)
    return () => {
      window.removeEventListener('auth:session-mismatch', handleSessionMismatch)
    }
  }, [])

  const activeConversation = React.useMemo(
    () => conversations.find((c) => c.id === activeConversationId),
    [conversations, activeConversationId],
  )

  // Tải danh sách tin nhắn khi đổi activeConversationId
  React.useEffect(() => {
    if (!activeConversationId) {
      rawMessagesRef.current = []
      setMessages([])
      return
    }

    // Bỏ qua lần fetch tự động nếu hội thoại này vừa được tạo bởi sendMessage
    if (skipFetchForConvIdRef.current === activeConversationId) {
      skipFetchForConvIdRef.current = null
      return
    }

    let isMounted = true

    async function fetchMessages() {
      setIsLoading(true)
      setError(null)
      try {
        const remoteMessages = await chatApi.getMessages(activeConversationId!)
        if (isMounted) {
          const deduplicated = deduplicateMessages(
            (Array.isArray(remoteMessages) ? remoteMessages : []).filter(
              (m) => !replacedMessageIdsRef.current.has(m.id),
            ),
          )
          rawMessagesRef.current = deduplicated
          const finalMessages = buildMessageThread(
            deduplicated,
            activeBranchMapRef.current,
            branchOrderMapRef.current,
          )
          setMessages(finalMessages)
        }
      } catch (err) {
        if (isMounted) {
          const apiErr = err as { status?: number; message?: string }
          // Nếu cuộc hội thoại không tồn tại (404) hoặc thuộc người khác (403):
          if (apiErr.status === 403 || apiErr.status === 404) {
            toast.error(
              'Cuộc trò chuyện này không tồn tại hoặc bạn không có quyền truy cập.',
            )
            chatApi.deleteLocalConversation(activeConversationId!, userId)
            setConversations((prev) =>
              Array.isArray(prev)
                ? prev.filter((c) => c.id !== activeConversationId)
                : [],
            )
            setActiveConversationId(null)
            rawMessagesRef.current = []
            setMessages([])
          } else {
            const msg = (err as Error).message || 'Không thể tải tin nhắn hội thoại'
            setError(msg)
            toast.error(msg)
            rawMessagesRef.current = []
            setMessages([])
          }
        }
      } finally {
        if (isMounted) {
          setIsLoading(false)
        }
      }
    }

    fetchMessages()

    return () => {
      isMounted = false
    }
  }, [activeConversationId, userId])

  const loadAttachments = React.useCallback(
    async (convId: string, silent = false) => {
      if (!silent) {
        setIsAttachmentsLoading(true)
      }
      try {
        const list = await chatApi.getAttachments(convId, userId)
        if (activeConversationIdRef.current === convId) {
          setAttachments(list)
        }
      } catch (err) {
        if (!silent && activeConversationIdRef.current === convId) {
          const msg = (err as Error).message || 'Không thể tải danh sách tài liệu'
          toast.error(msg)
        }
      } finally {
        if (!silent && activeConversationIdRef.current === convId) {
          setIsAttachmentsLoading(false)
        }
      }
    },
    [userId],
  )

  // Tải danh sách tài liệu đính kèm khi đổi hội thoại
  React.useEffect(() => {
    if (!activeConversationId) {
      setAttachments([])
      setIsAttachmentsLoading(false)
      return
    }

    void loadAttachments(activeConversationId)
  }, [activeConversationId, loadAttachments])

  // Tự động cập nhật trạng thái khi có tài liệu đang được hệ thống xử lý/lập chỉ mục
  const hasProcessingAttachment = React.useMemo(
    () =>
      attachments.some(
        (item) => getAttachmentStatusMeta(item.processingStatus).isProcessing,
      ),
    [attachments],
  )

  React.useEffect(() => {
    if (!activeConversationId || !hasProcessingAttachment) return

    let pollCount = 0
    const maxPolls = 30
    const timer = window.setInterval(() => {
      pollCount += 1
      if (pollCount > maxPolls) {
        window.clearInterval(timer)
        return
      }
      void loadAttachments(activeConversationId, true)
    }, 4000)

    return () => {
      window.clearInterval(timer)
    }
  }, [activeConversationId, hasProcessingAttachment, loadAttachments])

  const selectCitation = React.useCallback(
    (citation: CitationItem, messageCitations?: CitationItem[]) => {
      setSelectedCitation(citation)
      setSelectedMessageCitations((prev) => {
        if (messageCitations && messageCitations.length > 0) {
          return messageCitations
        }
        // Nếu đang chuyển đổi qua lại giữa các trích dẫn đã có trong drawer hiện tại thì giữ nguyên danh sách
        if (prev.some((item) => item.index === citation.index)) {
          return prev
        }
        return [citation]
      })
      setIsCitationDrawerOpen(true)
    },
    [],
  )

  const selectConversation = React.useCallback(
    async (id: string) => {
      const target = conversations.find((c) => c.id === id)
      if (
        target?.userId &&
        userId &&
        target.userId.toLowerCase() !== userId.toLowerCase()
      ) {
        toast.error('Bạn không có quyền truy cập cuộc trò chuyện này.')
        return
      }
      setActiveConversationId(id)
      setStreaming(null)
      setCompletedThinking(null)
      lastQuestionRef.current = null
    },
    [conversations, userId],
  )

  const createNewChat = React.useCallback(() => {
    setActiveConversationId(null)
    rawMessagesRef.current = []
    activeBranchMapRef.current = {}
    setMessages([])
    setAttachments([])
    setUploadTasks([])
    setError(null)
    setStreaming(null)
    setCompletedThinking(null)
    lastQuestionRef.current = null
  }, [])

  const deleteConversation = React.useCallback(
    async (id: string) => {
      try {
        await chatApi.deleteConversation(id, userId)
        setConversations((prev) =>
          Array.isArray(prev) ? prev.filter((c) => c.id !== id) : [],
        )
        if (activeConversationId === id) {
          createNewChat()
        }
        toast.success('Đã xóa cuộc trò chuyện')
      } catch (err) {
        const msg = (err as Error).message || 'Không thể xóa cuộc trò chuyện'
        toast.error(msg)
      }
    },
    [activeConversationId, createNewChat, userId],
  )

  const updateConversationTitle = React.useCallback(
    async (id: string, newTitle: string) => {
      const trimmed = newTitle.trim()
      if (!trimmed) return

      const existing = conversations.find((c) => c.id === id)
      if (existing && existing.title === trimmed) return

      // Optimistic update
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title: trimmed } : c)),
      )

      try {
        const updated = await chatApi.updateConversation(id, trimmed, userId)
        setConversations((prev) =>
          prev.map((c) => (c.id === id ? { ...c, ...updated } : c)),
        )
        toast.success('Đã cập nhật tiêu đề cuộc trò chuyện')
      } catch (err) {
        // Rollback
        if (existing) {
          setConversations((prev) => prev.map((c) => (c.id === id ? existing : c)))
        }
        const msg = (err as Error).message || 'Không thể cập nhật tiêu đề'
        toast.error(msg)
      }
    },
    [conversations, userId],
  )

  const editMessageInPlace = React.useCallback(
    async (messageId: string, newContent: string) => {
      const trimmed = newContent.trim()
      const convId = activeConversationIdRef.current
      if (!trimmed || !convId || isLoading) return

      const targetMsg =
        rawMessagesRef.current.find((m) => m.id === messageId) ||
        messages.find((m) => m.id === messageId)
      if (!targetMsg || targetMsg.content.trim() === trimmed) {
        return
      }

      setIsLoading(true)
      setError(null)

      try {
        const updatedFromApi = await chatApi.updateMessage(
          convId,
          messageId,
          trimmed,
          targetMsg.citations,
        )

        rawMessagesRef.current = rawMessagesRef.current.map((m) =>
          m.id === messageId
            ? {
                ...m,
                ...updatedFromApi,
                content: trimmed,
                updatedAt: new Date().toISOString(),
              }
            : m,
        )

        const finalMessages = buildMessageThread(
          rawMessagesRef.current,
          activeBranchMapRef.current,
          branchOrderMapRef.current,
        )
        setMessages(finalMessages)

        toast.success('Đã cập nhật tin nhắn tại chỗ')
      } catch (err) {
        const msg = (err as Error).message || 'Không thể cập nhật tin nhắn'
        setError(msg)
        toast.error(msg)
      } finally {
        setIsLoading(false)
      }
    },
    [isLoading, messages],
  )

  const deleteMessage = React.useCallback(
    async (messageId: string) => {
      const convId = activeConversationIdRef.current
      if (!convId || isLoading) return

      setIsLoading(true)
      setError(null)

      try {
        await chatApi.deleteMessage(convId, messageId)
        rawMessagesRef.current = rawMessagesRef.current.filter((m) => m.id !== messageId)
        const finalMessages = buildMessageThread(
          rawMessagesRef.current,
          activeBranchMapRef.current,
          branchOrderMapRef.current,
        )
        setMessages(finalMessages)

        toast.success('Đã xóa tin nhắn')
      } catch (err) {
        const msg = (err as Error).message || 'Không thể xóa tin nhắn'
        setError(msg)
        toast.error(msg)
      } finally {
        setIsLoading(false)
      }
    },
    [isLoading],
  )

  const switchMessageBranch = React.useCallback(
    (messageId: string, branchIndex: number) => {
      if (isLoading) return

      const targetMsg =
        rawMessagesRef.current.find((m) => m.id === messageId) ||
        messages.find((m) => m.id === messageId)
      if (!targetMsg) return

      const parentMessageId = targetMsg.parentMessageId ?? null
      const siblings = rawMessagesRef.current.filter(
        (m) => (m.parentMessageId ?? null) === parentMessageId && m.role === 'user',
      )
      siblings.sort(
        (a, b) =>
          new Date(branchOrderMapRef.current[a.id] ?? a.createdAt).getTime() -
          new Date(branchOrderMapRef.current[b.id] ?? b.createdAt).getTime(),
      )

      if (branchIndex < 0 || branchIndex >= siblings.length) return

      for (const s of siblings) {
        activeBranchMapRef.current[s.id] = branchIndex
      }

      // Xóa trạng thái lỗi/streaming cũ của nhánh trước để nút Thử lại luôn bám đúng nhánh đang xem
      setStreaming(null)
      setCompletedThinking(null)
      lastQuestionRef.current = null

      const newMessages = buildMessageThread(
        rawMessagesRef.current,
        activeBranchMapRef.current,
        branchOrderMapRef.current,
      )
      setMessages(newMessages)
    },
    [isLoading, messages],
  )

  const forkConversation = React.useCallback(
    async (
      fromMessageId?: string | null,
      newPrompt?: string | null,
      newTitle?: string | null,
    ) => {
      const convId = activeConversationIdRef.current
      if (!convId || isLoading) return

      setIsLoading(true)
      setError(null)

      try {
        const newConv = await chatApi.forkConversation(
          convId,
          {
            fromMessageId: fromMessageId ?? null,
            newPrompt: newPrompt?.trim() || null,
            newTitle: newTitle?.trim() || null,
          },
          userId,
        )

        skipFetchForConvIdRef.current = newConv.id
        activeConversationIdRef.current = newConv.id
        setActiveConversationId(newConv.id)

        setConversations((prev) => [
          newConv,
          ...(Array.isArray(prev) ? prev.filter((c) => c.id !== newConv.id) : []),
        ])

        const remoteMessages = await chatApi.getMessages(newConv.id)
        setMessages(deduplicateMessages(remoteMessages))

        if (newPrompt?.trim()) {
          const reply = generateAssistantReply(newPrompt.trim())
          let assistantMsg: ConversationMessage
          try {
            const saved = await apiClient.post<unknown>(
              API_ENDPOINTS.conversations.messages(newConv.id),
              {
                role: 'assistant',
                content: reply.content,
                citations: reply.citations,
              },
            )
            assistantMsg = normalizeMessage(saved)
          } catch {
            assistantMsg = {
              id: `asst-${Date.now()}`,
              conversationId: newConv.id,
              role: 'assistant',
              content: reply.content,
              citations: reply.citations,
              createdAt: new Date().toISOString(),
            }
          }
          setMessages((prev) => deduplicateMessages([...prev, assistantMsg]))
        }

        toast.success(`Đã tách thành nhánh cuộc trò chuyện "${newConv.title}"`)
      } catch (err) {
        const msg = (err as Error).message || 'Không thể tách nhánh cuộc trò chuyện'
        setError(msg)
        toast.error(msg)
      } finally {
        setIsLoading(false)
      }
    },
    [isLoading, userId],
  )

  const stopStreaming = React.useCallback(() => {
    streamAbortRef.current?.()
  }, [])

  const sendMessageInternal = React.useCallback(
    async (
      content: string,
      options?: {
        parentMessageId?: string | null
        truncateBeforeMessageId?: string | null
        replaceMessageId?: string | null
        replaceOriginalCreatedAt?: string | null
        isBranch?: boolean
        isRetry?: boolean
      },
    ) => {
      const trimmed = content.trim()
      if (!trimmed || isSendingRef.current || isLoading) return

      isSendingRef.current = true
      setError(null)

      const tempId = `temp-${Date.now()}`
      const hasExplicitParent = Boolean(options && 'parentMessageId' in options)
      const lastRealMessage = [...messages]
        .reverse()
        .find((m) => m?.id && !m.id.startsWith('temp-'))
      const parentMessageId = hasExplicitParent
        ? (options?.parentMessageId ?? null)
        : (lastRealMessage?.id ?? null)

      lastQuestionRef.current = {
        content: trimmed,
        parentMessageId,
        truncateBeforeMessageId: options?.truncateBeforeMessageId ?? null,
        replaceMessageId: options?.replaceMessageId ?? null,
        replaceOriginalCreatedAt: options?.replaceOriginalCreatedAt ?? null,
        isBranch: options?.isBranch ?? false,
        isRetry: options?.isRetry ?? false,
      }

      // 1. Tạo tin nhắn tạm của user trên UI (thay thế tin nhắn tạm bị lỗi/dừng trước đó nếu có)
      const tempUserMessage: ConversationMessage = {
        id: tempId,
        conversationId: activeConversationIdRef.current || 'pending',
        parentMessageId,
        role: 'user',
        content: trimmed,
        createdAt: new Date().toISOString(),
      }

      setMessages((prev) => {
        const safePrev = Array.isArray(prev) ? prev : []
        let base = safePrev
        if (options?.truncateBeforeMessageId) {
          const cutIdx = safePrev.findIndex(
            (m) => m.id === options.truncateBeforeMessageId,
          )
          if (cutIdx !== -1) {
            base = safePrev.slice(0, cutIdx)
          }
        }
        let end = base.length
        while (
          end > 0 &&
          base[end - 1]?.role === 'user' &&
          base[end - 1]?.id.startsWith('temp-')
        ) {
          end -= 1
        }
        return deduplicateMessages([...base.slice(0, end), tempUserMessage])
      })
      setIsLoading(true)

      try {
        let convId = activeConversationIdRef.current

        // Nếu chưa có hội thoại, tự động tạo mới (giữ nguyên tiêu đề gốc, chỉ rút gọn bằng CSS truncate khi hiển thị)
        if (!convId) {
          const newConv = await chatApi.createConversation(
            {
              title: trimmed.replace(/\s+/g, ' ').slice(0, 200).trim(),
            },
            userId,
          )
          convId = newConv.id
          // Đánh dấu bỏ qua fetch tự động trong useEffect để tránh nhân đôi tin nhắn
          skipFetchForConvIdRef.current = convId
          activeConversationIdRef.current = convId
          setActiveConversationId(convId)
          setConversations((prev) => [
            newConv,
            ...(Array.isArray(prev) ? prev.filter((c) => c.id !== newConv.id) : []),
          ])
        }

        const selectTargetBranchIfNeeded = (targetUserMessageId?: string | null) => {
          if (!options?.isBranch) return
          const siblings = rawMessagesRef.current.filter(
            (m) => (m.parentMessageId ?? null) === parentMessageId && m.role === 'user',
          )
          siblings.sort(
            (a, b) =>
              new Date(branchOrderMapRef.current[a.id] ?? a.createdAt).getTime() -
              new Date(branchOrderMapRef.current[b.id] ?? b.createdAt).getTime(),
          )
          const matchedIdx = targetUserMessageId
            ? siblings.findIndex((s) => s.id === targetUserMessageId)
            : -1
          const targetIdx =
            matchedIdx !== -1 ? matchedIdx : Math.max(0, siblings.length - 1)
          for (const s of siblings) {
            activeBranchMapRef.current[s.id] = targetIdx
          }
        }

        /**
         * Luồng dự phòng (backend cũ không hỗ trợ SSE): dùng askQuestion như trước.
         */
        const runLegacyPath = async (legacyConvId: string) => {
          // Gửi câu hỏi đến backend (kèm parentMessageId để backend lưu mối quan hệ phân nhánh)
          const response = await chatApi.askQuestion(
            legacyConvId,
            trimmed,
            parentMessageId,
            workflowMode,
          )

          // Cập nhật lại tin nhắn chính thức từ backend vào rawMessagesRef
          const newItems: ConversationMessage[] = []
          if (response.userMessage) newItems.push(response.userMessage)
          if (response.assistantMessage) newItems.push(response.assistantMessage)

          rawMessagesRef.current = deduplicateMessages([
            ...rawMessagesRef.current.filter((m) => m && m.id !== tempId),
            ...newItems,
          ])

          if (options?.replaceOriginalCreatedAt && response.userMessage?.id) {
            branchOrderMapRef.current[response.userMessage.id] =
              options.replaceOriginalCreatedAt
            if (options.replaceMessageId) {
              delete branchOrderMapRef.current[options.replaceMessageId]
            }
            saveStoredBranchOrder(userId, branchOrderMapRef.current)
          }

          selectTargetBranchIfNeeded(response.userMessage?.id)

          const finalMessages = buildMessageThread(
            rawMessagesRef.current,
            activeBranchMapRef.current,
            branchOrderMapRef.current,
          )
          setMessages(finalMessages)
          if (options?.isBranch) {
            toast.success('Đã tạo nhánh câu hỏi mới')
          }
        }

        // ----- Luồng streaming (SSE) -----
        const streamResult: {
          done: ChatStreamDone | null
          error: { code: string; message: string } | null
          citations: CitationItem[] | null
        } = { done: null, error: null, citations: null }
        let receivedAnyEvent = false

        setStreaming({ status: 'connecting', label: null, error: null, steps: [] })
        streamingStepsRef.current = []
        setCompletedThinking(null)
        const thinkingStartRef = { current: Date.now() }

        const handle = askQuestionStream(
          convId,
          { content: trimmed, parentMessageId, workflowMode },
          {
            onMeta: () => {
              receivedAnyEvent = true
              thinkingStartRef.current = Date.now()
            },
            onStatus: (status) => {
              receivedAnyEvent = true
              const step: ThinkingStep = {
                stage: status.stage,
                label: status.label || status.stage,
                at: Date.now(),
              }
              const prevSteps = streamingStepsRef.current
              // Bỏ qua event trùng nhãn liên tiếp (nhiều node cùng stage)
              if (
                prevSteps.length > 0 &&
                prevSteps[prevSteps.length - 1]?.label === step.label
              ) {
                return
              }
              const nextSteps = [...prevSteps, step]
              streamingStepsRef.current = nextSteps
              setStreaming((prev) =>
                prev
                  ? {
                      ...prev,
                      status: 'streaming',
                      label: step.label,
                      steps: nextSteps,
                    }
                  : prev,
              )
            },
            onCitations: (citations) => {
              streamResult.citations = citations
            },
            onDone: (data) => {
              streamResult.done = data
            },
            onError: (err) => {
              streamResult.error = { code: err.code, message: err.message }
            },
          },
        )
        streamAbortRef.current = handle.abort

        const syncFailedMessageOnError = async () => {
          try {
            const remoteMessages = await chatApi.getMessages(convId)
            const deduplicated = deduplicateMessages(
              (Array.isArray(remoteMessages) ? remoteMessages : []).filter(
                (m) => !replacedMessageIdsRef.current.has(m.id),
              ),
            )
            if (deduplicated.length > 0) {
              const childrenIds = new Set(
                deduplicated
                  .map((m) => m.parentMessageId)
                  .filter((id): id is string => Boolean(id)),
              )
              const failedSamePrompt = deduplicated
                .filter(
                  (m) =>
                    m.role === 'user' &&
                    (m.parentMessageId ?? null) === parentMessageId &&
                    m.content.trim() === trimmed &&
                    !childrenIds.has(m.id),
                )
                .sort(
                  (a, b) =>
                    new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
                )

              // Nếu là lần thử lại và backend vừa tạo thêm tin nhắn lỗi trùng mới,
              // xóa/ẩn ngay các bản sao lỗi thừa để không sinh thêm nhánh
              const keepId = options?.replaceMessageId || failedSamePrompt[0]?.id || null
              const extraFailed = failedSamePrompt.filter(
                (m) => keepId && m.id !== keepId,
              )
              if (extraFailed.length > 0) {
                for (const extra of extraFailed) {
                  replacedMessageIdsRef.current.add(extra.id)
                  void chatApi.deleteMessage(convId, extra.id).catch(() => {})
                }
                saveStoredReplacedIds(userId, replacedMessageIdsRef.current)
              }

              rawMessagesRef.current = deduplicated.filter(
                (m) => !replacedMessageIdsRef.current.has(m.id),
              )

              const keptFailed = failedSamePrompt.find((m) => m.id === keepId)
              if (keptFailed) {
                if (lastQuestionRef.current) {
                  lastQuestionRef.current = {
                    ...lastQuestionRef.current,
                    replaceMessageId: keptFailed.id,
                    replaceOriginalCreatedAt:
                      lastQuestionRef.current.replaceOriginalCreatedAt ||
                      branchOrderMapRef.current[keptFailed.id] ||
                      keptFailed.createdAt,
                  }
                }
                selectTargetBranchIfNeeded(keptFailed.id)
                setMessages(
                  buildMessageThread(
                    rawMessagesRef.current,
                    activeBranchMapRef.current,
                    branchOrderMapRef.current,
                  ),
                )
                return
              }
            }
          } catch {
            // Bỏ qua nếu không đồng bộ được lúc lỗi mạng
          }

          // Nếu backend chưa lưu tin nhắn lỗi (ví dụ rollback khi lỗi), vẫn dựng thanh nhánh
          // gồm cả nhánh mới bị lỗi để người dùng thấy 2/2 và có thể chuyển qua lại giữa các nhánh
          if (options?.isBranch) {
            const withTemp = deduplicateMessages([
              ...rawMessagesRef.current.filter((m) => m && m.id !== tempId),
              tempUserMessage,
            ])
            const siblings = withTemp.filter(
              (m) => (m.parentMessageId ?? null) === parentMessageId && m.role === 'user',
            )
            siblings.sort(
              (a, b) =>
                new Date(branchOrderMapRef.current[a.id] ?? a.createdAt).getTime() -
                new Date(branchOrderMapRef.current[b.id] ?? b.createdAt).getTime(),
            )
            const tempIdx = siblings.findIndex((s) => s.id === tempId)
            const tempBranchMap = { ...activeBranchMapRef.current }
            if (tempIdx !== -1) {
              for (const s of siblings) {
                tempBranchMap[s.id] = tempIdx
              }
            }
            setMessages(
              buildMessageThread(withTemp, tempBranchMap, branchOrderMapRef.current),
            )
          }
        }

        try {
          await handle.done
        } catch (streamErr) {
          const aborted = streamErr instanceof ApiError && streamErr.status === 499
          const streamUnsupported =
            streamErr instanceof ApiError &&
            (streamErr.status === 404 ||
              streamErr.status === 405 ||
              streamErr.status === 501)

          if (!receivedAnyEvent && streamUnsupported) {
            // Backend cũ không hỗ trợ endpoint SSE (404/405/501) → fallback legacy
            setStreaming(null)
            await runLegacyPath(convId)
            return
          }

          if (aborted) {
            // Người dùng chủ động dừng: không lưu gì thêm vào trạng thái hội thoại
            setStreaming((prev) =>
              prev ? { ...prev, status: 'stopped', label: null } : prev,
            )
            return
          }

          await syncFailedMessageOnError()

          // Lỗi máy chủ / AI service / mất kết nối → hiển thị trong bubble để người dùng thử lại
          setStreaming((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'error',
                  label: null,
                  error:
                    (streamErr as Error).message ||
                    'Lỗi kết nối máy chủ khi nhận phản hồi',
                }
              : prev,
          )
          return
        } finally {
          streamAbortRef.current = null
        }

        if (streamResult.error) {
          await syncFailedMessageOnError()
          setStreaming({
            status: 'error',
            label: null,
            error: streamResult.error.message,
            steps: streamingStepsRef.current,
          })
          return
        }

        if (!streamResult.done) {
          await syncFailedMessageOnError()
          // Stream kết thúc đột ngột mà không có event done/error
          setStreaming({
            status: 'error',
            label: null,
            error: 'Luồng phản hồi kết thúc đột ngột. Vui lòng thử lại.',
            steps: streamingStepsRef.current,
          })
          return
        }

        // ----- Done: thay thế bubble tạm bằng nội dung đầy đủ -----
        const doneData: ChatStreamDone = streamResult.done
        const assistantMessage: ConversationMessage = {
          id: doneData.assistantMessageId || `asst-${Date.now()}`,
          conversationId: doneData.conversationId || convId,
          parentMessageId,
          role: 'assistant',
          content: doneData.content,
          citations: streamResult.citations,
          createdAt: new Date().toISOString(),
          workflowMode,
        }

        // Nếu đang thử lại tại một nhánh lỗi đã lưu trong DB, xóa tin nhắn user lỗi cũ để không tạo thêm nhánh mới
        const replaceId = options?.replaceMessageId
        if (replaceId && !replaceId.startsWith('temp-')) {
          replacedMessageIdsRef.current.add(replaceId)
          saveStoredReplacedIds(userId, replacedMessageIdsRef.current)
          try {
            await chatApi.deleteMessage(convId, replaceId)
          } catch {
            // Bỏ qua nếu backend không cho xóa hoặc đã bị xóa trước đó
          }
        }

        try {
          // Làm mới tin nhắn từ máy chủ để lấy userMessage chính thức (ID thật)
          const remoteMessages = await chatApi.getMessages(convId)
          const filteredRemote = (
            Array.isArray(remoteMessages) ? remoteMessages : []
          ).filter((m) => !replacedMessageIdsRef.current.has(m.id))
          const deduplicated = deduplicateMessages(filteredRemote)
          if (deduplicated.length > 0) {
            rawMessagesRef.current = deduplicated
          } else {
            rawMessagesRef.current = deduplicateMessages([
              ...rawMessagesRef.current.filter(
                (m) => m && m.id !== tempId && !replacedMessageIdsRef.current.has(m.id),
              ),
              assistantMessage,
            ])
          }
        } catch {
          rawMessagesRef.current = deduplicateMessages([
            ...rawMessagesRef.current.filter(
              (m) => m && m.id !== tempId && !replacedMessageIdsRef.current.has(m.id),
            ),
            assistantMessage,
          ])
        }

        // Xác định tin nhắn user mới vừa được tạo từ lần thử lại để giữ nguyên vị trí nhánh ban đầu
        let newUserMessageId: string | null = null
        if (options?.replaceOriginalCreatedAt || options?.isRetry) {
          const matchedAssistant = doneData.assistantMessageId
            ? rawMessagesRef.current.find(
                (m) =>
                  m.role === 'assistant' &&
                  m.id.toLowerCase() === doneData.assistantMessageId.toLowerCase(),
              )
            : [...rawMessagesRef.current].reverse().find((m) => m.role === 'assistant')
          if (matchedAssistant?.parentMessageId) {
            newUserMessageId = matchedAssistant.parentMessageId
          } else {
            const latestSibling = rawMessagesRef.current
              .filter(
                (m) =>
                  m.role === 'user' && (m.parentMessageId ?? null) === parentMessageId,
              )
              .sort(
                (a, b) =>
                  new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
              )[0]
            newUserMessageId = latestSibling?.id ?? null
          }

          // Nếu là thử lại thành công, dọn sạch mọi tin nhắn user lỗi cùng nội dung chưa có phản hồi con
          if (options?.isRetry && newUserMessageId) {
            const childrenIds = new Set(
              rawMessagesRef.current
                .map((m) => m.parentMessageId)
                .filter((id): id is string => Boolean(id)),
            )
            const orphanDuplicates = rawMessagesRef.current.filter(
              (m) =>
                m.role === 'user' &&
                m.id !== newUserMessageId &&
                (m.parentMessageId ?? null) === parentMessageId &&
                m.content.trim() === trimmed &&
                !childrenIds.has(m.id),
            )
            if (orphanDuplicates.length > 0) {
              for (const dup of orphanDuplicates) {
                replacedMessageIdsRef.current.add(dup.id)
                void chatApi.deleteMessage(convId, dup.id).catch(() => {})
              }
              saveStoredReplacedIds(userId, replacedMessageIdsRef.current)
              rawMessagesRef.current = rawMessagesRef.current.filter(
                (m) => !replacedMessageIdsRef.current.has(m.id),
              )
            }
          }

          if (newUserMessageId && options?.replaceOriginalCreatedAt) {
            branchOrderMapRef.current[newUserMessageId] = options.replaceOriginalCreatedAt
            if (replaceId) {
              delete branchOrderMapRef.current[replaceId]
            }
            saveStoredBranchOrder(userId, branchOrderMapRef.current)
          }
        }

        selectTargetBranchIfNeeded(newUserMessageId)

        // Lưu bảng thinking của lượt vừa xong rồi mới tắt bubble streaming
        const steps = streamingStepsRef.current
        const finalMessages = buildMessageThread(
          rawMessagesRef.current,
          activeBranchMapRef.current,
          branchOrderMapRef.current,
        )
        const lastAssistant = [...finalMessages]
          .reverse()
          .find((m) => m.role === 'assistant')
        const resolvedAssistantId = lastAssistant?.id || assistantMessage.id
        const completed: CompletedThinking | null =
          steps.length > 0
            ? {
                messageId: resolvedAssistantId,
                steps,
                durationMs: Date.now() - thinkingStartRef.current,
              }
            : null
        setStreaming(null)
        setCompletedThinking(completed)
        if (completed && resolvedAssistantId) {
          setThinkingByMessageId((prev) => {
            const next: Record<string, CompletedThinking> = {
              ...prev,
              [resolvedAssistantId]: completed,
              [resolvedAssistantId.toLowerCase()]: completed,
            }
            if (doneData.assistantMessageId) {
              next[doneData.assistantMessageId] = completed
              next[doneData.assistantMessageId.toLowerCase()] = completed
            }
            saveStoredThinking(userId, next)
            return next
          })
        }
        setMessages(finalMessages)
        if (options?.isBranch && !options?.replaceMessageId) {
          toast.success('Đã tạo nhánh câu hỏi mới')
        }
      } catch (err) {
        const errorMsg = (err as Error).message || 'Không thể gửi câu hỏi đến máy chủ'
        setError(errorMsg)
        toast.error(errorMsg)
        // Gỡ bỏ tin nhắn tạm nếu lỗi
        rawMessagesRef.current = rawMessagesRef.current.filter(
          (m) => m && m.id !== tempId,
        )
        setMessages((prev) =>
          Array.isArray(prev) ? prev.filter((m) => m && m.id !== tempId) : [],
        )
      } finally {
        isSendingRef.current = false
        setIsLoading(false)
      }
    },
    [isLoading, messages, userId, workflowMode],
  )

  const sendMessage = React.useCallback(
    async (content: string) => {
      await sendMessageInternal(content)
    },
    [sendMessageInternal],
  )

  const editMessage = React.useCallback(
    async (messageId: string, newContent: string) => {
      const trimmed = newContent.trim()
      const convId = activeConversationIdRef.current
      if (!trimmed || !convId || isLoading) return

      const targetMsg =
        rawMessagesRef.current.find((m) => m.id === messageId) ||
        messages.find((m) => m.id === messageId)
      if (!targetMsg) return

      if (targetMsg.content.trim() === trimmed) {
        return
      }

      await sendMessageInternal(trimmed, {
        parentMessageId: targetMsg.parentMessageId ?? null,
        truncateBeforeMessageId: messageId,
        isBranch: true,
      })
    },
    [isLoading, messages, sendMessageInternal],
  )

  const retryLastMessage = React.useCallback(
    (targetMessage?: ConversationMessage) => {
      setStreaming(null)
      if (targetMessage && targetMessage.role === 'user') {
        const isPersisted = !targetMessage.id.startsWith('temp-')
        void sendMessageInternal(targetMessage.content, {
          parentMessageId: targetMessage.parentMessageId ?? null,
          truncateBeforeMessageId: targetMessage.id,
          replaceMessageId: isPersisted ? targetMessage.id : null,
          replaceOriginalCreatedAt: isPersisted
            ? (branchOrderMapRef.current[targetMessage.id] ?? targetMessage.createdAt)
            : null,
          isBranch: true,
          isRetry: true,
        })
        return
      }
      const last = lastQuestionRef.current
      if (last) {
        void sendMessageInternal(last.content, {
          parentMessageId: last.parentMessageId,
          truncateBeforeMessageId: last.truncateBeforeMessageId,
          replaceMessageId: last.replaceMessageId,
          replaceOriginalCreatedAt: last.replaceOriginalCreatedAt,
          isBranch: last.isBranch,
          isRetry: true,
        })
      }
    },
    [sendMessageInternal],
  )

  const refreshAttachments = React.useCallback(async () => {
    if (!activeConversationId) return
    await loadAttachments(activeConversationId)
  }, [activeConversationId, loadAttachments])

  const refreshAttachmentDetail = React.useCallback(
    async (attachmentId: string): Promise<ConversationAttachment | null> => {
      const convId = activeConversationIdRef.current
      if (!convId) return null

      try {
        const updated = await chatApi.getAttachment(convId, attachmentId)
        if (activeConversationIdRef.current === convId) {
          setAttachments((prev) =>
            prev.map((item) => (item.id === attachmentId ? updated : item)),
          )
        }
        return updated
      } catch (err) {
        const msg = (err as Error).message || 'Không thể tải thông tin tài liệu'
        toast.error(msg)
        return null
      }
    },
    [],
  )

  const dismissUploadTask = React.useCallback((tempId: string) => {
    setUploadTasks((prev) => prev.filter((task) => task.tempId !== tempId))
  }, [])

  const clearFailedUploadTasks = React.useCallback(() => {
    setUploadTasks((prev) => prev.filter((task) => task.status !== 'error'))
  }, [])

  const uploadAttachments = React.useCallback(
    async (filesInput: FileList | File[]) => {
      const files = Array.from(filesInput)
      if (files.length === 0) return

      const validFiles: File[] = []
      for (const file of files) {
        const check = validateAttachmentFile(file)
        if (!check.valid) {
          toast.error(check.error || `Tệp "${file.name}" không hợp lệ`)
        } else {
          validFiles.push(file)
        }
      }

      if (validFiles.length === 0) return

      let convId = activeConversationIdRef.current
      if (!convId) {
        try {
          const firstFileName = validFiles[0]?.name || 'Mới'
          const firstTitle = `Tài liệu: ${firstFileName}`
            .replace(/\s+/g, ' ')
            .slice(0, 200)
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, 200)
            .trim()
          const newConv = await chatApi.createConversation(
            {
              title: firstTitle,
            },
            userId,
          )
          convId = newConv.id
          skipFetchForConvIdRef.current = convId
          activeConversationIdRef.current = convId
          setActiveConversationId(convId)
          setConversations((prev) => [
            newConv,
            ...(Array.isArray(prev) ? prev.filter((c) => c.id !== newConv.id) : []),
          ])
        } catch (err) {
          const msg =
            (err as Error).message || 'Không thể khởi tạo cuộc trò chuyện để tải tài liệu'
          toast.error(msg)
          return
        }
      }

      const queuedTasks = validFiles.map((file, idx) => ({
        file,
        tempId: `upload-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      }))

      setUploadTasks((prev) => [
        ...prev,
        ...queuedTasks.map(({ file, tempId }) => ({
          tempId,
          fileName: file.name,
          fileSize: file.size,
          progress: 0,
          status: 'uploading' as const,
        })),
      ])

      for (const { file, tempId } of queuedTasks) {
        try {
          const uploaded = await chatApi.uploadAttachment(convId, file, (percent) => {
            setUploadTasks((prev) =>
              prev.map((task) =>
                task.tempId === tempId ? { ...task, progress: percent } : task,
              ),
            )
          })

          setUploadTasks((prev) => prev.filter((task) => task.tempId !== tempId))
          if (activeConversationIdRef.current === convId) {
            setAttachments((prev) => [
              uploaded,
              ...prev.filter((item) => item.id !== uploaded.id),
            ])
          }
          toast.success(`Đã tải lên "${uploaded.fileName || file.name}"`)
        } catch (err) {
          const errorMsg = formatAttachmentErrorMessage(err, file.name)
          setUploadTasks((prev) =>
            prev.map((task) =>
              task.tempId === tempId
                ? { ...task, status: 'error', error: errorMsg }
                : task,
            ),
          )
          toast.error(errorMsg)
        }
      }
    },
    [userId],
  )

  const deleteAttachment = React.useCallback(async (attachmentId: string) => {
    const convId = activeConversationIdRef.current
    if (!convId) return

    setDeletingAttachmentIds((prev) =>
      prev.includes(attachmentId) ? prev : [...prev, attachmentId],
    )

    try {
      await chatApi.deleteAttachment(convId, attachmentId)
      if (activeConversationIdRef.current === convId) {
        setAttachments((prev) => prev.filter((item) => item.id !== attachmentId))
      }
      toast.success('Đã xóa tài liệu đính kèm')
    } catch (err) {
      const msg = (err as Error).message || 'Không thể xóa tài liệu đính kèm'
      toast.error(msg)
    } finally {
      setDeletingAttachmentIds((prev) => prev.filter((id) => id !== attachmentId))
    }
  }, [])

  const downloadAttachment = React.useCallback(
    async (attachment: ConversationAttachment) => {
      const convId = activeConversationIdRef.current || attachment.conversationId
      if (!convId) return

      setDownloadingAttachmentId(attachment.id)
      try {
        const { blob, fileName } = await chatApi.downloadAttachment(convId, attachment.id)
        const downloadName =
          fileName || attachment.fileName || `tai-lieu-${attachment.id}`
        const objectUrl = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = objectUrl
        link.download = downloadName
        document.body.appendChild(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
      } catch (err) {
        const msg = (err as Error).message || 'Không thể tải xuống tài liệu'
        toast.error(msg)
      } finally {
        setDownloadingAttachmentId((prev) => (prev === attachment.id ? null : prev))
      }
    },
    [],
  )

  const isUploadingAttachment = React.useMemo(
    () => uploadTasks.some((task) => task.status === 'uploading'),
    [uploadTasks],
  )

  return {
    conversations,
    activeConversationId,
    activeConversation,
    messages,
    attachments,
    isAttachmentsLoading,
    uploadTasks,
    isUploadingAttachment,
    deletingAttachmentIds,
    downloadingAttachmentId,
    isLoading,
    error,
    isLawyer,
    workflowMode,
    selectedCitation,
    selectedMessageCitations,
    isCitationDrawerOpen,
    setIsCitationDrawerOpen,
    selectCitation,
    sendMessage,
    streaming,
    completedThinking,
    thinkingByMessageId,
    stopStreaming,
    retryLastMessage,
    createNewChat,
    selectConversation,
    deleteConversation,
    updateConversationTitle,
    editMessage,
    editMessageInPlace,
    deleteMessage,
    switchMessageBranch,
    forkConversation,
    uploadAttachments,
    refreshAttachments,
    refreshAttachmentDetail,
    deleteAttachment,
    downloadAttachment,
    dismissUploadTask,
    clearFailedUploadTasks,
  }
}
