import { FileTextIcon, MailPlusIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { remult } from 'remult'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { errorText } from '@/errors'
import { formatDate } from '@/format'
import { RequestDialog } from '@/pages/RequestDialog'
import { Request } from '../shared/Request'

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
 * An appeal's requests to providers, as DocNet has them, with their letters, and a button to prepare a new one in a
 * dialog. They are read from DocNet with the appeal; reloads loads them again. The dialog is open while the address
 * says ?request=new (with &provider=, as the assistant opens it), so a link can open it.
 */
export function RequestsTable({
  appealId,
  regNumber,
  reloads = 0,
  onCreated,
}: {
  appealId: string
  regNumber?: string | null
  reloads?: number
  /** After a request is created in DocNet and the appeal read back. */
  onCreated: () => void
}) {
  const [requests, setRequests] = useState<Request[]>()
  const [error, setError] = useState<string>()
  const [params, setParams] = useSearchParams()
  const drafting = params.get('request') === 'new'
  const providerId = params.get('provider') ?? undefined
  const close = () => setParams({}, { replace: true })

  useEffect(() => {
    let current = true
    remult
      .repo(Request)
      .find({ where: { appealId } })
      .then((rs) => {
        if (!current) return
        setRequests(rs)
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [appealId, reloads])

  return (
    // Tall enough to read as a section of its own, even with no requests yet.
    <Card className="min-h-64">
      <CardHeader>
        <CardTitle>Запити до постачальників</CardTitle>
        <CardAction>
          <Button variant="outline" size="sm" onClick={() => setParams({ request: 'new' })}>
            <MailPlusIcon /> Новий запит
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-sm text-destructive">Не вдалося завантажити запити: {error}</p>
        ) : requests === undefined ? null : requests.length === 0 ? (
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
              {requests.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">{r.regNumber ?? r.draftNumber ?? '—'}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(r.regDate ?? r.createdAt)}</TableCell>
                  <TableCell className="whitespace-normal">{r.addressee ?? '—'}</TableCell>
                  <TableCell>{requestStates[r.state] ?? r.state}</TableCell>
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
      {drafting && (
        <RequestDialog
          appealId={appealId}
          regNumber={regNumber}
          providerId={providerId}
          onProviderChange={(p) => setParams({ request: 'new', provider: p }, { replace: true })}
          onClose={close}
          onCreated={() => {
            close()
            onCreated()
          }}
        />
      )}
    </Card>
  )
}
