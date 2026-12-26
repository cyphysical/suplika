import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useDefaultLayout } from 'react-resizable-panels'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'

/** The width from which the two sides sit side by side, in pixels (Tailwind's 4xl container). */
const wideFrom = 896

/**
 * A main area and a side column with a handle between them to share the width, remembered under id. Narrower than
 * wideFrom, the side comes first and the main area under it. mainMinWidth, in pixels, makes the main area at least that
 * wide, pushing the side narrower, as when it shows two things side by side.
 */
export function SplitView({
  id,
  main,
  side,
  mainMinWidth,
}: {
  id: string
  main: ReactNode
  side: ReactNode
  mainMinWidth?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  const layout = useDefaultLayout({ id, storage: localStorage, onlySaveAfterUserInteractions: true })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(() => setWide(el.clientWidth >= wideFrom))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={ref}>
      {wide ? (
        <ResizablePanelGroup
          orientation="horizontal"
          className="h-auto"
          defaultLayout={layout.defaultLayout}
          onLayoutChanged={layout.onLayoutChanged}
        >
          {/*
            Panels clip what overflows them, and cards draw their border as a ring just outside: a pixel of padding
            keeps it whole.
          */}
          <ResizablePanel id="main" defaultSize="70" minSize={mainMinWidth ?? '35'} className="p-px pr-4">
            {main}
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel id="side" defaultSize="30" minSize={280} className="p-px pl-4">
            {side}
          </ResizablePanel>
        </ResizablePanelGroup>
      ) : (
        <div className="space-y-6">
          {side}
          {main}
        </div>
      )}
    </div>
  )
}
