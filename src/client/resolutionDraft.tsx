/**
 * An appeal's draft resolution, written in Suplika and not yet sent to DocNet: a card above DocNet's resolutions, and a
 * window to write it. The chat assistant can write it too (save_resolution_draft).
 */
import { PencilIcon, PlusIcon, Trash2Icon, XIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { remult } from 'remult'
import { toast } from 'sonner'
import { ExecutorAvatar } from '@/components/ExecutorAvatar'
import { IconButton } from '@/components/IconButton'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Toggle } from '@/components/ui/toggle'
import { errorText } from '@/errors'
import { formatDateTime, formatDay } from '@/format'
import { ExecutorPicker, type PickedAppeal } from '@/pages/ExecutorPicker'
import { AppealsController } from '../shared/AppealsController'
import { Executor } from '../shared/Executor'
import {
  ResolutionDraft,
  defaultResolutionText,
  defaultTerm,
  defaultTermDays,
  resolutionRoles,
  type DraftExecutor,
  type ResolutionRole,
} from '../shared/ResolutionDraft'

/** Roles as the department names them. */
const roleNames: Record<ResolutionRole, string> = {
  MAIN: 'Головний',
  COEXECUTOR: 'Співвиконавець',
  CONTROLLER: 'Контролер',
  INFO: 'До відома',
}

/** The appeal's draft, loaded again when reloads changes; undefined while loading, null when there is none. */
export function useResolutionDraft(appealId: string, reloads: number) {
  const [draft, setDraft] = useState<ResolutionDraft | null>()
  const [names, setNames] = useState(new Map<string, string>())
  useEffect(() => {
    let current = true
    remult
      .repo(ResolutionDraft)
      .findFirst({ appealId })
      .then(async (d) => {
        const ids = d?.executors.map((x) => x.executorId) ?? []
        const people = ids.length ? await remult.repo(Executor).find({ where: { id: { $in: ids } } }) : []
        if (!current) return
        setNames(new Map(people.map((p) => [p.id, p.fullName || p.shortName])))
        setDraft(d ?? null)
      })
      .catch((err: unknown) => current && toast.error(`Не вдалося завантажити проєкт резолюції: ${errorText(err)}`))
    return () => {
      current = false
    }
  }, [appealId, reloads])
  return { draft, names }
}

/** The draft as a card, marked as not yet in DocNet, with buttons to edit and delete it. */
export function ResolutionDraftCard({
  draft,
  names,
  onEdit,
  onDeleted,
}: {
  draft: ResolutionDraft
  names: Map<string, string>
  onEdit: () => void
  onDeleted: () => void
}) {
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    setBusy(true)
    try {
      await AppealsController.deleteResolutionDraft(draft.appealId)
      toast.success('Проєкт резолюції видалено')
      onDeleted()
    } catch (err) {
      toast.error(`Не вдалося видалити проєкт: ${errorText(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-dashed p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge variant="outline">Проєкт у Супліці</Badge>
        <span className="text-muted-foreground">до {formatDay(draft.executionTerm)}</span>
        <span className="ml-auto flex">
          <IconButton
            variant="ghost"
            size="icon-sm"
            label="Змінити проєкт резолюції"
            icon={<PencilIcon />}
            onClick={onEdit}
          />
          <IconButton
            variant="ghost"
            size="icon-sm"
            label="Видалити проєкт резолюції"
            icon={<Trash2Icon />}
            disabled={busy}
            onClick={() => void remove()}
          />
        </span>
      </div>
      <p>{draft.text}</p>
      <ul className="space-y-2">
        {draft.executors.map((x) => (
          <li key={x.executorId} className="grid grid-cols-[7.5rem_1fr] gap-x-2">
            <span className="text-muted-foreground">{x.responsible ? 'Відповідальний' : roleNames[x.role]}</span>
            <span>
              <ExecutorAvatar id={x.executorId} name={names.get(x.executorId) ?? ''} withName pending />
              {x.responsible && x.role !== 'MAIN' && (
                <span className="text-muted-foreground"> · {roleNames[x.role].toLowerCase()}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Змінено {formatDateTime(draft.updatedAt)}, ще не надіслано в DocNet
      </p>
    </div>
  )
}

/**
 * A window to write the appeal's draft resolution: text, term and executors with their roles, one of them
 * responsible. A new draft starts from the department's usual text and term.
 */
export function ResolutionDraftDialog({
  open,
  onOpenChange,
  appeal,
  draft,
  names,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  appeal: PickedAppeal
  draft: ResolutionDraft | null
  names: Map<string, string>
  onSaved: () => void
}) {
  const [text, setText] = useState('')
  const [term, setTerm] = useState('')
  const [executors, setExecutors] = useState<DraftExecutor[]>([])
  const [known, setKnown] = useState(new Map<string, string>())
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)

  // Each opening starts from the saved draft, or from the defaults and the appeal's current executor.
  const [opened, setOpened] = useState(false)
  if (open !== opened) {
    setOpened(open)
    if (open) {
      setText(draft?.text ?? defaultResolutionText)
      setTerm(draft?.executionTerm ?? defaultTerm())
      setKnown(new Map(names))
      const current = appeal.assignedExecutorId ?? appeal.executorId
      setExecutors(draft?.executors ?? (current ? [{ executorId: current, role: 'MAIN', responsible: true }] : []))
    }
  }

  const change = (id: string, patch: Partial<DraftExecutor>) =>
    setExecutors((xs) =>
      xs.map((x) => (x.executorId === id ? { ...x, ...patch } : patch.responsible ? { ...x, responsible: false } : x)),
    )

  const save = async () => {
    setBusy(true)
    try {
      await AppealsController.saveResolutionDraft(appeal.id, { text, executionTerm: term, executors })
      toast.success('Проєкт резолюції збережено в Супліці')
      onOpenChange(false)
      onSaved()
    } catch (err) {
      toast.error(`Не вдалося зберегти проєкт: ${errorText(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{draft ? 'Проєкт резолюції' : 'Нова резолюція'}</DialogTitle>
          <DialogDescription>
            Зберігається лише в Супліці, у DocNet ще не надсилається. Відповідальний стає виконавцем звернення.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Текст</span>
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Термін виконання</span>
            <span className="flex items-center gap-2">
              <Input type="date" className="w-44" value={term} onChange={(e) => setTerm(e.target.value)} />
              <Button variant="ghost" size="sm" type="button" onClick={() => setTerm(defaultTerm())}>
                {defaultTermDays} днів від сьогодні
              </Button>
            </span>
          </label>
          <div className="space-y-1.5 text-sm">
            <span className="font-medium">Виконавці</span>
            {executors.length === 0 && <p className="text-muted-foreground">Додайте щонайменше одного виконавця.</p>}
            <ul className="space-y-2">
              {executors.map((x) => (
                <li key={x.executorId} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <ExecutorAvatar id={x.executorId} name={known.get(x.executorId) ?? ''} withName />
                  </span>
                  <Select value={x.role} onValueChange={(v) => change(x.executorId, { role: v as ResolutionRole })}>
                    <SelectTrigger className="w-40" aria-label="Роль">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {resolutionRoles.map((r) => (
                        <SelectItem key={r} value={r}>
                          {roleNames[r]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Toggle
                    variant="outline"
                    size="sm"
                    pressed={x.responsible}
                    onPressedChange={(on) => on && change(x.executorId, { responsible: true })}
                    aria-label="Відповідальний"
                  >
                    Відповідальний
                  </Toggle>
                  <IconButton
                    variant="ghost"
                    size="icon-sm"
                    label="Прибрати з резолюції"
                    icon={<XIcon />}
                    onClick={() => setExecutors((xs) => xs.filter((y) => y.executorId !== x.executorId))}
                  />
                </li>
              ))}
            </ul>
            <Button variant="outline" size="sm" type="button" onClick={() => setPicking(true)}>
              <PlusIcon /> Додати виконавця
            </Button>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button disabled={busy || executors.length === 0} onClick={() => void save()}>
            Зберегти в Супліці
          </Button>
        </DialogFooter>
        <ExecutorPicker
          open={picking}
          onOpenChange={setPicking}
          appealIds={[appeal.id]}
          appeal={appeal}
          exclude={executors.map((x) => x.executorId)}
          onPick={(e) => {
            setKnown((m) => new Map(m).set(e.id, e.fullName))
            setExecutors((xs) => [
              ...xs,
              { executorId: e.id, role: xs.length === 0 ? 'MAIN' : 'COEXECUTOR', responsible: xs.length === 0 },
            ])
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
