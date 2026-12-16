import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  type CitationItem,
  getCitationDisplayTitle,
  getCitationReference,
  getCitationValidityMeta,
  CitationBadge,
  CitationCard,
  CitationDrawer,
} from './index'

describe('Citation Feature', () => {
  const sampleCitation: CitationItem = {
    id: 'cit-001',
    index: 1,
    documentTitle: 'Luật Đất đai 2024',
    documentNumber: '31/2024/QH15',
    articleReference: 'Điều 45, Khoản 1',
    sourceUrl: 'https://thuvienphapluat.vn/sample',
    citedText: 'Điều kiện chuyển nhượng, thừa kế quyền sử dụng đất...',
  }

  describe('Utility functions', () => {
    it('returns documentTitle or fallback title correctly', () => {
      expect(getCitationDisplayTitle(sampleCitation)).toBe('Luật Đất đai 2024')

      const fallback: CitationItem = { index: 2, title: 'Bộ luật Dân sự' }
      expect(getCitationDisplayTitle(fallback)).toBe('Bộ luật Dân sự')

      const nameless: CitationItem = { index: 3 }
      expect(getCitationDisplayTitle(nameless)).toBe('Căn cứ pháp lý [3]')
    })

    it('formats citation reference with article and document number', () => {
      expect(getCitationReference(sampleCitation)).toBe('Điều 45, Khoản 1 (31/2024/QH15)')

      const partial: CitationItem = { index: 1, articleReference: 'Điều 12' }
      expect(getCitationReference(partial)).toBe('Điều 12')
    })

    it('returns validity labels for each validityStatus value', () => {
      expect(getCitationValidityMeta('active')).toEqual({
        label: 'Còn hiệu lực',
        tone: 'active',
      })
      expect(getCitationValidityMeta('amended')).toEqual({
        label: 'Đã sửa đổi, bổ sung',
        tone: 'amended',
      })
      expect(getCitationValidityMeta('expired')).toEqual({
        label: 'Hết hiệu lực',
        tone: 'expired',
      })
      expect(getCitationValidityMeta('unknown')).toEqual({
        label: 'Chưa rõ hiệu lực',
        tone: 'unknown',
      })
      expect(getCitationValidityMeta(undefined)).toEqual({
        label: 'Văn bản pháp luật hiện hành',
        tone: 'active',
      })
    })
  })

  describe('CitationBadge', () => {
    it('renders citation index and fires click event', () => {
      const handleClick = vi.fn()
      render(<CitationBadge citation={sampleCitation} onClick={handleClick} />)

      const badge = screen.getByRole('button', { name: /Trích dẫn 1/i })
      expect(badge).toBeInTheDocument()
      expect(badge).toHaveTextContent('1')

      fireEvent.click(badge)
      expect(handleClick).toHaveBeenCalledWith(sampleCitation)
    })
  })

  describe('CitationCard', () => {
    it('renders citation details, excerpt, and external source link', () => {
      const handleSelect = vi.fn()
      render(<CitationCard citation={sampleCitation} onSelect={handleSelect} />)

      expect(screen.getByText('Luật Đất đai 2024')).toBeInTheDocument()
      expect(screen.getByText('Điều 45, Khoản 1')).toBeInTheDocument()
      expect(screen.getByText(/Điều kiện chuyển nhượng/i)).toBeInTheDocument()

      const detailBtn = screen.getByRole('button', { name: /Xem toàn văn trích dẫn/i })
      fireEvent.click(detailBtn)
      expect(handleSelect).toHaveBeenCalledWith(sampleCitation)

      const sourceLink = screen.getByTitle('Mở văn bản gốc')
      expect(sourceLink).toHaveAttribute('href', 'https://thuvienphapluat.vn/sample')
    })
  })

  describe('CitationDrawer', () => {
    const secondCitation: CitationItem = {
      id: 'cit-002',
      index: 2,
      documentTitle: 'Bộ luật Dân sự 2015',
      documentNumber: '91/2015/QH13',
      articleReference: 'Điều 609',
      sourceUrl: 'https://thuvienphapluat.vn/bl-dan-su-2015',
      citedText: 'Cá nhân có quyền lập di chúc để định đoạt tài sản của mình...',
      validityStatus: 'amended',
    }

    it('displays active citation details, validity status, and switches between all message citations', () => {
      const handleSelect = vi.fn()
      render(
        <CitationDrawer
          citation={{ ...sampleCitation, validityStatus: 'active' }}
          citations={[{ ...sampleCitation, validityStatus: 'active' }, secondCitation]}
          onSelectCitation={handleSelect}
          open={true}
          onOpenChange={vi.fn()}
        />,
      )

      expect(screen.getByText('Căn cứ trích dẫn [1]')).toBeInTheDocument()
      expect(screen.getAllByText('Còn hiệu lực').length).toBeGreaterThan(0)
      expect(screen.getByText('Tất cả căn cứ pháp lý viện dẫn')).toBeInTheDocument()

      const secondTab = screen.getByRole('button', {
        name: /\[2\].*Bộ luật Dân sự 2015/i,
      })
      fireEvent.click(secondTab)

      expect(handleSelect).toHaveBeenCalledWith(secondCitation)
      expect(screen.getByText('Căn cứ trích dẫn [2]')).toBeInTheDocument()
      expect(screen.getAllByText('Đã sửa đổi, bổ sung').length).toBeGreaterThan(0)
      expect(screen.getAllByText(/Cá nhân có quyền lập di chúc/i).length).toBeGreaterThan(
        0,
      )
    })
  })
})
