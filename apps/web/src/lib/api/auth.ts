import { apiFetch } from './http'

export interface SessionUser {
  id: string
  name?: string | null
  image?: string | null
  role?: string | null
}

export type WorkspaceMembershipRole = 'member' | 'admin' | 'owner'
export type WorkspaceMembershipStatus = 'active' | 'suspended'

export interface SessionMembership {
  id: string
  role: WorkspaceMembershipRole
  status: WorkspaceMembershipStatus
}

export interface SessionPayload {
  user: SessionUser
  session: unknown
  tenant?: unknown
  requestedMembership?: SessionMembership | null
}

export function canAccessDashboard(input: {
  user?: Pick<SessionUser, 'role'> | null
  requestedMembership?: SessionMembership | null
}): boolean {
  if (input.user?.role === 'superadmin') {
    return true
  }

  const membership = input.requestedMembership
  return membership?.status === 'active' && (membership.role === 'admin' || membership.role === 'owner')
}

export interface EmailSignInPayload {
  user: SessionUser
  session?: unknown
}

export interface ChangePasswordPayload {
  user?: SessionUser
  session?: unknown
}

export const authApi = {
  async getSession(): Promise<SessionPayload | null> {
    return await apiFetch<SessionPayload | null>('/api/auth/session')
  },
  async signOut(): Promise<void> {
    await apiFetch('/api/auth/sign-out', {
      method: 'POST',
    })
  },
  async signInEmail(email: string, password: string): Promise<EmailSignInPayload> {
    return await apiFetch<EmailSignInPayload>('/api/auth/sign-in/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        password,
      }),
    })
  },
  async changePassword(currentPassword: string, newPassword: string): Promise<ChangePasswordPayload> {
    return await apiFetch<ChangePasswordPayload>('/api/auth/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword,
        newPassword,
        revokeOtherSessions: false,
      }),
    })
  },
}
