import { Injectable } from '@nestjs/common'
import { createHmac, timingSafeEqual } from 'crypto'
import { compare } from 'bcryptjs'
import { PrismaService } from '../prisma/prisma.service'

const SESSION_COOKIE = 'kaylee_admin_session'
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 ngày

export type SessionRole = 'admin' | 'staff'
export type SessionInfo = { role: SessionRole; username: string }

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService) {}

  private getSecret(): string {
    const secret = process.env.AUTH_SECRET
    if (!secret) throw new Error('AUTH_SECRET chưa được cấu hình.')
    return secret
  }

  /** Ký session token: role.username.expires.signature (HMAC-SHA256) */
  signSessionToken(role: SessionRole, username: string): string {
    const expires = Date.now() + SESSION_TTL_MS
    const payload = `${role}.${username}.${expires}`
    const signature = createHmac('sha256', this.getSecret()).update(payload).digest('hex')
    return `${payload}.${signature}`
  }

  verifySessionToken(token: string): SessionInfo | null {
    const secret = process.env.AUTH_SECRET
    if (!secret || typeof token !== 'string') return null
    const parts = token.split('.')
    if (parts.length !== 4) return null
    const [role, username, expiresStr, signature] = parts
    if (role !== 'admin' && role !== 'staff') return null
    const expires = Number(expiresStr)
    if (!username || !Number.isFinite(expires) || Date.now() > expires) return null
    const expected = createHmac('sha256', secret).update(`${role}.${username}.${expires}`).digest()
    let actual: Buffer
    try {
      actual = Buffer.from(signature, 'hex')
    } catch {
      return null
    }
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
    return { role, username }
  }

  async validateAdmin(username: string, password: string) {
    const admin = await this.prisma.admin.findUnique({ where: { username } })
    if (!admin) return null
    const ok = await compare(password, admin.passwordHash)
    return ok ? admin : null
  }

  /** Chỉ tài khoản staff còn isActive mới đăng nhập được */
  async validateStaff(username: string, password: string) {
    const staff = await this.prisma.staff.findUnique({ where: { username } })
    if (!staff || !staff.isActive) return null
    const ok = await compare(password, staff.passwordHash)
    return ok ? staff : null
  }

  /** Thông tin profile staff cho GET /api/auth/me */
  async getStaffProfile(username: string) {
    return this.prisma.staff.findUnique({
      where: { username },
      select: { id: true, username: true, name: true, photoUrl: true, isActive: true },
    })
  }
}

export { SESSION_COOKIE, SESSION_TTL_MS }
