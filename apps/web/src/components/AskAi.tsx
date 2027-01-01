import { type Bean, ruleSuggestion, type Shot, type Suggestion, tasteFromText } from '@dialed/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../lib/app'
import { api } from '../lib/store'
import { Button, cn, Field, inputClass, Panel, showProblems, when } from './ui'

type Reply = { aiStatus: string; suggestion?: Suggestion; reply?: string; shotIds?: string[] }
type Message = { at: number } & ({ from: 'you'; text: string } | { from: 'ai'; data: Reply })

const NO_AI: Record<string, string> = {
  disabled: 'The AI is switched off.',
  quota: 'You have used up this month’s questions.',
  unavailable: 'The AI didn’t answer just now. Try again in a moment.',
  offline: 'The AI needs a connection, and there isn’t one right now.',
}
const COMMON = ['It ran too fast', 'It ran too slow', 'It tasted sour', 'It tasted bitter']
const KEEP = 40 // messages per bag
const RECENT = 2 * 3_600_000 // after this, start a new conversation

// The AI remembers nothing, so send the recent messages. Failed answers are left out.
const historyOf = (chat: Message[]) =>
  chat
    .filter((m) => Date.now() - m.at < RECENT)
    .flatMap((m) => {
      if (m.from === 'you') return { from: m.from, text: m.text }
      const { reply, suggestion: s } = m.data
      return reply ? { from: m.from, text: reply } : s?.source === 'ai' ? { from: m.from, text: `${s.adjustment} ${s.why}`.slice(0, 700) } : []
    })
    .slice(-8)

function Answer({ data: { aiStatus, suggestion: s, reply, shotIds }, shots, question }: { data: Reply; shots: Shot[]; question: string }) {
  const ai = !s || s.source === 'ai'
  // The built-in advice is no answer to "hi".
  const tip = s && (ai || tasteFromText(question)) ? s : undefined
  const used = (ai ? (s?.shotIds ?? shotIds ?? []) : []).flatMap((id) => shots.find((x) => x.id === id) ?? [])
  return (
    <div className="mr-auto max-w-[92%] space-y-2 rounded-2xl rounded-bl-md bg-ground px-4 py-3">
      {reply ? <p>{reply}</p> : null}
      {ai ? null : <p>{NO_AI[aiStatus] ?? NO_AI.unavailable}</p>}
      {tip ? (
        <>
          {ai ? null : <p className="text-sm text-muted">Here is the standard advice instead:</p>}
          <p className="text-lg font-semibold">{tip.adjustment}</p>
          <p>{tip.why}</p>
          <p>
            <span className="font-semibold">Keep the same:</span> {tip.keepFixed}
          </p>
        </>
      ) : null}
      {used.length ? (
        <p data-testid="shots-used" className="text-sm text-muted">
          Looked at{' '}
          {used.map((u, i) => (
            <span key={u.id}>
              {i ? ', ' : ''}
              <Link className="font-medium text-accent underline" to={`/shots/${u.id}`}>
                {when.format(new Date(u.brewedAt))}
              </Link>
            </span>
          ))}
        </p>
      ) : null}
    </div>
  )
}

export function AskAi({ bean, shots }: { bean: Bean; shots: Shot[] }) {
  const { db } = useApp()
  const qc = useQueryClient()
  const id = `chat:${bean.id}`
  const chat =
    useQuery({ queryKey: [id], queryFn: async () => ((await db.kv.get(id))?.value as Message[] | undefined) ?? [], networkMode: 'always', staleTime: 'static' }).data ?? []
  const [text, setText] = useState('')
  const [empty, setEmpty] = useState(false)
  const list = useRef<HTMLDivElement>(null)

  const keep = (next: Message[]) => {
    qc.setQueryData([id], next)
    void db.kv.put({ key: id, value: next }).catch(() => {})
  }
  const add = (m: Message) => keep([...(qc.getQueryData<Message[]>([id]) ?? []), m].slice(-KEEP))
  const ask = useMutation({
    networkMode: 'always',
    mutationFn: async (question: string) => {
      const history = historyOf(chat)
      add({ from: 'you', text: question, at: Date.now() })
      const data = await api<Reply>('POST', '/assistant', { question, beanId: bean.id, history }).catch(
        (): Reply => ({ aiStatus: navigator.onLine ? 'unavailable' : 'offline', suggestion: ruleSuggestion(shots[0], question) }),
      )
      add({ from: 'ai', data, at: Date.now() }) // still lands if they changed screen
    },
  })
  const send = (q: string) => {
    if (ask.isPending) return
    setText('')
    setEmpty(false)
    ask.mutate(q)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a message arrives, not when a value it reads changes
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [chat.length, ask.isPending])

  return (
    <Panel aria-labelledby="ask-h" className="space-y-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 id="ask-h" className="text-2xl">
          Ask the AI
        </h2>
        {chat.length && !ask.isPending ? (
          <Button variant="quiet" onClick={() => keep([])}>
            New chat
          </Button>
        ) : null}
      </div>
      {chat.length ? null : (
        <>
          <p className="text-muted">Tap what happened, or ask anything about coffee.</p>
          <div className="flex flex-wrap gap-2">
            {COMMON.map((q) => (
              <button key={q} type="button" onClick={() => send(q)} className="min-h-11 rounded-xl bg-ground px-3.5 font-medium hover:bg-line">
                {q}
              </button>
            ))}
          </div>
        </>
      )}
      <div ref={list} role="log" aria-label="Chat" tabIndex={chat.length ? 0 : undefined} className={cn('max-h-[26rem] space-y-3 overflow-y-auto', !chat.length && 'sr-only')}>
        {chat.map((m, i) => {
          const before = chat[i - 1]
          return m.from === 'you' ? (
            <p key={`${m.at}you`} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-plum px-4 py-2.5 break-words text-white">
              <span className="sr-only">You: </span>
              {m.text}
            </p>
          ) : (
            <Answer key={`${m.at}ai`} data={m.data} shots={shots} question={before?.from === 'you' ? before.text : ''} />
          )
        })}
        {ask.isPending ? <p className="mr-auto w-fit animate-pulse rounded-2xl rounded-bl-md bg-ground px-4 py-2.5 text-muted">Thinking…</p> : null}
      </div>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) return send(text.trim())
          setEmpty(true)
          showProblems(e.currentTarget)
        }}
      >
        <Field label="Your message" error={empty ? 'Type a message first' : undefined}>
          {(p) => (
            <div className="flex gap-2">
              <input
                {...p}
                name="question"
                autoComplete="off"
                enterKeyHint="send"
                maxLength={500}
                className={inputClass}
                value={text}
                onChange={(e) => {
                  setText(e.target.value)
                  setEmpty(false)
                }}
              />
              <Button type="submit" variant="secondary" disabled={ask.isPending}>
                Send
              </Button>
            </div>
          )}
        </Field>
      </form>
      <p className="text-sm text-muted">Written by AI, so it can be wrong.</p>
    </Panel>
  )
}
