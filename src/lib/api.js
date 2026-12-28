export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export async function api(method, path, body) {
  let response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'Content-Type': body instanceof Blob ? body.type : 'application/json' } : undefined,
      body: body && !(body instanceof Blob) ? JSON.stringify(body) : body,
    })
  } catch {
    throw new ApiError(0, 'Nem érem el a szervert. Nézd meg a netkapcsolatot, és próbáld újra.')
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401 && path !== '/login') window.dispatchEvent(new Event('gorvin:signed-out'))
    throw new ApiError(response.status, data.error ?? 'Valami hiba történt. Próbáld újra.')
  }
  return data
}
