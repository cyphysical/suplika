import { FileTextIcon, MailPlusIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { remult } from 'remult'
import { toast } from 'sonner'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { errorText } from '@/errors'
import { formatDate } from '@/format'
import { stateName } from '@/states'
import { Request } from '../shared/Request'
import { RequestDraft } from '../shared/RequestDraft'

/** DocNet's states of an outgoing document, as the department names them. */
const requestStates: Record<string, string> = {
  NEW: 'Чернетка',
  ONCOMPLETION: 'На доопрацюванні',
  ONRECONCILIATION: 'На погодженні й підписі',
  RETURNEDFROMRECONCILIATION: 'Повернуто з погодження',
  RECONCILED: 'Погоджено',
  ONSENDING: 'Зареєстровано, до надсилання',
  SENT: 'Надіслано',
  CANCELED: 'Скасовано',
}

/**
 * An appeal's requests to providers: the drafts saved in Suplika first, to go on editing, then the requests as DocNet
 * has them, with their letters; and a button to prepare a new one on the request page. DocNet's are read with the
 * appeal; reloads loads them again.
 */
export function RequestsTable({ appealId, reloads = 0 }: { appealId: string; reloads?: number }) {
  const [requests, setRequests] = useState<Request[]>()
  const [drafts, setDrafts] = useState<RequestDraft[]>([])
  const [error, setError] = useState<string>()
  const [dropped, setDropped] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    let current = true
    Promise.all([
      remult.repo(Request).find({ where: { appealId } }),
      remult.repo(RequestDraft).find({ where: { appealId } }),
    ])
      .then(([rs, ds]) => {
        if (!current) return
        setRequests(rs)
        setDrafts(ds)
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [appealId, reloads, dropped])

  const drop = async (d: RequestDraft) => {
    try {
      await remult.repo(RequestDraft).delete(d)
      toast.success('Чернетку видалено')
      setDropped((n) => n + 1)
    } catch (err) {
      toast.error(errorText(err))
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Запити до постачальників</CardTitle>
        <CardAction>
          <Button variant="outline" size="sm" onClick={() => void navigate(`/appeals/${appealId}/request`)}>
            <MailPlusIcon /> Новий запит
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-sm text-destructive">Не вдалося завантажити запити: {error}</p>
        ) : requests === undefined ? null : requests.length + drafts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Запитів ще немає.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Номер</TableHead>
                <TableHead>Дата</TableHead>
                <TableHead>Адресат</TableHead>
                <TableHead>Стан</TableHead>
                <TableHead>Спосіб надсилання</TableHead>
                <TableHead className="w-0">
                  <span className="sr-only">Лист</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {drafts.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>—</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(d.updatedAt)}</TableCell>
                  <TableCell className="whitespace-normal">{d.addressee || '—'}</TableCell>
                  <TableCell>Чернетка в Супліці</TableCell>
                  <TableCell>—</TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" asChild>
                        <Link to={`/appeals/${appealId}/request?draft=${d.id}`}>
                          <PencilIcon /> Відкрити
                        </Link>
                      </Button>
                      <IconButton
                        variant="ghost"
                        size="icon-sm"
                        label="Видалити чернетку"
                        icon={<Trash2Icon />}
                        onClick={() => void drop(d)}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {requests.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">{r.regNumber ?? r.draftNumber ?? '—'}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(r.regDate ?? r.createdAt)}</TableCell>
                  <TableCell className="whitespace-normal">{r.addressee ?? '—'}</TableCell>
                  <TableCell>{requestStates[r.state] ?? stateName(r.state)}</TableCell>
                  <TableCell>{r.deliveryWay ?? '—'}</TableCell>
                  <TableCell>
                    {r.hasLetter && (
                      <Button variant="ghost" size="sm" asChild>
                        <a href={`/api/requests/${r.id}/letter`} target="_blank" rel="noreferrer">
                          <FileTextIcon /> Лист
                        </a>
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
