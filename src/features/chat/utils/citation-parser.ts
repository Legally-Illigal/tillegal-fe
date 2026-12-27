import type { CitationItem } from '@/features/citation'

// Các nhãn mục chuẩn trong content từ AI service (có thể bọc ** hoặc # tùy model).
export const SECTION_LABELS =
  /^(\*\*|#\s*)?(Câu trả lời|Nguồn tham khảo|Kết quả kiểm chứng|Giới hạn|Lưu ý)(\*\*|:)?\s*$/i

/**
 * Dòng bắt đầu một mục trích dẫn trong khối "Nguồn tham khảo":
 * dạng marker [1] / [^1] / [R1] hoặc số thứ tự "1." / "1)".
 * Yêu cầu khoảng trắng sau dấu câu để tránh khớp nhầm "500.000 đồng...".
 */
const SOURCE_ENTRY_START = /^(?:\[\^?R?(\d+)\]|(\d+)[.)])\s+(.*)$/i

function cleanSourceText(value: string): string {
  return value.replace(/\*\*/g, '').trim()
}

export interface ParsedMessageContent {
  /** Nội dung hiển thị trong bubble (đã bỏ khối "Nguồn tham khảo") */
  displayContent: string
  /**
   * Trích dẫn được parse từ khối "Nguồn tham khảo" trong content,
   * dùng để badge [n] mở sidebar chi tiết kể cả khi backend không trả mảng citations.
   */
  sources: CitationItem[]
}

/**
 * Tách khối "Nguồn tham khảo" khỏi nội dung hiển thị và parse thành danh sách
 * trích dẫn có cấu trúc. Người dùng (và luật sư) đọc thông tin nguồn qua
 * sidebar khi bấm badge [n] thay vì đọc trực tiếp khối text dài trong bubble.
 */
export function parseMessageContent(content: string): ParsedMessageContent {
  const displayLines: string[] = []
  const sources: CitationItem[] = []
  let inAnswer = false
  let inSources = false
  let current: CitationItem | null = null
  // Entry marker đứng một mình ([1] không có tiêu đề trên cùng dòng) -> dòng text kế tiếp là tiêu đề
  let nextLineIsTitle = false

  const flushCurrent = () => {
    if (
      current &&
      (current.documentTitle || current.articleReference || current.sourceUrl)
    ) {
      sources.push(current)
    }
    current = null
    nextLineIsTitle = false
  }

  for (const line of content.split('\n')) {
    const trimmed = line.trim()
    const label = SECTION_LABELS.exec(trimmed)?.[2]?.toLowerCase()

    if (label === 'câu trả lời') {
      flushCurrent()
      inAnswer = true
      inSources = false
      continue
    }
    if (label === 'nguồn tham khảo') {
      flushCurrent()
      inAnswer = false
      inSources = true
      continue
    }
    if (label) {
      flushCurrent()
      inAnswer = false
      inSources = false
      continue
    }

    if (inSources) {
      if (!trimmed) continue

      const entryMatch = trimmed.match(SOURCE_ENTRY_START)
      if (entryMatch) {
        flushCurrent()
        const title = cleanSourceText(entryMatch[3] ?? '')
        current = {
          index: parseInt(entryMatch[1] ?? entryMatch[2] ?? '0', 10),
          documentTitle: title || undefined,
        }
        nextLineIsTitle = !title
        continue
      }

      if (/^url:\s*/i.test(trimmed)) {
        if (current) {
          current.sourceUrl = trimmed.replace(/^url:\s*/i, '').trim()
        }
        continue
      }

      const text = cleanSourceText(trimmed)
      if (!text || !current) continue
      if (nextLineIsTitle) {
        current.documentTitle = text
        nextLineIsTitle = false
      } else {
        current.articleReference = current.articleReference
          ? `${current.articleReference}; ${text}`
          : text
      }
      continue
    }

    if (inAnswer) displayLines.push(line)
  }
  flushCurrent()

  // Fallback giữ nguyên hành vi cũ: content không có nhãn "Câu trả lời" -> hiển thị toàn bộ
  const displayContent = displayLines.join('\n').trim() || content
  return { displayContent, sources }
}

/**
 * Gộp trích dẫn parse từ content với mảng citations từ backend
 * (trường có giá trị của backend ưu tiên, trường thiếu được lấp từ content).
 */
export function buildCitationResolver(
  citations: CitationItem[] | null | undefined,
  sources: CitationItem[],
): (index: number) => CitationItem | undefined {
  const map = new Map<number, CitationItem>()

  const put = (item: CitationItem) => {
    if (!item || typeof item.index !== 'number') return
    const existing = map.get(item.index)
    if (!existing) {
      map.set(item.index, { ...item })
      return
    }
    const merged: CitationItem = { ...existing }
    const mutable = merged as unknown as Record<string, unknown>
    for (const [key, value] of Object.entries(item)) {
      if (value !== undefined && value !== null) {
        mutable[key] = value
      }
    }
    map.set(item.index, merged)
  }

  for (const source of sources) put(source)
  for (const citation of citations ?? []) put(citation)

  return (index: number) => map.get(index)
}
