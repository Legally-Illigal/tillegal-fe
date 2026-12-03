/**
 * Bộ phân tích SSE (Server-Sent Events) ở phía client.
 *
 * Thiết kế:
 * - Là một state machine có trạng thái (buffer + event/data đang dở dang) nên
 *   xử lý đúng các frame bị chia đôi giữa hai chunk mạng.
 * - Chuẩn hóa "\r\n" và "\r" đơn lẻ về "\n" trước khi tách dòng (theo spec SSE).
 * - Nhiều dòng `data:` trong cùng một frame được nối bằng "\n".
 * - `event:` mặc định là "message" nếu không được khai báo.
 * - Bỏ qua các dòng comment (bắt đầu bằng ":") và các trường khác (id, retry).
 * - `flush()` xử lý phần dữ liệu còn lại khi stream kết thúc mà không có
 *   dòng trống kết thúc frame cuối cùng.
 */
export interface SseFrame {
  event: string
  data: string
}

export class SseParser {
  private buffer = ''
  private eventName: string | null = null
  private dataLines: string[] = []

  /** Nạp một chunk văn bản mới, trả về các frame hoàn chỉnh tách được. */
  push(chunk: string): SseFrame[] {
    this.buffer = SseParser.normalize(this.buffer + chunk)
    const frames: SseFrame[] = []
    let newlineIndex: number
    while ((newlineIndex = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newlineIndex)
      this.buffer = this.buffer.slice(newlineIndex + 1)
      this.handleLine(line, frames)
    }
    return frames
  }

  /** Kết thúc stream: xử lý phần đệm còn thiếu và frame chưa được kết thúc. */
  flush(): SseFrame[] {
    const frames: SseFrame[] = []
    if (this.buffer.length > 0) {
      const rest = SseParser.normalize(this.buffer)
      this.buffer = ''
      for (const line of rest.split('\n')) {
        this.handleLine(line, frames)
      }
    }
    if (this.dataLines.length > 0) {
      frames.push({
        event: this.eventName ?? 'message',
        data: this.dataLines.join('\n'),
      })
      this.eventName = null
      this.dataLines = []
    }
    return frames
  }

  private static normalize(text: string): string {
    return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  }

  private handleLine(rawLine: string, frames: SseFrame[]): void {
    // Dòng trống: kết thúc frame hiện tại
    if (rawLine === '') {
      if (this.dataLines.length > 0) {
        frames.push({
          event: this.eventName ?? 'message',
          data: this.dataLines.join('\n'),
        })
        this.eventName = null
        this.dataLines = []
      }
      return
    }

    // Dòng comment (bắt đầu bằng ':') được bỏ qua
    if (rawLine.startsWith(':')) return

    const colonIndex = rawLine.indexOf(':')
    const field = colonIndex === -1 ? rawLine : rawLine.slice(0, colonIndex)
    let value = colonIndex === -1 ? '' : rawLine.slice(colonIndex + 1)
    // Bỏ đúng một khoảng trắng sau dấu hai chấm (theo spec SSE)
    if (value.startsWith(' ')) value = value.slice(1)

    if (field === 'event') {
      this.eventName = value
    } else if (field === 'data') {
      this.dataLines.push(value)
    }
    // Các trường khác (id, retry...) không cần thiết cho client này
  }
}
