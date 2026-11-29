import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ApiError } from '../../../api/client'
import {
  confirmImport,
  validateImport,
  type Auction,
  type ImportMode,
  type ImportPreview,
  type ImportResult,
  type ValidationReport,
} from '../../../api/imports'
import { DoneStep } from './DoneStep'
import { ErrorNote } from '../ErrorNote'
import { toMapping, type DraftMapping } from './mapping'
import { MappingStep } from './MappingStep'
import { PreviewStep } from './PreviewStep'
import { ReviewStep } from './ReviewStep'
import { Stepper } from './Stepper'
import type { StepIndex } from './steps'
import { UploadStep } from './UploadStep'

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Please try again.')

function draftFrom(preview: ImportPreview): DraftMapping {
  const s = preview.suggested_mapping
  const mapped = new Set(Object.values(s).filter(Boolean))
  return {
    name: s.name,
    base_points: s.base_points,
    category: s.category,
    tier: s.tier,
    captain: s.captain,
    extras: preview.columns.filter((c) => !mapped.has(c)),
  }
}

/**
 * Admin import wizard: Upload -> Preview -> Map columns -> Review -> Done.
 * The server parses, validates and saves; this page only collects choices and shows results.
 */
export function ImportWizardPage() {
  const queryClient = useQueryClient()
  const [step, setStep] = useState<StepIndex>(0)
  const [auction, setAuction] = useState<Auction | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [mapping, setMapping] = useState<DraftMapping | null>(null)
  const [mode, setMode] = useState<ImportMode>('append')
  const [report, setReport] = useState<ValidationReport | null>(null)
  const [keepRows, setKeepRows] = useState<Set<number>>(new Set())
  const [result, setResult] = useState<ImportResult | null>(null)
  const [banner, setBanner] = useState<string | null>(null)

  function startOver(message: string | null = null) {
    setStep(0)
    setPreview(null)
    setMapping(null)
    setReport(null)
    setKeepRows(new Set())
    setResult(null)
    setMode('append')
    setBanner(message)
  }

  // An expired upload (404) can't be fixed on this step, so go back to the start.
  function onRequestError(err: unknown) {
    if (err instanceof ApiError && err.status === 404) startOver(err.message)
  }

  const check = useMutation({
    mutationFn: () => validateImport(auction!.id, preview!.import_id, toMapping(mapping!), mode),
    onSuccess: (r) => {
      setReport(r)
      setKeepRows(new Set())
      setStep(3)
    },
    onError: onRequestError,
  })

  const save = useMutation({
    mutationFn: () => confirmImport(auction!.id, preview!.import_id, toMapping(mapping!), mode, [...keepRows]),
    onSuccess: (r) => {
      setResult(r)
      setStep(4)
      void queryClient.invalidateQueries({ queryKey: ['players', r.auction_id] })
    },
    onError: onRequestError,
  })

  const checkError = check.isError ? errorText(check.error) : null
  const saveError = save.isError ? errorText(save.error) : null

  return (
    <div className="space-y-5">
      <header>
        <h2 className="font-display text-2xl font-extrabold text-slate-900">Import players</h2>
        <p className="text-slate-600">Bring in your player list from Excel or CSV. Nothing is saved until the last step.</p>
      </header>
      <div className="rounded-xl bg-white px-4 py-3 shadow-sm">
        <Stepper current={step} onGoTo={(s) => setStep(s)} />
      </div>
      {banner && <ErrorNote>{banner}</ErrorNote>}

      {step === 0 && (
        <UploadStep
          auctionId={auction?.id ?? null}
          onAuctionChange={(a) => {
            setAuction(a)
            setBanner(null)
          }}
          onUploaded={(p) => {
            check.reset()
            save.reset()
            setPreview(p)
            setMapping(draftFrom(p))
            setReport(null)
            setMode('append')
            setBanner(null)
            setStep(1)
          }}
        />
      )}
      {step === 1 && preview && <PreviewStep preview={preview} onBack={() => startOver()} onNext={() => setStep(2)} />}
      {step === 2 && preview && mapping && (
        <MappingStep
          columns={preview.columns}
          mapping={mapping}
          mode={mode}
          canReplace={auction?.status === 'draft'}
          checking={check.isPending}
          error={checkError}
          onChange={(m) => {
            setMapping(m)
            check.reset()
          }}
          onModeChange={(m) => {
            setMode(m)
            check.reset()
          }}
          onBack={() => setStep(1)}
          onCheck={() => check.mutate()}
        />
      )}
      {step === 3 && report && (
        <ReviewStep
          report={report}
          keepRows={keepRows}
          confirming={save.isPending}
          error={saveError}
          onToggleKeep={(row, keep) =>
            setKeepRows((old) => {
              const next = new Set(old)
              if (keep) next.add(row)
              else next.delete(row)
              return next
            })
          }
          onBack={() => setStep(2)}
          onConfirm={() => save.mutate()}
        />
      )}
      {step === 4 && result && <DoneStep result={result} auctionId={auction?.id ?? null} auctionName={auction?.name ?? 'The auction'} onAgain={() => startOver()} />}
    </div>
  )
}
