import { Controller, Get, HttpCode, Post, Req, Res, UnauthorizedException } from '@nestjs/common'
import { Throttle } from '@nestjs/throttler'
import type { Request, Response } from 'express'
import { AuthService, SESSION_COOKIE, SESSION_TTL_MS } from './auth.service'
import { Public } from '../common/decorators/api-scope.decorator'
import type { AdminRequest } from '../common/guards/api-scope.guard'

function cookieOptions() {
  const sameSite = (process.env.COOKIE_SAME_SITE ?? 'lax').toLowerCase()
  const none = sameSite === 'none'
  return {
    httpOnly: true,
    path: '/',
    maxAge: SESSION_TTL_MS,
    // Production khác domain (FE Vercel + API VPS): COOKIE_SAME_SITE=none, COOKIE_SECURE=true
    sameSite: (none ? 'none' : 'lax') as 'none' | 'lax',
    secure: process.env.COOKIE_SECURE === 'true' || none,
  }
}

@Controller('api')
export class AuthController {
  constructor(private authService: AuthService) {}

  /** @Public — trang login của admin */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } }) // chống brute-force: 5 lần / 15 phút / IP
  @Post('login')
  @HttpCode(200)
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown }
    const username = typeof body.username === 'string' ? body.username : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (!username || !password) {
      throw new UnauthorizedException({ error: 'Vui lòng nhập tên đăng nhập và mật khẩu.' })
    }
    const admin = await this.authService.validateAdmin(username, password)
    if (!admin) {
      throw new UnauthorizedException({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' })
    }
    res.cookie(SESSION_COOKIE, this.authService.signSessionToken(admin.username), cookieOptions())
    return { ok: true }
  }

  /** @Public — xóa cookie session */
  @Public()
  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE, { path: '/' })
    return { ok: true }
  }

  /**
   * API admin (mặc định): frontend server (Next.js) dùng để kiểm tra session
   * trước khi render trang quản trị.
   */
  @Get('auth/me')
  me(@Req() req: AdminRequest) {
    return { username: req.admin!.username }
  }
}
