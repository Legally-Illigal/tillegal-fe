import { describe, expect, it } from 'vitest'
import { SseParser } from '@/lib/api/sse'

describe('SseParser', () => {
  it('parses a single complete frame with \\n\\n framing', () => {
    const parser = new SseParser()
    const frames = parser.push('event: status\ndata: {"stage":"search"}\n\n')
    expect(frames).toEqual([{ event: 'status', data: '{"stage":"search"}' }])
  })

  it('defaults the event name to "message"', () => {
    const parser = new SseParser()
    const frames = parser.push('data: "hello"\n\n')
    expect(frames).toEqual([{ event: 'message', data: '"hello"' }])
  })

  it('handles \\r\\n line endings', () => {
    const parser = new SseParser()
    const frames = parser.push('event: done\r\ndata: {"content":"ok"}\r\n\r\n')
    expect(frames).toEqual([{ event: 'done', data: '{"content":"ok"}' }])
  })

  it('handles a frame split mid-line across chunks', () => {
    const parser = new SseParser()
    expect(parser.push('event: cit')).toEqual([])
    expect(parser.push('ations\ndata: {"index":1}')).toEqual([])
    const frames = parser.push('\n\n')
    expect(frames).toEqual([{ event: 'citations', data: '{"index":1}' }])
  })

  it('handles a CRLF split across chunks (\\r at chunk end, \\n at next start)', () => {
    const parser = new SseParser()
    expect(parser.push('event: status\r')).toEqual([])
    const frames = parser.push('\ndata: {"stage":"judge"}\r\n\r\n')
    expect(frames).toEqual([{ event: 'status', data: '{"stage":"judge"}' }])
  })

  it('joins multiple data lines with \\n', () => {
    const parser = new SseParser()
    const frames = parser.push('data: line-1\ndata: line-2\ndata: line-3\n\n')
    expect(frames).toEqual([{ event: 'message', data: 'line-1\nline-2\nline-3' }])
  })

  it('emits multiple frames from a single chunk', () => {
    const parser = new SseParser()
    const frames = parser.push(
      'event: meta\ndata: {"run_id":"r1"}\n\nevent: status\ndata: {"stage":"search"}\n\n',
    )
    expect(frames).toEqual([
      { event: 'meta', data: '{"run_id":"r1"}' },
      { event: 'status', data: '{"stage":"search"}' },
    ])
  })

  it('flushes a final frame without a trailing blank line', () => {
    const parser = new SseParser()
    expect(parser.push('event: done\ndata: {"content":"full"}')).toEqual([])
    const frames = parser.flush()
    expect(frames).toEqual([{ event: 'done', data: '{"content":"full"}' }])
  })

  it('flush does not emit an empty frame when nothing is pending', () => {
    const parser = new SseParser()
    expect(parser.push('event: done\ndata: "x"\n\n')).toEqual([
      { event: 'done', data: '"x"' },
    ])
    expect(parser.flush()).toEqual([])
  })

  it('ignores comment lines and non-data fields', () => {
    const parser = new SseParser()
    const frames = parser.push(
      ': keep-alive\nid: 42\revent: status\ndata: {"stage":"compose"}\n\n',
    )
    expect(frames).toEqual([{ event: 'status', data: '{"stage":"compose"}' }])
  })

  it('supports an optional single space after the colon', () => {
    const parser = new SseParser()
    const frames = parser.push('event: status\ndata: {"a":1}\n\n')
    expect(frames).toEqual([{ event: 'status', data: '{"a":1}' }])
  })

  it('handles a realistic full stream split into arbitrary chunks', () => {
    const parser = new SseParser()
    const stream =
      'event: meta\ndata: {"request_id":"req-1"}\n\n' +
      'event: status\r\ndata: {"stage":"searching","label":"Đang tra cứu"}\r\n\r\n' +
      'event: done\ndata: {"content":"phần 1\\nphần 2"}'

    // Chia nhỏ luồng thành các chunk rời rạc bất kỳ
    const chunkSize = 7
    let collected: { event: string; data: string }[] = []
    for (let i = 0; i < stream.length; i += chunkSize) {
      collected = collected.concat(parser.push(stream.slice(i, i + chunkSize)))
    }
    collected = collected.concat(parser.flush())

    expect(collected).toEqual([
      { event: 'meta', data: '{"request_id":"req-1"}' },
      { event: 'status', data: '{"stage":"searching","label":"Đang tra cứu"}' },
      { event: 'done', data: '{"content":"phần 1\\nphần 2"}' },
    ])
  })
})
