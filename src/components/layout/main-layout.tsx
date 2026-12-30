import { Outlet, useLocation } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Header } from './header'
import { Footer } from './footer'

export function MainLayout() {
  const location = useLocation()
  const isChat = location.pathname.startsWith('/chat')

  return (
    <div
      className={cn(
        'bg-background text-foreground selection:bg-foreground selection:text-background flex flex-col antialiased',
        isChat ? 'h-dvh overflow-hidden' : 'min-h-screen',
      )}
    >
      <Header />
      <main className="flex min-h-0 flex-1 flex-col">
        <Outlet />
      </main>
      {!isChat && <Footer />}
    </div>
  )
}
