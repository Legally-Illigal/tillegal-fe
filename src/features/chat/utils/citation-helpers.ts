import type { CitationItem } from '@/features/citation'

// Nhãn mục chuẩn trong content từ AI service (có thể bọc ** hoặc # tùy model).
export const AI_SECTION_LABELS =
  /^(\*\*|#{1,3}\s*)?(?:\*\*)?(Câu trả lời|Nguồn tham khảo|Tài liệu tham khảo|Danh sách nguồn tham khảo|Căn cứ pháp lý viện dẫn|Kết quả kiểm chứng|Giới hạn|Lưu ý)(?:\*\*)?(\*\*|:)?\s*$/i

const REFERENCE_SECTION_NAMES = new Set([
  'nguồn tham khảo',
  'tài liệu tham khảo',
  'danh sách nguồn tham khảo',
  'căn cứ pháp lý viện dẫn',
])

const EXPLICIT_MARKER_RE = /^(?:(\d+)\.\s+)?(?:\[\^?R?(\d+)\])\s*(?:[-–—:]\s*)?(.*)$/i
const LEADING_NUMBERED_RE = /^(\d+)\.\s+(.*)$/
const URL_LABEL_RE = /^(?:URL|Link|Nguồn|Đường dẫn|Tham khảo|Source)\s*:\s*(.*)$/i
const VALIDITY_LABEL_RE =
  /^(?:Hiệu lực|Tình trạng|Trạng thái|Ngày có hiệu lực)\s*:\s*(.*)$/i
const EXCERPT_LABEL_RE = /^(?:Trích đoạn|Nội dung|Tóm tắt|Ghi chú)\s*:\s*(.*)$/i
const ARTICLE_LABEL_RE = /^(?:Điều khoản|Căn cứ)\s*:\s*(.*)$/i
const ARTICLE_ONLY_RE = /^(?:Điều|Khoản|Điểm|Mục|Chương)\b/i
const LEGAL_DOC_START_RE =
  /^(?:Luật|Bộ luật|Nghị định|Thông tư|Quyết định|Nghị quyết|Pháp lệnh|Hiến pháp|Chỉ thị|Công văn|Án lệ)\b/i
const DOC_NUMBER_RE =
  /\b\d+\/(?:\d{4}\/[A-ZĐÂĂÊÔƠƯ0-9-]+|[A-ZĐÂĂÊÔƠƯ]{2,}[A-ZĐÂĂÊÔƠƯ0-9-]*)\b/i
const ARTICLE_REF_RE =
  /(?:(?:Khoản|Điểm)\s+[\da-zđ]+(?:\s*[,;]\s*|\s+))?Điều\s+\d+(?:\s*[,;]\s*(?:Khoản|Điểm)\s+[\da-zđ]+)*/i

export function getSectionLabel(trimmedLine: string): string | null {
  const match = AI_SECTION_LABELS.exec(trimmedLine)
  return match?.[2] ? match[2].toLowerCase() : null
}

export function isReferenceSectionLabel(label: string | null): boolean {
  return Boolean(label && REFERENCE_SECTION_NAMES.has(label))
}

export interface ExtractedMessageContent {
  /** Nội dung đã tách bỏ toàn bộ phần danh sách trích dẫn / nguồn tham khảo */
  cleanedContent: string
  /** Các dòng trích dẫn đã được tách ra từ phần nguồn tham khảo (giữ dòng trống để gom nhóm) */
  referenceLines: string[]
}

/**
 * Tách phần "Nguồn tham khảo" (cả tiêu đề lẫn toàn bộ các dòng trích dẫn bên dưới)
 * ra khỏi nội dung đoạn chat để chuyển sang popup trích dẫn bên phải.
 */
export function extractReferenceSection(content: string): ExtractedMessageContent {
  const lines = content.split('\n')
  const kept: string[] = []
  const referenceLines: string[] = []
  let inReferenceSection = false

  for (const line of lines) {
    const trimmed = line.trim()
    const label = getSectionLabel(trimmed)

    if (isReferenceSectionLabel(label)) {
      inReferenceSection = true
      continue
    }

    if (inReferenceSection) {
      // Kết thúc phần nguồn tham khảo khi gặp mục khác hoặc heading markdown cấp mới
      if (label || /^#{1,3}\s+/.test(trimmed)) {
        inReferenceSection = false
        kept.push(line)
      } else {
        referenceLines.push(trimmed)
      }
      continue
    }

    kept.push(line)
  }

  // Bỏ các dòng trống ở đầu/cuối của phần referenceLines
  while (referenceLines.length > 0 && !referenceLines[0]) {
    referenceLines.shift()
  }
  while (referenceLines.length > 0 && !referenceLines[referenceLines.length - 1]) {
    referenceLines.pop()
  }

  return {
    cleanedContent: kept.join('\n').trim(),
    referenceLines,
  }
}

/**
 * Người dùng thường chỉ cần câu trả lời + marker [Rn]: bỏ nhãn "Câu trả lời"
 * và toàn bộ phần nguồn tham khảo / kiểm chứng / giới hạn sau câu trả lời.
 * Luật sư giữ đầy đủ các phần phân tích (nhưng vẫn chuyển phần nguồn tham khảo sang popup).
 */
export function prepareMessageDisplayContent(
  content: string,
  isLawyer: boolean,
): ExtractedMessageContent {
  const { cleanedContent, referenceLines } = extractReferenceSection(content)

  if (isLawyer) {
    return { cleanedContent, referenceLines }
  }

  const lines = cleanedContent.split('\n')
  const hasAnswerLabel = lines.some((l) => getSectionLabel(l.trim()) === 'câu trả lời')
  if (!hasAnswerLabel) {
    return { cleanedContent, referenceLines }
  }

  const kept: string[] = []
  let inAnswer = false

  for (const line of lines) {
    const trimmed = line.trim()
    const label = getSectionLabel(trimmed)

    if (label === 'câu trả lời') {
      inAnswer = true
      continue
    }

    if (label) {
      inAnswer = false
      continue
    }

    if (inAnswer) {
      kept.push(line)
    }
  }

  return {
    cleanedContent: kept.join('\n').trim() || cleanedContent,
    referenceLines,
  }
}

function stripBulletAndBold(line: string): string {
  return line
    .replace(/^[-*•]\s+/, '')
    .replace(/\*\*/g, '')
    .trim()
}

function isExplicitNewCitationLine(line: string): boolean {
  const cleaned = stripBulletAndBold(line)
  return EXPLICIT_MARKER_RE.test(cleaned) || LEADING_NUMBERED_RE.test(cleaned)
}

function isMetadataContinuationLine(line: string): boolean {
  const cleaned = stripBulletAndBold(line)
  if (!cleaned) return false
  if (EXPLICIT_MARKER_RE.test(cleaned) || LEADING_NUMBERED_RE.test(cleaned)) {
    return false
  }
  return (
    URL_LABEL_RE.test(cleaned) ||
    /^https?:\/\//i.test(cleaned) ||
    VALIDITY_LABEL_RE.test(cleaned) ||
    EXCERPT_LABEL_RE.test(cleaned) ||
    ARTICLE_LABEL_RE.test(cleaned) ||
    (ARTICLE_ONLY_RE.test(cleaned) && !LEGAL_DOC_START_RE.test(cleaned))
  )
}

function isNewLegalDocumentLine(line: string): boolean {
  const cleaned = stripBulletAndBold(line)
  return LEGAL_DOC_START_RE.test(cleaned)
}

function parseValidityFromText(text: string): CitationItem['validityStatus'] | undefined {
  if (/hết hiệu lực/i.test(text)) return 'expired'
  if (/sửa đổi|bổ sung/i.test(text)) return 'amended'
  if (/còn hiệu lực|đang có hiệu lực|hiện hành/i.test(text)) return 'active'
  if (/chưa rõ|không xác định/i.test(text)) return 'unknown'
  return undefined
}

function groupReferenceBlocks(lines: string[]): string[][] {
  const blocks: string[][] = []
  let currentBlock: string[] = []
  let hadBlankLine = false

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) {
      hadBlankLine = true
      continue
    }

    if (currentBlock.length === 0) {
      if (isMetadataContinuationLine(trimmed) && blocks.length > 0) {
        blocks[blocks.length - 1]?.push(trimmed)
      } else {
        currentBlock = [trimmed]
      }
      hadBlankLine = false
      continue
    }

    if (isExplicitNewCitationLine(trimmed)) {
      blocks.push(currentBlock)
      currentBlock = [trimmed]
      hadBlankLine = false
      continue
    }

    if (isMetadataContinuationLine(trimmed)) {
      currentBlock.push(trimmed)
      hadBlankLine = false
      continue
    }

    const blockAlreadyHasUrl = currentBlock.some((l) => /https?:\/\//i.test(l))
    if (hadBlankLine || blockAlreadyHasUrl || isNewLegalDocumentLine(trimmed)) {
      blocks.push(currentBlock)
      currentBlock = [trimmed]
      hadBlankLine = false
      continue
    }

    currentBlock.push(trimmed)
    hadBlankLine = false
  }

  if (currentBlock.length > 0) {
    blocks.push(currentBlock)
  }

  return blocks
}

/**
 * Phân tích các dòng text trích dẫn trong mục "Nguồn tham khảo" (hỗ trợ cả dạng 1 dòng
 * lẫn dạng nhiều dòng gồm tên văn bản, điều khoản, hiệu lực, URL) thành CitationItem.
 */
export function parseReferenceLines(lines: string[]): CitationItem[] {
  const blocks = groupReferenceBlocks(lines)
  const parsed: CitationItem[] = []
  let fallbackIndex = 1

  for (const block of blocks) {
    let index: number | null = null
    let documentTitle: string | undefined
    let documentNumber: string | undefined
    let articleReference: string | undefined
    let sourceUrl: string | undefined
    let citedText: string | undefined
    let validityStatus: CitationItem['validityStatus'] | undefined

    for (let i = 0; i < block.length; i += 1) {
      let text = (block[i] || '').replace(/^[-*•]\s+/, '').trim()
      if (!text) continue

      if (i === 0) {
        const markerMatch = text.match(EXPLICIT_MARKER_RE)
        if (markerMatch && markerMatch[2]) {
          index = parseInt(markerMatch[2], 10)
          text = (markerMatch[3] || '').trim()
        } else {
          const numberedMatch = text.match(LEADING_NUMBERED_RE)
          if (numberedMatch && numberedMatch[1] && numberedMatch[2]) {
            index = parseInt(numberedMatch[1], 10)
            text = numberedMatch[2].trim()
          }
        }
      }

      // Trích xuất URL (dạng markdown [label](url) hoặc URL trần)
      const mdLinkMatch = text.match(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/i)
      if (mdLinkMatch && mdLinkMatch[2]) {
        if (!sourceUrl) sourceUrl = mdLinkMatch[2]
        const label = (mdLinkMatch[1] || '').trim()
        const isGenericLinkLabel =
          !label ||
          /^(?:url|link|nguồn|xem|tại đây|văn bản gốc)$/i.test(label) ||
          /^https?:\/\//i.test(label)
        text = text.replace(mdLinkMatch[0], isGenericLinkLabel ? '' : label).trim()
      } else {
        const bareUrlMatch = text.match(/\(?((https?:\/\/[^\s)]+))\)?/i)
        if (bareUrlMatch && bareUrlMatch[2]) {
          if (!sourceUrl) sourceUrl = bareUrlMatch[2].replace(/[.,;]+$/, '')
          text = text.replace(bareUrlMatch[0], '').trim()
        }
      }

      const cleanText = text
        .replace(/\*\*/g, '')
        .replace(/\s{2,}/g, ' ')
        .replace(/[-–—:]\s*$/, '')
        .trim()

      if (!cleanText) continue

      // Bỏ qua dòng chỉ còn nhãn "URL" / "Link" sau khi đã tách URL
      if (/^(?:URL|Link|Nguồn|Đường dẫn|Tham khảo|Source)$/i.test(cleanText)) {
        continue
      }

      const urlLabelMatch = cleanText.match(URL_LABEL_RE)
      if (urlLabelMatch) {
        continue
      }

      const validityLabelMatch = cleanText.match(VALIDITY_LABEL_RE)
      if (validityLabelMatch && validityLabelMatch[1]) {
        validityStatus = validityStatus ?? parseValidityFromText(validityLabelMatch[1])
        continue
      }

      const excerptLabelMatch = cleanText.match(EXCERPT_LABEL_RE)
      if (excerptLabelMatch && excerptLabelMatch[1]) {
        const val = excerptLabelMatch[1].trim()
        citedText = citedText ? `${citedText}\n${val}` : val
        continue
      }

      const articleLabelMatch = cleanText.match(ARTICLE_LABEL_RE)
      if (articleLabelMatch && articleLabelMatch[1]) {
        articleReference = articleReference || articleLabelMatch[1].trim()
        continue
      }

      // Dòng riêng chỉ mô tả Điều / Khoản / Điểm (VD: "Điều 19; Khoản 2; Điểm c")
      if (ARTICLE_ONLY_RE.test(cleanText) && !LEGAL_DOC_START_RE.test(cleanText)) {
        articleReference = articleReference
          ? `${articleReference}; ${cleanText}`
          : cleanText
        continue
      }

      if (!documentNumber) {
        const docNumMatch = cleanText.match(DOC_NUMBER_RE)
        if (docNumMatch?.[0]) {
          documentNumber = docNumMatch[0]
        }
      }

      if (!articleReference) {
        const articleMatch = cleanText.match(ARTICLE_REF_RE)
        if (articleMatch?.[0]) {
          articleReference = articleMatch[0]
        }
      }

      let lineTitle = cleanText
      const quoteMatch = cleanText.match(/[“"]([^”"]{15,})[”"]/)
      if (quoteMatch && quoteMatch[1]) {
        const quote = quoteMatch[1].trim()
        citedText = citedText ? `${citedText}\n${quote}` : quote
        lineTitle = cleanText
          .replace(quoteMatch[0], '')
          .replace(/[-–—:]\s*$/, '')
          .trim()
      } else if (cleanText.length > 140) {
        const splitIdx = cleanText.search(/\s[-–—:]\s/)
        if (splitIdx > 10 && splitIdx < 120) {
          lineTitle = cleanText.slice(0, splitIdx).trim()
          const detail = cleanText
            .slice(splitIdx)
            .replace(/^\s*[-–—:]\s*/, '')
            .trim()
          citedText = citedText ? `${citedText}\n${detail}` : detail
        } else if (!citedText) {
          citedText = cleanText
        }
      }

      if (!documentTitle) {
        documentTitle = lineTitle
      } else if (lineTitle) {
        citedText = citedText ? `${citedText}\n${lineTitle}` : lineTitle
      }
    }

    if (!documentTitle && !sourceUrl && !articleReference && !citedText) {
      continue
    }

    if (index === null || Number.isNaN(index)) {
      index = fallbackIndex
    }
    fallbackIndex = Math.max(fallbackIndex, index + 1)

    parsed.push({
      id: `parsed-cit-${index}`,
      index,
      documentTitle: documentTitle || `Căn cứ pháp lý [${index}]`,
      documentNumber,
      articleReference,
      sourceUrl,
      citedText,
      validityStatus,
    })
  }

  return parsed
}

/**
 * Hợp nhất danh sách citations từ API với các trích dẫn tách ra từ mục "Nguồn tham khảo"
 * trong nội dung tin nhắn, đảm bảo không mất link/nội dung nào khi chuyển sang popup.
 */
export function mergeMessageCitations(
  apiCitations?: CitationItem[] | null,
  content?: string,
): CitationItem[] {
  const byIndex = new Map<number, CitationItem>()

  if (Array.isArray(apiCitations)) {
    for (const item of apiCitations) {
      if (!item || typeof item.index !== 'number') continue
      byIndex.set(item.index, { ...item })
    }
  }

  if (content) {
    const { referenceLines } = extractReferenceSection(content)
    const parsed = parseReferenceLines(referenceLines)

    for (const item of parsed) {
      const existing = byIndex.get(item.index)
      if (existing) {
        byIndex.set(item.index, {
          ...existing,
          documentTitle: existing.documentTitle || existing.title || item.documentTitle,
          documentNumber: existing.documentNumber || item.documentNumber,
          articleReference: existing.articleReference || item.articleReference,
          sourceUrl: existing.sourceUrl || item.sourceUrl,
          citedText: existing.citedText || item.citedText,
          validityStatus: existing.validityStatus || item.validityStatus,
        })
      } else {
        byIndex.set(item.index, item)
      }
    }
  }

  return Array.from(byIndex.values()).sort((a, b) => a.index - b.index)
}
