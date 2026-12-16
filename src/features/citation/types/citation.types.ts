export interface CitationItem {
  id?: string
  index: number
  documentTitle?: string
  title?: string // Tương thích ngược nếu backend trả về title thay vì documentTitle
  documentNumber?: string
  articleReference?: string
  sourceUrl?: string
  citedText?: string
  validityStatus?: 'active' | 'expired' | 'amended' | 'unknown'
}

/**
 * Lấy tiêu đề hiển thị cho trích dẫn
 */
export function getCitationDisplayTitle(citation: CitationItem): string {
  if (citation.documentTitle && citation.documentTitle.trim()) {
    return citation.documentTitle
  }
  if (citation.title && citation.title.trim()) {
    return citation.title
  }
  return `Căn cứ pháp lý [${citation.index}]`
}

const CITATION_DOC_NUMBER_RE =
  /\b\d+\/(?:\d{4}\/[A-ZĐÂĂÊÔƠƯ0-9-]+|[A-ZĐÂĂÊÔƠƯ]{2,}[A-ZĐÂĂÊÔƠƯ0-9-]*)\b/i

/**
 * Lấy số hiệu văn bản (ưu tiên trường documentNumber, nếu thiếu sẽ tự trích từ tiêu đề)
 */
export function getCitationDocumentNumber(citation: CitationItem): string | undefined {
  if (citation.documentNumber && citation.documentNumber.trim()) {
    return citation.documentNumber.trim()
  }
  const title = citation.documentTitle || citation.title
  if (title) {
    const match = title.match(CITATION_DOC_NUMBER_RE)
    if (match?.[0]) {
      return match[0]
    }
  }
  return undefined
}

/**
 * Lấy chuỗi mô tả điều khoản ngắn gọn
 */
export function getCitationReference(citation: CitationItem): string {
  const parts: string[] = []
  if (citation.articleReference) {
    parts.push(citation.articleReference)
  }
  const docNumber = getCitationDocumentNumber(citation)
  if (docNumber) {
    parts.push(`(${docNumber})`)
  }
  return parts.join(' ')
}

export interface CitationValidityMeta {
  label: string
  tone: 'active' | 'amended' | 'expired' | 'unknown'
}

/**
 * Chuẩn hóa nhãn và sắc thái hiển thị cho trạng thái hiệu lực văn bản pháp luật
 */
export function getCitationValidityMeta(
  status?: CitationItem['validityStatus'],
): CitationValidityMeta {
  switch (status) {
    case 'expired':
      return { label: 'Hết hiệu lực', tone: 'expired' }
    case 'amended':
      return { label: 'Đã sửa đổi, bổ sung', tone: 'amended' }
    case 'unknown':
      return { label: 'Chưa rõ hiệu lực', tone: 'unknown' }
    case 'active':
      return { label: 'Còn hiệu lực', tone: 'active' }
    default:
      return { label: 'Văn bản pháp luật hiện hành', tone: 'active' }
  }
}
