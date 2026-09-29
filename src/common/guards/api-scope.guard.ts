import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { AuthService } from '../../auth/auth.service'
import { IS_PUBLIC_KEY } from '../decorators/api-scope.decorator'

export type AdminRequest = Request & { admin?: { username: string } }

/**
 * Guard toàn cục: mọi endpoint mặc định yêu cầu admin,
 * chỉ bỏ qua khi có decorator @Public().
 * Session admin được đọc từ cookie `kaylee_admin_session`
 * (HMAC-SHA256 + AUTH_SECRET, TTL 7 ngày) và gắn vào req.admin.
 */
@Injectable()
export class ApiScopeGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private authService: AuthService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    if (isPublic) return true

    const req = context.switchToHttp().getRequest<AdminRequest>()
    const token = req.cookies?.['kaylee_admin_session']
    const admin = typeof token === 'string' ? this.authService.verifySessionToken(token) : null
    if (!admin) {
      throw new UnauthorizedException({ error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' })
    }
    req.admin = admin
    return true
  }
}
