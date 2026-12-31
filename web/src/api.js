import { useCallback, useEffect, useRef, useState } from 'react'

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

async function request(method, path, body, options) {
  let response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      ...options,
    })
  } catch {
    throw new ApiError('Terry can’t be reached. Check your internet connection.', 0)
  }
  if (response.ok) return response
  const { error } = await response.json().catch(() => ({}))
  if (response.status === 401 && path !== '/login') window.dispatchEvent(new Event('terry:signed-out'))
  throw new ApiError(error ?? 'Terry is waking up. Try again in a minute.', response.status)
}

const json = async (response) => (response.status === 204 ? null : response.json())
export const get = (path) => request('GET', path).then(json)
export const post = (path, body = {}) => request('POST', path, body).then(json)
export const patch = (path, body, options) => request('PATCH', path, body, options).then(json)
export const put = (path, body) => request('PUT', path, body).then(json)
export const del = (path, body) => request('DELETE', path, body).then(json)

/** Read the chat answer line by line while it arrives. */
export async function ask(paperId, question, onEvent) {
  const response = await request('POST', `/papers/${paperId}/chat`, { question })
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    const lines = (rest + value).split('\n')
    rest = lines.pop()
    lines.filter(Boolean).forEach((line) => onEvent(JSON.parse(line)))
  }
}

/** Load data and reload it on demand, or every few seconds while `every(data)` returns a number. */
export function useData(path, every) {
  const [state, setState] = useState({ data: null, error: null })
  const latest = useRef(0)
  const reload = useCallback(async () => {
    const turn = ++latest.current
    try {
      const data = await get(path)
      // An older, slower answer must not replace a newer one.
      if (turn === latest.current) setState({ data, error: null })
    } catch (error) {
      if (turn === latest.current) setState((s) => ({ ...s, error }))
    }
  }, [path])
  const setData = useCallback((change) => {
    latest.current++
    setState((s) => ({ data: typeof change === 'function' ? change(s.data) : change, error: null }))
  }, [])
  useEffect(() => {
    setState({ data: null, error: null })
    reload()
  }, [reload])
  const delay = state.data ? every?.(state.data) : 0
  useEffect(() => {
    if (!delay) return
    const timer = setInterval(reload, delay)
    return () => clearInterval(timer)
  }, [delay, reload])
  return { ...state, reload, setData }
}
