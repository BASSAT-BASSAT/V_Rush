export type AgentScope =
  | 'tools:read'
  | 'vision:run'
  | 'annotations:write'
  | 'exports:read'

export interface AgentTokenMetadata {
  id: string
  name: string
  prefix: string
  scopes: AgentScope[]
  expires_at: string | null
  last_used_at: string | null
  revoked_at: string | null
  created_at: string
}

const apiBase = () => (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''

async function request(path: string, accessToken: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`${apiBase()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: string } | null
    throw new Error(body?.detail ?? `Agent token request failed (${response.status})`)
  }
  return response
}

export async function listAgentTokens(accessToken: string): Promise<AgentTokenMetadata[]> {
  const response = await request('/api/agent-tokens', accessToken)
  const body = await response.json() as { tokens: AgentTokenMetadata[] }
  return body.tokens
}

export async function createAgentToken(
  accessToken: string,
  input: { name: string; scopes: AgentScope[]; expires_in_days: number },
): Promise<{ token: string; metadata: AgentTokenMetadata }> {
  const response = await request('/api/agent-tokens', accessToken, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return await response.json()
}

export async function revokeAgentToken(accessToken: string, id: string): Promise<void> {
  await request(`/api/agent-tokens/${encodeURIComponent(id)}`, accessToken, { method: 'DELETE' })
}
